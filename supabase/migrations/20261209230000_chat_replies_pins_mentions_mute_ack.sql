-- Chat round 3, for every academy:
--  * Reply to a message (quote), stored in messages.reply_to_id.
--  * @mentions: mentioned chat members get a "mentioned you" notification,
--    even if they muted the chat.
--  * Pin up to 3 messages per chat (mentors).
--  * Mute a chat (per person): no message notifications, no unread dot.
--  * "Got it" messages: mentors ask everyone to confirm; students tap Got it.

alter table public.messages
  add column if not exists mentioned_user_ids uuid[] not null default '{}',
  add column if not exists pinned_at timestamptz,
  add column if not exists pinned_by uuid references public.profiles(id) on delete set null,
  add column if not exists requires_ack boolean not null default false;

create table if not exists public.message_acknowledgements (
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  trader_id uuid not null references public.traders(id) on delete cascade,
  conversation_id uuid not null,
  acknowledged_at timestamptz not null default now(),
  primary key (message_id, user_id)
);

create index if not exists message_acknowledgements_conversation_idx
  on public.message_acknowledgements (conversation_id);

alter table public.message_acknowledgements enable row level security;

drop policy if exists "participants read acknowledgements" on public.message_acknowledgements;
create policy "participants read acknowledgements"
on public.message_acknowledgements
for select
to authenticated
using (
  user_id = (select auth.uid())
  or public.is_super_admin()
  or public.is_trader_member(trader_id)
);

revoke insert, update, delete on public.message_acknowledgements from anon, authenticated;
grant select on public.message_acknowledgements to authenticated;

-- The new create_conversation_message takes a reply, mentions and the
-- "Got it" flag. Drop the old 7-argument version so calls are not ambiguous.
drop function if exists public.create_conversation_message(
  uuid, uuid, text, text, text, text, bigint
);

create or replace function public.create_conversation_message(
  target_conversation_id uuid,
  target_client_message_id uuid,
  target_body text,
  target_attachment_path text default null,
  target_attachment_name text default null,
  target_attachment_mime_type text default null,
  target_attachment_size bigint default null,
  target_reply_to_id uuid default null,
  target_mentioned_user_ids uuid[] default '{}',
  target_requires_ack boolean default false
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
  clean_mentions uuid[];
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

  if target_reply_to_id is not null and not exists (
    select 1 from public.messages message
    where message.id = target_reply_to_id
      and message.conversation_id = target_conversation_id
  ) then
    raise exception 'invalid reply';
  end if;

  if target_requires_ack and not is_staff then
    raise exception 'forbidden';
  end if;

  -- Only people in this chat can be mentioned.
  select coalesce(array_agg(distinct member.user_id), '{}')
  into clean_mentions
  from public.conversation_members member
  where member.conversation_id = target_conversation_id
    and member.user_id = any(coalesce(target_mentioned_user_ids, '{}'))
    and member.user_id <> auth.uid();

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

  insert into public.messages (
    trader_id,
    conversation_id,
    sender_user_id,
    client_message_id,
    body,
    reply_to_id,
    mentioned_user_ids,
    requires_ack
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
    ),
    target_reply_to_id,
    clean_mentions,
    coalesce(target_requires_ack, false)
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
  uuid, uuid, text, text, text, text, bigint, uuid, uuid[], boolean
) from public, anon;
grant execute on function public.create_conversation_message(
  uuid, uuid, text, text, text, text, bigint, uuid, uuid[], boolean
) to authenticated;

-- Notifications: mentioned people always hear about it; everyone else
-- only if they have not muted the chat.
create or replace function public.notify_message_recipients()
returns trigger
language plpgsql
security definer
set search_path = 'public'
as $$
declare
  sender_name text;
  preview text;
begin
  select full_name into sender_name
  from public.profiles
  where id = new.sender_user_id;

  preview := left(new.body, 120);

  insert into public.notifications (user_id, trader_id, conversation_id, type, title, body)
  select
    cm.user_id,
    new.trader_id,
    new.conversation_id,
    case when cm.user_id = any(new.mentioned_user_ids) then 'mention' else 'new_message' end,
    coalesce(sender_name, 'Someone') ||
      case when cm.user_id = any(new.mentioned_user_ids)
        then ' mentioned you'
        else ' sent a message'
      end,
    preview
  from public.conversation_members cm
  where cm.conversation_id = new.conversation_id
    and cm.user_id <> new.sender_user_id
    and (not cm.is_muted or cm.user_id = any(new.mentioned_user_ids));

  return new;
end;
$$;

-- Muted chats don't count towards the unread dot.
create or replace function public.get_unread_conversation_count(p_trader_id uuid default null)
returns bigint
language sql
stable
security definer
set search_path = 'public'
as $$
  select count(*)
  from conversation_members cm
  join conversations c on c.id = cm.conversation_id
  where cm.user_id = auth.uid()
    and not cm.is_muted
    and (p_trader_id is null or c.trader_id = p_trader_id)
    and c.last_message_at is not null
    and (cm.last_read_at is null or cm.last_read_at < c.last_message_at);
$$;

create or replace function public.set_conversation_muted(
  target_conversation_id uuid,
  target_muted boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.conversation_members
  set is_muted = coalesce(target_muted, false)
  where conversation_id = target_conversation_id
    and user_id = auth.uid();
  if not found then
    raise exception 'forbidden';
  end if;
end;
$$;

revoke all on function public.set_conversation_muted(uuid, boolean) from public, anon;
grant execute on function public.set_conversation_muted(uuid, boolean) to authenticated;

-- Mentors pin or unpin; at most 3 pinned per chat (the oldest pin drops off).
create or replace function public.set_message_pinned(
  target_message_id uuid,
  target_pinned boolean
)
returns void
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
    or not public.is_trader_member(message_row.trader_id) then
    raise exception 'forbidden';
  end if;

  if target_pinned then
    update public.messages
    set pinned_at = now(), pinned_by = auth.uid()
    where id = target_message_id;

    update public.messages
    set pinned_at = null, pinned_by = null
    where id in (
      select message.id
      from public.messages message
      where message.conversation_id = message_row.conversation_id
        and message.pinned_at is not null
      order by message.pinned_at desc
      offset 3
    );
  else
    update public.messages
    set pinned_at = null, pinned_by = null
    where id = target_message_id;
  end if;
end;
$$;

revoke all on function public.set_message_pinned(uuid, boolean) from public, anon;
grant execute on function public.set_message_pinned(uuid, boolean) to authenticated;

create or replace function public.acknowledge_message(target_message_id uuid)
returns void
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
    and deleted_at is null
    and requires_ack;

  if message_row.id is null
    or not public.is_conversation_member(message_row.conversation_id) then
    raise exception 'forbidden';
  end if;

  insert into public.message_acknowledgements (
    message_id, user_id, trader_id, conversation_id
  )
  values (
    target_message_id, auth.uid(), message_row.trader_id, message_row.conversation_id
  )
  on conflict do nothing;
end;
$$;

revoke all on function public.acknowledge_message(uuid) from public, anon;
grant execute on function public.acknowledge_message(uuid) to authenticated;

-- Mentors: who tapped "Got it", and who still has not.
create or replace function public.message_ack_status(target_message_id uuid)
returns table (user_id uuid, full_name text, acknowledged_at timestamptz)
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  message_row public.messages%rowtype;
begin
  select * into message_row
  from public.messages
  where id = target_message_id;

  if message_row.id is null
    or not public.is_trader_member(message_row.trader_id) then
    raise exception 'forbidden';
  end if;

  return query
    select member.user_id, coalesce(profile.full_name, 'Member'), ack.acknowledged_at
    from public.conversation_members member
    left join public.profiles profile on profile.id = member.user_id
    left join public.message_acknowledgements ack
      on ack.message_id = target_message_id and ack.user_id = member.user_id
    where member.conversation_id = message_row.conversation_id
      and member.user_id <> message_row.sender_user_id
      and not exists (
        select 1 from public.trader_members mentor
        where mentor.trader_id = message_row.trader_id
          and mentor.user_id = member.user_id
      )
    order by ack.acknowledged_at is null, coalesce(profile.full_name, 'Member');
end;
$$;

revoke all on function public.message_ack_status(uuid) from public, anon;
grant execute on function public.message_ack_status(uuid) to authenticated;
