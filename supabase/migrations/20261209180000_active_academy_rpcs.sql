-- Mentor actions must land in the academy being worked in.
--
-- create_student_group, create_group_conversation, create_announcement_conversation
-- and post_daily_signal pick the academy with current_trader_id(), which is the
-- mentor's OLDEST membership. A mentor in several academies who created a group
-- or posted a signal on passii714.com would have written it into their first
-- academy instead. The app now passes the active academy explicitly.

-- 1. current_trader_id() honours an academy chosen for this transaction, but
--    only one the caller belongs to; otherwise it behaves exactly as before.
create or replace function public.current_trader_id()
returns uuid
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(
    (
      select member.trader_id
      from public.trader_members member
      where member.user_id = auth.uid()
        and member.trader_id::text = nullif(current_setting('app.active_trader_id', true), '')
      limit 1
    ),
    (
      select trader_id
      from public.trader_members
      where user_id = auth.uid()
      order by created_at
      limit 1
    )
  );
$$;

-- 2. Picks the academy for the rest of this call, after checking membership.
create or replace function public.use_active_trader(target_trader_id uuid)
returns void
language plpgsql
security definer
set search_path to ''
as $$
begin
  if target_trader_id is null
    or not exists (
      select 1 from public.trader_members member
      where member.user_id = auth.uid() and member.trader_id = target_trader_id
    ) then
    raise exception 'forbidden';
  end if;
  perform set_config('app.active_trader_id', target_trader_id::text, true);
end;
$$;

-- 3. Academy-explicit versions the app calls.
create or replace function public.create_student_group_with_members_in(
  target_trader_id uuid,
  target_name text,
  target_description text,
  target_color text,
  target_application_ids uuid[]
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.use_active_trader(target_trader_id);
  return public.create_student_group_with_members(
    target_name, target_description, target_color, target_application_ids
  );
end;
$$;

create or replace function public.create_group_conversation_in(
  target_trader_id uuid,
  target_title text,
  target_application_ids uuid[],
  target_post_policy public.conversation_post_policy default 'mentors_only'
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.use_active_trader(target_trader_id);
  return public.create_group_conversation(target_title, target_application_ids, target_post_policy);
end;
$$;

create or replace function public.create_announcement_conversation_in(
  target_trader_id uuid,
  target_title text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.use_active_trader(target_trader_id);
  return public.create_announcement_conversation(target_title);
end;
$$;

create or replace function public.post_daily_signal_in(
  target_trader_id uuid,
  target_title text,
  target_body text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
begin
  perform public.use_active_trader(target_trader_id);
  return public.post_daily_signal(target_title, target_body);
end;
$$;

revoke all on function public.use_active_trader(uuid) from public, anon;
revoke all on function public.create_student_group_with_members_in(uuid, text, text, text, uuid[]) from public, anon;
revoke all on function public.create_group_conversation_in(uuid, text, uuid[], public.conversation_post_policy) from public, anon;
revoke all on function public.create_announcement_conversation_in(uuid, text) from public, anon;
revoke all on function public.post_daily_signal_in(uuid, text, text) from public, anon;
grant execute on function public.create_student_group_with_members_in(uuid, text, text, text, uuid[]) to authenticated;
grant execute on function public.create_group_conversation_in(uuid, text, uuid[], public.conversation_post_policy) to authenticated;
grant execute on function public.create_announcement_conversation_in(uuid, text) to authenticated;
grant execute on function public.post_daily_signal_in(uuid, text, text) to authenticated;
grant execute on function public.use_active_trader(uuid) to authenticated;
