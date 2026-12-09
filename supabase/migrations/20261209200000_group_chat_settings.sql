-- Group chat settings (WhatsApp-style) for every academy.
--  * Per conversation: who can send, and what students may send
--    (pictures and videos, documents, voice notes), plus slow mode.
--  * Mentors of the conversation's academy can always send everything.
--  * Files upload straight to storage from the browser (no 4.5 MB server
--    limit), into {trader}/{conversation}/{client message}/{file}, and only
--    by someone who may post in that conversation.
--  * Mentors (or the sender) can delete a message.

alter table public.conversations
  add column if not exists allow_photos_videos boolean not null default true,
  add column if not exists allow_documents boolean not null default true,
  add column if not exists allow_voice_notes boolean not null default true,
  add column if not exists slow_mode_seconds integer not null default 0;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conname = 'conversations_slow_mode_seconds_check'
  ) then
    alter table public.conversations
      add constraint conversations_slow_mode_seconds_check
      check (slow_mode_seconds between 0 and 3600);
  end if;
end $$;

create or replace function public.message_attachment_kind(target_mime_type text)
returns text
language sql
immutable
set search_path = ''
as $$
  select case
    when target_mime_type in (
      'image/png', 'image/jpeg', 'image/webp', 'image/gif',
      'image/heic', 'image/heif'
    ) then 'image'
    when target_mime_type in (
      'video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp'
    ) then 'video'
    when target_mime_type in (
      'audio/mpeg', 'audio/mp4', 'audio/webm', 'audio/ogg', 'audio/wav',
      'audio/x-wav', 'audio/aac', 'audio/x-m4a', 'audio/m4a'
    ) then 'audio'
    when target_mime_type in (
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'application/vnd.ms-excel',
      'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
      'application/vnd.ms-powerpoint',
      'application/vnd.openxmlformats-officedocument.presentationml.presentation',
      'text/plain',
      'text/csv',
      'application/zip',
      'application/x-zip-compressed'
    ) then 'document'
    else null
  end;
$$;

update storage.buckets
set
  file_size_limit = 52428800,
  allowed_mime_types = array[
    'image/png', 'image/jpeg', 'image/webp', 'image/gif', 'image/heic', 'image/heif',
    'video/mp4', 'video/quicktime', 'video/webm', 'video/3gpp',
    'audio/mpeg', 'audio/mp4', 'audio/webm', 'audio/ogg', 'audio/wav',
    'audio/x-wav', 'audio/aac', 'audio/x-m4a', 'audio/m4a',
    'application/pdf',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain', 'text/csv',
    'application/zip', 'application/x-zip-compressed'
  ]
where id = 'message-attachments';

-- Path check used by the upload policy: the first folder must be the
-- conversation's own academy, the second the conversation, and the
-- uploader must be allowed to post there.
create or replace function public.can_upload_message_file(target_object_name text)
returns boolean
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  folders text[] := storage.foldername(target_object_name);
  target_conversation_id uuid;
  resolved_trader_id uuid;
begin
  if coalesce(array_length(folders, 1), 0) < 3 then
    return false;
  end if;
  begin
    target_conversation_id := folders[2]::uuid;
  exception when others then
    return false;
  end;
  select conversation.trader_id
  into resolved_trader_id
  from public.conversations conversation
  where conversation.id = target_conversation_id;
  if resolved_trader_id is null or folders[1] <> resolved_trader_id::text then
    return false;
  end if;
  return public.can_post_to_conversation(target_conversation_id);
end;
$$;

revoke all on function public.can_upload_message_file(text) from public, anon;
grant execute on function public.can_upload_message_file(text) to authenticated;

drop policy if exists "participants upload message files" on storage.objects;
create policy "participants upload message files"
on storage.objects
for insert
to authenticated
with check (
  bucket_id = 'message-attachments'
  and public.can_upload_message_file(name)
);

drop policy if exists "uploaders remove own message files" on storage.objects;
create policy "uploaders remove own message files"
on storage.objects
for delete
to authenticated
using (
  bucket_id = 'message-attachments'
  and owner_id = (select auth.uid())::text
);

create or replace function public.create_conversation_message(
  target_conversation_id uuid,
  target_client_message_id uuid,
  target_body text,
  target_attachment_path text default null,
  target_attachment_name text default null,
  target_attachment_mime_type text default null,
  target_attachment_size bigint default null
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  conversation_row public.conversations%rowtype;
  created_message_id uuid;
  is_staff boolean;
  attachment_kind text;
  normalized_body text := nullif(trim(target_body), '');
  attachment_count integer := num_nonnulls(
    target_attachment_path,
    target_attachment_name,
    target_attachment_mime_type,
    target_attachment_size
  );
begin
  select * into conversation_row
  from public.conversations
  where id = target_conversation_id;

  if conversation_row.id is null
    or not public.can_post_to_conversation(target_conversation_id) then
    raise exception 'forbidden';
  end if;

  is_staff := public.is_trader_member(conversation_row.trader_id);

  if attachment_count not in (0, 4) then
    raise exception 'incomplete attachment metadata';
  end if;

  if normalized_body is null and attachment_count = 0 then
    raise exception 'message content is required';
  end if;

  if normalized_body is not null and char_length(normalized_body) > 5000 then
    raise exception 'message is too long';
  end if;

  if attachment_count = 4 then
    attachment_kind := public.message_attachment_kind(target_attachment_mime_type);
    if attachment_kind is null
      or target_attachment_size <= 0
      or target_attachment_size > 52428800
      or target_attachment_path not like
        conversation_row.trader_id::text || '/' ||
        target_conversation_id::text || '/' ||
        target_client_message_id::text || '/%' then
      raise exception 'invalid attachment metadata';
    end if;

    if not exists (
      select 1
      from storage.objects object
      where object.bucket_id = 'message-attachments'
        and object.name = target_attachment_path
        and object.owner_id = auth.uid()::text
    ) then
      raise exception 'attachment not uploaded';
    end if;

    if not is_staff then
      if attachment_kind in ('image', 'video')
        and not conversation_row.allow_photos_videos then
        raise exception 'photos_videos_off';
      end if;
      if attachment_kind = 'document' and not conversation_row.allow_documents then
        raise exception 'documents_off';
      end if;
      if attachment_kind = 'audio' and not conversation_row.allow_voice_notes then
        raise exception 'voice_notes_off';
      end if;
    end if;
  end if;

  if not is_staff
    and conversation_row.slow_mode_seconds > 0
    and exists (
      select 1
      from public.messages message
      where message.conversation_id = target_conversation_id
        and message.sender_user_id = auth.uid()
        and message.client_message_id <> target_client_message_id
        and message.created_at >
          now() - make_interval(secs => conversation_row.slow_mode_seconds)
    ) then
    raise exception 'slow_mode';
  end if;

  insert into public.messages (
    trader_id,
    conversation_id,
    sender_user_id,
    client_message_id,
    body
  )
  values (
    conversation_row.trader_id,
    target_conversation_id,
    auth.uid(),
    target_client_message_id,
    coalesce(
      normalized_body,
      case attachment_kind
        when 'image' then 'Photo'
        when 'video' then 'Video'
        when 'audio' then 'Voice note'
        else 'Document'
      end
    )
  )
  on conflict (
    conversation_id,
    sender_user_id,
    client_message_id
  )
  do update set client_message_id = excluded.client_message_id
  returning id into created_message_id;

  if attachment_count = 4 then
    insert into public.message_attachments (
      trader_id,
      message_id,
      storage_path,
      file_name,
      mime_type,
      file_size
    )
    values (
      conversation_row.trader_id,
      created_message_id,
      target_attachment_path,
      target_attachment_name,
      target_attachment_mime_type,
      target_attachment_size
    )
    on conflict do nothing;
  end if;

  return created_message_id;
end;
$$;

revoke all on function public.create_conversation_message(
  uuid, uuid, text, text, text, text, bigint
) from public, anon;
grant execute on function public.create_conversation_message(
  uuid, uuid, text, text, text, text, bigint
) to authenticated;

-- Any mentor of the academy manages a group's settings (like WhatsApp admins).
create or replace function public.set_conversation_settings(
  target_conversation_id uuid,
  target_post_policy public.conversation_post_policy,
  target_allow_photos_videos boolean,
  target_allow_documents boolean,
  target_allow_voice_notes boolean,
  target_slow_mode_seconds integer
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  resolved_trader_id uuid;
begin
  select conversation.trader_id
  into resolved_trader_id
  from public.conversations conversation
  where conversation.id = target_conversation_id
    and conversation.type = 'group';

  if resolved_trader_id is null
    or not public.is_trader_member(resolved_trader_id) then
    raise exception 'forbidden';
  end if;

  if target_slow_mode_seconds is null
    or target_slow_mode_seconds < 0
    or target_slow_mode_seconds > 3600 then
    raise exception 'invalid slow mode';
  end if;

  update public.conversations
  set
    post_policy = target_post_policy,
    allow_photos_videos = coalesce(target_allow_photos_videos, true),
    allow_documents = coalesce(target_allow_documents, true),
    allow_voice_notes = coalesce(target_allow_voice_notes, true),
    slow_mode_seconds = target_slow_mode_seconds,
    updated_at = now()
  where id = target_conversation_id;
end;
$$;

revoke all on function public.set_conversation_settings(
  uuid, public.conversation_post_policy, boolean, boolean, boolean, integer
) from public, anon;
grant execute on function public.set_conversation_settings(
  uuid, public.conversation_post_policy, boolean, boolean, boolean, integer
) to authenticated;

-- Delete a message: the sender, or any mentor of the academy.
-- Returns the storage paths of its files so the server can remove them.
create or replace function public.delete_conversation_message(target_message_id uuid)
returns setof text
language plpgsql
security definer
set search_path = ''
as $$
declare
  message_row public.messages%rowtype;
begin
  select * into message_row
  from public.messages
  where id = target_message_id
    and deleted_at is null;

  if message_row.id is null
    or not (
      message_row.sender_user_id = auth.uid()
      or public.is_trader_member(message_row.trader_id)
    ) then
    raise exception 'forbidden';
  end if;

  update public.messages
  set deleted_at = now(), body = 'This message was deleted'
  where id = target_message_id;

  return query
    delete from public.message_attachments attachment
    where attachment.message_id = target_message_id
    returning attachment.storage_path;
end;
$$;

revoke all on function public.delete_conversation_message(uuid) from public, anon;
grant execute on function public.delete_conversation_message(uuid) to authenticated;
