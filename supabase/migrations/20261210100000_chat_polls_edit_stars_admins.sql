-- Chat round 5, for every academy:
--  * Polls: mentors and group admins ask a question, members vote.
--  * Edit a sent message within 15 minutes (shown as "edited").
--  * Starred messages: each person keeps their own list.
--  * Group admins: a mentor can make a student an admin of one chat. Admins
--    can send when only admins may send, pin, delete messages and post polls,
--    but cannot change the group settings.
--  * Auto-join: a group chat can be set so newly approved students join it.
--  * Live updates: reactions and poll votes are sent over realtime, and
--    "typing…" uses private realtime channels only chat members can join.
-- Every check uses the chat's own academy (trader_id), so nothing crosses
-- academies.

alter table public.conversation_members
  add column if not exists is_admin boolean not null default false;

alter table public.conversations
  add column if not exists auto_join_new_students boolean not null default false;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.is_conversation_admin(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.conversation_members member
    where member.conversation_id = target_conversation_id
      and member.user_id = auth.uid()
      and member.is_admin
  );
$$;

revoke all on function public.is_conversation_admin(uuid) from public, anon;
grant execute on function public.is_conversation_admin(uuid) to authenticated;

-- Admins may send even when only mentors/admins can send.
create or replace function public.can_post_to_conversation(target_conversation_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.conversations conversation
    join public.conversation_members member
      on member.conversation_id = conversation.id
    where conversation.id = target_conversation_id
      and member.user_id = auth.uid()
      and not conversation.is_archived
      and (
        conversation.post_policy = 'everyone'
        or member.is_admin
        or public.is_trader_member(conversation.trader_id)
      )
  );
$$;

-- ---------------------------------------------------------------------------
-- Group admins
-- ---------------------------------------------------------------------------

create or replace function public.set_conversation_admin(
  target_conversation_id uuid,
  target_user_id uuid,
  target_is_admin boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  conversation_row public.conversations%rowtype;
begin
  select * into conversation_row
  from public.conversations
  where id = target_conversation_id
    and type = 'group';

  if conversation_row.id is null
    or not public.is_trader_member(conversation_row.trader_id) then
    raise exception 'forbidden';
  end if;

  update public.conversation_members member
  set is_admin = coalesce(target_is_admin, false)
  where member.conversation_id = target_conversation_id
    and member.user_id = target_user_id
    and member.trader_id = conversation_row.trader_id
    and not exists (
      select 1 from public.trader_members mentor
      where mentor.trader_id = conversation_row.trader_id
        and mentor.user_id = target_user_id
    );

  if not found then
    raise exception 'not a student in this chat';
  end if;
end;
$$;

revoke all on function public.set_conversation_admin(uuid, uuid, boolean) from public, anon;
grant execute on function public.set_conversation_admin(uuid, uuid, boolean) to authenticated;

-- Pin: mentors, or admins of that chat.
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
    or not (
      public.is_trader_member(message_row.trader_id)
      or public.is_conversation_admin(message_row.conversation_id)
    ) then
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

-- Delete: the sender, a mentor, or an admin of that chat.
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
      or public.is_conversation_admin(message_row.conversation_id)
    ) then
    raise exception 'forbidden';
  end if;

  update public.messages
  set deleted_at = now(), body = 'This message was deleted', pinned_at = null, pinned_by = null
  where id = target_message_id;

  return query
    delete from public.message_attachments attachment
    where attachment.message_id = target_message_id
    returning attachment.storage_path;
end;
$$;

-- ---------------------------------------------------------------------------
-- Edit within 15 minutes
-- ---------------------------------------------------------------------------

create or replace function public.edit_conversation_message(
  target_message_id uuid,
  target_body text
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  message_row public.messages%rowtype;
  normalized_body text := nullif(trim(target_body), '');
begin
  select * into message_row
  from public.messages
  where id = target_message_id
    and deleted_at is null;

  if message_row.id is null
    or message_row.sender_user_id <> auth.uid()
    or not public.is_conversation_member(message_row.conversation_id) then
    raise exception 'forbidden';
  end if;

  if message_row.created_at < now() - interval '15 minutes' then
    raise exception 'edit_window_closed';
  end if;

  if exists (select 1 from public.message_polls poll where poll.message_id = target_message_id) then
    raise exception 'forbidden';
  end if;

  if normalized_body is null then
    raise exception 'message content is required';
  end if;

  if char_length(normalized_body) > 5000 then
    raise exception 'message is too long';
  end if;

  update public.messages
  set body = normalized_body, edited_at = now()
  where id = target_message_id;
end;
$$;

-- ---------------------------------------------------------------------------
-- Stars (personal)
-- ---------------------------------------------------------------------------

create table if not exists public.message_stars (
  user_id uuid not null references public.profiles(id) on delete cascade,
  message_id uuid not null references public.messages(id) on delete cascade,
  trader_id uuid not null references public.traders(id) on delete cascade,
  conversation_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (user_id, message_id)
);

create index if not exists message_stars_conversation_idx
  on public.message_stars (user_id, conversation_id);

alter table public.message_stars enable row level security;

drop policy if exists "people read their own stars" on public.message_stars;
create policy "people read their own stars"
on public.message_stars
for select
to authenticated
using (user_id = (select auth.uid()));

revoke insert, update, delete on public.message_stars from anon, authenticated;
grant select on public.message_stars to authenticated;

create or replace function public.toggle_message_star(target_message_id uuid)
returns boolean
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
      public.is_conversation_member(message_row.conversation_id)
      or public.is_trader_member(message_row.trader_id)
    ) then
    raise exception 'forbidden';
  end if;

  delete from public.message_stars
  where user_id = auth.uid() and message_id = target_message_id;
  if found then
    return false;
  end if;

  insert into public.message_stars (user_id, message_id, trader_id, conversation_id)
  values (auth.uid(), target_message_id, message_row.trader_id, message_row.conversation_id);
  return true;
end;
$$;

-- ---------------------------------------------------------------------------
-- Polls
-- ---------------------------------------------------------------------------

create table if not exists public.message_polls (
  message_id uuid primary key references public.messages(id) on delete cascade,
  trader_id uuid not null references public.traders(id) on delete cascade,
  conversation_id uuid not null,
  question text not null check (char_length(question) between 1 and 300),
  options text[] not null check (cardinality(options) between 2 and 10),
  allow_multiple boolean not null default false,
  created_at timestamptz not null default now()
);

create table if not exists public.message_poll_votes (
  message_id uuid not null references public.message_polls(message_id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  option_index integer not null check (option_index between 0 and 9),
  trader_id uuid not null references public.traders(id) on delete cascade,
  conversation_id uuid not null,
  created_at timestamptz not null default now(),
  primary key (message_id, user_id, option_index)
);

create index if not exists message_poll_votes_conversation_idx
  on public.message_poll_votes (conversation_id);

alter table public.message_polls enable row level security;
alter table public.message_poll_votes enable row level security;

drop policy if exists "participants read polls" on public.message_polls;
create policy "participants read polls"
on public.message_polls
for select
to authenticated
using (
  public.is_conversation_member(conversation_id)
  or public.is_trader_member(trader_id)
  or public.is_super_admin()
);

drop policy if exists "participants read poll votes" on public.message_poll_votes;
create policy "participants read poll votes"
on public.message_poll_votes
for select
to authenticated
using (
  public.is_conversation_member(conversation_id)
  or public.is_trader_member(trader_id)
  or public.is_super_admin()
);

revoke insert, update, delete on public.message_polls from anon, authenticated;
revoke insert, update, delete on public.message_poll_votes from anon, authenticated;
grant select on public.message_polls to authenticated;
grant select on public.message_poll_votes to authenticated;

create or replace function public.create_conversation_poll(
  target_conversation_id uuid,
  target_client_message_id uuid,
  target_question text,
  target_options text[],
  target_allow_multiple boolean default false
)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  conversation_row public.conversations%rowtype;
  clean_question text := nullif(trim(target_question), '');
  clean_options text[];
  created_message_id uuid;
begin
  select * into conversation_row
  from public.conversations
  where id = target_conversation_id;

  if conversation_row.id is null
    or not public.can_post_to_conversation(target_conversation_id)
    or not (
      public.is_trader_member(conversation_row.trader_id)
      or public.is_conversation_admin(target_conversation_id)
    ) then
    raise exception 'forbidden';
  end if;

  select coalesce(array_agg(left(trim(option), 100) order by ordinality), '{}')
  into clean_options
  from unnest(coalesce(target_options, '{}')) with ordinality as option
  where nullif(trim(option), '') is not null;

  if clean_question is null
    or char_length(clean_question) > 300
    or cardinality(clean_options) < 2
    or cardinality(clean_options) > 10 then
    raise exception 'invalid poll';
  end if;

  insert into public.messages (
    trader_id, conversation_id, sender_user_id, client_message_id, body
  )
  values (
    conversation_row.trader_id,
    target_conversation_id,
    auth.uid(),
    target_client_message_id,
    'Poll: ' || clean_question
  )
  on conflict (conversation_id, sender_user_id, client_message_id)
  do update set client_message_id = excluded.client_message_id
  returning id into created_message_id;

  insert into public.message_polls (
    message_id, trader_id, conversation_id, question, options, allow_multiple
  )
  values (
    created_message_id,
    conversation_row.trader_id,
    target_conversation_id,
    clean_question,
    clean_options,
    coalesce(target_allow_multiple, false)
  )
  on conflict (message_id) do nothing;

  return created_message_id;
end;
$$;

-- Replaces the person's votes on a poll. An empty list takes the vote back.
create or replace function public.vote_conversation_poll(
  target_message_id uuid,
  target_option_indexes integer[]
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  poll_row public.message_polls%rowtype;
  clean_indexes integer[];
begin
  select poll.* into poll_row
  from public.message_polls poll
  join public.messages message on message.id = poll.message_id
  where poll.message_id = target_message_id
    and message.deleted_at is null;

  if poll_row.message_id is null
    or not public.is_conversation_member(poll_row.conversation_id) then
    raise exception 'forbidden';
  end if;

  select coalesce(array_agg(distinct index), '{}')
  into clean_indexes
  from unnest(coalesce(target_option_indexes, '{}')) as index;

  if exists (
    select 1 from unnest(clean_indexes) as index
    where index < 0 or index >= cardinality(poll_row.options)
  ) then
    raise exception 'invalid option';
  end if;

  if not poll_row.allow_multiple and cardinality(clean_indexes) > 1 then
    raise exception 'one option only';
  end if;

  delete from public.message_poll_votes
  where message_id = target_message_id and user_id = auth.uid();

  insert into public.message_poll_votes (
    message_id, user_id, option_index, trader_id, conversation_id
  )
  select target_message_id, auth.uid(), index, poll_row.trader_id, poll_row.conversation_id
  from unnest(clean_indexes) as index;
end;
$$;

-- ---------------------------------------------------------------------------
-- Auto-join for newly approved students
-- ---------------------------------------------------------------------------

create or replace function public.set_conversation_auto_join(
  target_conversation_id uuid,
  target_auto_join boolean
)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  resolved_trader_id uuid;
begin
  select conversation.trader_id into resolved_trader_id
  from public.conversations conversation
  where conversation.id = target_conversation_id
    and conversation.type = 'group';

  if resolved_trader_id is null
    or not public.is_trader_member(resolved_trader_id) then
    raise exception 'forbidden';
  end if;

  update public.conversations
  set auto_join_new_students = coalesce(target_auto_join, false), updated_at = now()
  where id = target_conversation_id;
end;
$$;

create or replace function public.sync_verified_announcement_members()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  all_students_group_id uuid;
  all_students_conversation_id uuid;
begin
  if new.status = 'verified'
    and old.status is distinct from new.status then
    all_students_group_id := public.ensure_all_students_group(new.trader_id);

    insert into public.student_group_members (
      trader_id, group_id, application_id, added_by
    )
    values (
      new.trader_id,
      all_students_group_id,
      new.id,
      coalesce(new.reviewed_by, new.student_user_id)
    )
    on conflict (group_id, application_id) do nothing;

    -- Groups whose chat is set to take new students automatically.
    insert into public.student_group_members (
      trader_id, group_id, application_id, added_by
    )
    select
      new.trader_id,
      conversation.group_id,
      new.id,
      coalesce(new.reviewed_by, new.student_user_id)
    from public.conversations conversation
    join public.student_groups student_group
      on student_group.id = conversation.group_id
      and student_group.trader_id = new.trader_id
      and student_group.is_active
    where conversation.trader_id = new.trader_id
      and conversation.type = 'group'
      and conversation.auto_join_new_students
      and not conversation.is_archived
    on conflict (group_id, application_id) do nothing;

    select id
    into all_students_conversation_id
    from public.conversations
    where group_id = all_students_group_id
      and type = 'group';

    insert into public.conversation_members (
      trader_id, conversation_id, user_id, member_role
    )
    values (
      new.trader_id, all_students_conversation_id, new.student_user_id, 'member'
    )
    on conflict (conversation_id, user_id) do nothing;

    insert into public.conversation_members (
      trader_id, conversation_id, user_id, member_role
    )
    select new.trader_id, conversation.id, new.student_user_id, 'member'
    from public.conversations conversation
    where conversation.trader_id = new.trader_id
      and conversation.type = 'announcement'
      and conversation.group_id is null
    on conflict (conversation_id, user_id) do nothing;

    insert into public.conversation_members (
      trader_id, conversation_id, user_id, member_role
    )
    select new.trader_id, conversation.id, new.student_user_id, 'member'
    from public.student_group_members group_member
    join public.conversations conversation
      on conversation.group_id = group_member.group_id
      and conversation.trader_id = group_member.trader_id
      and conversation.type = 'group'
    where group_member.application_id = new.id
    on conflict (conversation_id, user_id) do nothing;

    -- Auto-join group chats that have no student group behind them.
    insert into public.conversation_members (
      trader_id, conversation_id, user_id, member_role
    )
    select new.trader_id, conversation.id, new.student_user_id, 'member'
    from public.conversations conversation
    where conversation.trader_id = new.trader_id
      and conversation.type = 'group'
      and conversation.auto_join_new_students
      and not conversation.is_archived
    on conflict (conversation_id, user_id) do nothing;

    insert into public.conversation_members (
      trader_id, conversation_id, user_id, member_role
    )
    select new.trader_id, conversation.id, new.student_user_id, 'member'
    from public.conversations conversation
    where conversation.trader_id = new.trader_id
      and conversation.type = 'direct'
      and conversation.direct_student_user_id = new.student_user_id
    on conflict (conversation_id, user_id) do nothing;
  elsif old.status = 'verified'
    and new.status is distinct from old.status then
    delete from public.student_group_members
    where application_id = new.id
      and trader_id = new.trader_id;

    delete from public.conversation_members member
    using public.conversations conversation
    where member.conversation_id = conversation.id
      and conversation.trader_id = new.trader_id
      and member.user_id = new.student_user_id
      and member.member_role = 'member';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Grants
-- ---------------------------------------------------------------------------

revoke all on function public.edit_conversation_message(uuid, text) from public, anon;
grant execute on function public.edit_conversation_message(uuid, text) to authenticated;
revoke all on function public.toggle_message_star(uuid) from public, anon;
grant execute on function public.toggle_message_star(uuid) to authenticated;
revoke all on function public.create_conversation_poll(uuid, uuid, text, text[], boolean) from public, anon;
grant execute on function public.create_conversation_poll(uuid, uuid, text, text[], boolean) to authenticated;
revoke all on function public.vote_conversation_poll(uuid, integer[]) from public, anon;
grant execute on function public.vote_conversation_poll(uuid, integer[]) to authenticated;
revoke all on function public.set_conversation_auto_join(uuid, boolean) from public, anon;
grant execute on function public.set_conversation_auto_join(uuid, boolean) to authenticated;

-- ---------------------------------------------------------------------------
-- Live updates
-- ---------------------------------------------------------------------------

do $$
begin
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_reactions'
  ) then
    alter publication supabase_realtime add table public.message_reactions;
  end if;
  if not exists (
    select 1 from pg_publication_tables
    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'message_poll_votes'
  ) then
    alter publication supabase_realtime add table public.message_poll_votes;
  end if;
end;
$$;

-- "typing…" goes over private channels named typing:<conversation id>.
-- Only members of that chat can listen or send on it.
create or replace function public.realtime_topic_conversation_id(topic text)
returns uuid
language plpgsql
immutable
set search_path = ''
as $$
begin
  if topic !~ '^typing:[0-9a-fA-F-]{36}$' then
    return null;
  end if;
  return substring(topic from 8)::uuid;
exception when others then
  return null;
end;
$$;

grant execute on function public.realtime_topic_conversation_id(text) to authenticated;

drop policy if exists "chat members receive typing" on realtime.messages;
create policy "chat members receive typing"
on realtime.messages
for select
to authenticated
using (
  realtime.messages.extension = 'broadcast'
  and public.is_conversation_member(
    public.realtime_topic_conversation_id((select realtime.topic()))
  )
);

drop policy if exists "chat members send typing" on realtime.messages;
create policy "chat members send typing"
on realtime.messages
for insert
to authenticated
with check (
  realtime.messages.extension = 'broadcast'
  and public.is_conversation_member(
    public.realtime_topic_conversation_id((select realtime.topic()))
  )
);
