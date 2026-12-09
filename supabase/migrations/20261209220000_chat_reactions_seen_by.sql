-- Chat round 2, for every academy:
--  * Emoji reactions on messages (anyone in the chat, one of a fixed set).
--  * "Seen by" for mentors: who has opened the chat since a message was sent.
--  * Slow mode is removed from the app, so switch it off everywhere.

create table if not exists public.message_reactions (
  id uuid primary key default gen_random_uuid(),
  trader_id uuid not null references public.traders(id) on delete cascade,
  conversation_id uuid not null,
  message_id uuid not null references public.messages(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  emoji text not null check (emoji in ('👍', '❤️', '😂', '😮', '🙏', '🔥')),
  created_at timestamptz not null default now(),
  unique (message_id, user_id, emoji)
);

create index if not exists message_reactions_conversation_idx
  on public.message_reactions (conversation_id);

alter table public.message_reactions enable row level security;

drop policy if exists "participants read reactions" on public.message_reactions;
create policy "participants read reactions"
on public.message_reactions
for select
to authenticated
using (
  public.is_super_admin()
  or public.is_conversation_member(conversation_id)
  or public.is_trader_member(trader_id)
);

revoke insert, update, delete on public.message_reactions from anon, authenticated;
grant select on public.message_reactions to authenticated;

-- Adds the reaction, or takes it away if this person already gave it.
create or replace function public.toggle_message_reaction(
  target_message_id uuid,
  target_emoji text
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  message_row public.messages%rowtype;
begin
  if target_emoji not in ('👍', '❤️', '😂', '😮', '🙏', '🔥') then
    raise exception 'invalid emoji';
  end if;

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

  delete from public.message_reactions
  where message_id = target_message_id
    and user_id = auth.uid()
    and emoji = target_emoji;
  if found then
    return false;
  end if;

  insert into public.message_reactions (
    trader_id, conversation_id, message_id, user_id, emoji
  )
  values (
    message_row.trader_id,
    message_row.conversation_id,
    target_message_id,
    auth.uid(),
    target_emoji
  )
  on conflict do nothing;
  return true;
end;
$$;

revoke all on function public.toggle_message_reaction(uuid, text) from public, anon;
grant execute on function public.toggle_message_reaction(uuid, text) to authenticated;

-- Mentors only: chat members (not the sender) who opened the chat after
-- the message was sent.
create or replace function public.message_seen_by(target_message_id uuid)
returns table (user_id uuid, full_name text, seen_at timestamptz)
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
    select member.user_id, coalesce(profile.full_name, 'Member'), member.last_read_at
    from public.conversation_members member
    left join public.profiles profile on profile.id = member.user_id
    where member.conversation_id = message_row.conversation_id
      and member.trader_id = message_row.trader_id
      and member.user_id <> message_row.sender_user_id
      and member.last_read_at is not null
      and member.last_read_at >= message_row.created_at
    order by member.last_read_at desc;
end;
$$;

revoke all on function public.message_seen_by(uuid) from public, anon;
grant execute on function public.message_seen_by(uuid) to authenticated;

update public.conversations
set slow_mode_seconds = 0
where slow_mode_seconds <> 0;
