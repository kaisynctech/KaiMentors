-- Community feed: a proper academy community.
--
--  * Students and mentors post to one academy feed (text with links, up to
--    4 photos), under a topic. Announcements are mentors only.
--  * Mentors choose who can post: everyone, everyone with approval, or
--    mentors only; and whether comments are on.
--  * Reactions on posts and comments (one per person), comments with one
--    level of replies, pinned posts, locked comments, hidden posts.
--  * Mentors can mute a student (no posting or commenting), and anyone can
--    report a post or comment for the mentors to review.
--
-- Every row carries trader_id, and every read and write is checked against
-- that academy, so nothing crosses academies. All writes go through the
-- functions below; there are no direct insert/update policies.

-- ─── Tables ──────────────────────────────────────────────────────────────────

create table if not exists public.community_settings (
  trader_id        uuid primary key references public.traders(id) on delete cascade,
  post_policy      text not null default 'everyone'
                   check (post_policy in ('everyone', 'approval', 'mentors_only')),
  comments_enabled boolean not null default true,
  updated_at       timestamptz not null default now(),
  updated_by       uuid references auth.users(id) on delete set null
);

create table if not exists public.community_posts (
  id             uuid primary key default gen_random_uuid(),
  trader_id      uuid not null references public.traders(id) on delete cascade,
  author_id      uuid references auth.users(id) on delete set null,
  topic          text not null default 'general'
                 check (topic in ('announcements', 'trade_ideas', 'wins', 'questions', 'lessons', 'general')),
  body           text not null check (char_length(body) between 1 and 5000),
  image_paths    text[] not null default '{}' check (cardinality(image_paths) <= 4),
  status         text not null default 'published'
                 check (status in ('published', 'pending', 'hidden')),
  pinned_at      timestamptz,
  comments_locked boolean not null default false,
  edited_at      timestamptz,
  created_at     timestamptz not null default now()
);

create index if not exists community_posts_feed
  on public.community_posts (trader_id, status, created_at desc);
create index if not exists community_posts_author
  on public.community_posts (author_id);

create table if not exists public.community_comments (
  id          uuid primary key default gen_random_uuid(),
  trader_id   uuid not null references public.traders(id) on delete cascade,
  post_id     uuid not null references public.community_posts(id) on delete cascade,
  parent_id   uuid references public.community_comments(id) on delete cascade,
  author_id   uuid references auth.users(id) on delete set null,
  body        text not null check (char_length(body) between 1 and 2000),
  mentioned_user_ids uuid[] not null default '{}',
  edited_at   timestamptz,
  deleted_at  timestamptz,
  created_at  timestamptz not null default now()
);

create index if not exists community_comments_post
  on public.community_comments (post_id, created_at);
create index if not exists community_comments_trader
  on public.community_comments (trader_id);

create table if not exists public.community_reactions (
  id          uuid primary key default gen_random_uuid(),
  trader_id   uuid not null references public.traders(id) on delete cascade,
  target_type text not null check (target_type in ('post', 'comment')),
  target_id   uuid not null,
  user_id     uuid not null references auth.users(id) on delete cascade,
  emoji       text not null check (emoji in ('👍', '❤️', '🔥', '😂', '😮', '👏')),
  created_at  timestamptz not null default now(),
  unique (user_id, target_type, target_id)
);

create index if not exists community_reactions_target
  on public.community_reactions (target_type, target_id);

create table if not exists public.community_mutes (
  trader_id  uuid not null references public.traders(id) on delete cascade,
  user_id    uuid not null references auth.users(id) on delete cascade,
  muted_by   uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (trader_id, user_id)
);

create table if not exists public.community_reports (
  id          uuid primary key default gen_random_uuid(),
  trader_id   uuid not null references public.traders(id) on delete cascade,
  post_id     uuid references public.community_posts(id) on delete cascade,
  comment_id  uuid references public.community_comments(id) on delete cascade,
  reporter_id uuid references auth.users(id) on delete set null,
  reason      text check (char_length(reason) <= 500),
  resolved_at timestamptz,
  resolved_by uuid references auth.users(id) on delete set null,
  created_at  timestamptz not null default now(),
  check (post_id is not null or comment_id is not null)
);

create index if not exists community_reports_open
  on public.community_reports (trader_id) where resolved_at is null;

-- ─── Read access ─────────────────────────────────────────────────────────────

alter table public.community_settings  enable row level security;
alter table public.community_posts     enable row level security;
alter table public.community_comments  enable row level security;
alter table public.community_reactions enable row level security;
alter table public.community_mutes     enable row level security;
alter table public.community_reports   enable row level security;

drop policy if exists "community settings readable by academy" on public.community_settings;
create policy "community settings readable by academy"
  on public.community_settings for select
  using (public.has_student_module_access(trader_id));

-- Mentors see every post; students see published posts and their own.
drop policy if exists "community posts readable by academy" on public.community_posts;
create policy "community posts readable by academy"
  on public.community_posts for select
  using (
    public.is_trader_member(trader_id)
    or public.is_super_admin()
    or (
      public.has_student_module_access(trader_id)
      and (status = 'published' or author_id = auth.uid())
    )
  );

drop policy if exists "community comments readable by academy" on public.community_comments;
create policy "community comments readable by academy"
  on public.community_comments for select
  using (
    public.is_trader_member(trader_id)
    or public.is_super_admin()
    or (
      public.has_student_module_access(trader_id)
      and exists (
        select 1 from public.community_posts p
         where p.id = community_comments.post_id
           and (p.status = 'published' or p.author_id = auth.uid())
      )
    )
  );

drop policy if exists "community reactions readable by academy" on public.community_reactions;
create policy "community reactions readable by academy"
  on public.community_reactions for select
  using (public.has_student_module_access(trader_id));

drop policy if exists "community mutes readable by mentors or self" on public.community_mutes;
create policy "community mutes readable by mentors or self"
  on public.community_mutes for select
  using (public.is_trader_member(trader_id) or user_id = auth.uid());

drop policy if exists "community reports readable by mentors" on public.community_reports;
create policy "community reports readable by mentors"
  on public.community_reports for select
  using (public.is_trader_member(trader_id) or public.is_super_admin());

-- ─── Helpers ─────────────────────────────────────────────────────────────────

create or replace function public.community_post_policy(target_trader_id uuid)
returns text
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(
    (select s.post_policy from public.community_settings s where s.trader_id = target_trader_id),
    'everyone'
  );
$$;

create or replace function public.community_comments_enabled(target_trader_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select coalesce(
    (select s.comments_enabled from public.community_settings s where s.trader_id = target_trader_id),
    true
  );
$$;

create or replace function public.is_community_muted(target_trader_id uuid)
returns boolean
language sql
stable
security definer
set search_path to ''
as $$
  select exists (
    select 1 from public.community_mutes m
    where m.trader_id = target_trader_id and m.user_id = auth.uid()
  );
$$;

-- ─── Posts ───────────────────────────────────────────────────────────────────

create or replace function public.create_community_post(
  target_trader_id uuid,
  post_topic text,
  post_body text,
  post_image_paths text[] default '{}'
)
returns table (post_id uuid, post_status text)
language plpgsql
security definer
set search_path to ''
as $$
declare
  is_mentor boolean := public.is_trader_member(target_trader_id);
  clean_body text := btrim(coalesce(post_body, ''));
  clean_paths text[] := coalesce(post_image_paths, '{}');
  policy text := public.community_post_policy(target_trader_id);
  new_status text := 'published';
  new_id uuid;
  path text;
begin
  if auth.uid() is null or not public.has_student_module_access(target_trader_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not is_mentor then
    if public.is_community_muted(target_trader_id) then
      raise exception 'muted' using errcode = '42501';
    end if;
    if policy = 'mentors_only' then
      raise exception 'mentors_only' using errcode = '42501';
    end if;
    if post_topic = 'announcements' then
      raise exception 'announcements_mentors_only' using errcode = '42501';
    end if;
    if policy = 'approval' then
      new_status := 'pending';
    end if;
  end if;
  if clean_body = '' then
    raise exception 'empty' using errcode = '22023';
  end if;
  if cardinality(clean_paths) > 4 then
    raise exception 'too_many_images' using errcode = '22023';
  end if;
  -- Photos must be this person's own uploads in this academy's folder.
  foreach path in array clean_paths loop
    if path is null
      or position('..' in path) > 0
      or path not like target_trader_id::text || '/community/' || auth.uid()::text || '/%' then
      raise exception 'invalid_image' using errcode = '22023';
    end if;
  end loop;

  insert into public.community_posts (trader_id, author_id, topic, body, image_paths, status)
  values (target_trader_id, auth.uid(), coalesce(post_topic, 'general'), clean_body, clean_paths, new_status)
  returning id into new_id;

  return query select new_id, new_status;
end;
$$;

-- Authors edit their own text and topic.
create or replace function public.edit_community_post(
  target_post_id uuid,
  post_topic text,
  post_body text
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare
  post record;
  clean_body text := btrim(coalesce(post_body, ''));
begin
  select * into post from public.community_posts where id = target_post_id;
  if not found or post.author_id is distinct from auth.uid()
    or not public.has_student_module_access(post.trader_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if clean_body = '' then
    raise exception 'empty' using errcode = '22023';
  end if;
  if post_topic = 'announcements' and not public.is_trader_member(post.trader_id) then
    raise exception 'announcements_mentors_only' using errcode = '42501';
  end if;
  update public.community_posts
     set body = clean_body, topic = coalesce(post_topic, topic), edited_at = now()
   where id = target_post_id;
  return true;
end;
$$;

-- Author or a mentor of that academy. Returns the photo paths so the server
-- can remove the files.
create or replace function public.delete_community_post(target_post_id uuid)
returns text[]
language plpgsql
security definer
set search_path to ''
as $$
declare
  post record;
begin
  select * into post from public.community_posts where id = target_post_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not (
    public.is_trader_member(post.trader_id)
    or (post.author_id = auth.uid() and public.has_student_module_access(post.trader_id))
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.community_reactions
   where (target_type = 'post' and target_id = target_post_id)
      or (target_type = 'comment' and target_id in (
            select c.id from public.community_comments c where c.post_id = target_post_id));
  delete from public.community_posts where id = target_post_id;
  return post.image_paths;
end;
$$;

-- Mentor tools: pin, unpin, hide, show, approve, lock, unlock.
create or replace function public.moderate_community_post(target_post_id uuid, moderation text)
returns table (post_status text, author_id uuid, trader_id uuid)
language plpgsql
security definer
set search_path to ''
as $$
declare
  post record;
begin
  select * into post from public.community_posts p where p.id = target_post_id;
  if not found or not public.is_trader_member(post.trader_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if moderation = 'pin' then
    update public.community_posts p set pinned_at = now() where p.id = target_post_id;
  elsif moderation = 'unpin' then
    update public.community_posts p set pinned_at = null where p.id = target_post_id;
  elsif moderation = 'hide' then
    update public.community_posts p set status = 'hidden', pinned_at = null where p.id = target_post_id;
  elsif moderation in ('show', 'approve') then
    update public.community_posts p set status = 'published' where p.id = target_post_id;
  elsif moderation = 'lock' then
    update public.community_posts p set comments_locked = true where p.id = target_post_id;
  elsif moderation = 'unlock' then
    update public.community_posts p set comments_locked = false where p.id = target_post_id;
  else
    raise exception 'invalid_action' using errcode = '22023';
  end if;
  return query
    select p.status, p.author_id, p.trader_id from public.community_posts p where p.id = target_post_id;
end;
$$;

-- ─── Comments ────────────────────────────────────────────────────────────────

create or replace function public.create_community_comment(
  target_post_id uuid,
  comment_body text,
  target_parent_id uuid default null,
  target_mentioned_user_ids uuid[] default '{}'
)
returns table (comment_id uuid, parent_id uuid, mentioned_user_ids uuid[])
language plpgsql
security definer
set search_path to ''
as $$
declare
  post record;
  parent record;
  top_parent uuid := null;
  clean_body text := btrim(coalesce(comment_body, ''));
  is_mentor boolean;
  clean_mentions uuid[];
  new_id uuid;
begin
  select * into post from public.community_posts p where p.id = target_post_id;
  if not found or not public.has_student_module_access(post.trader_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  is_mentor := public.is_trader_member(post.trader_id);
  if post.status <> 'published' and not is_mentor then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if not is_mentor then
    if public.is_community_muted(post.trader_id) then
      raise exception 'muted' using errcode = '42501';
    end if;
    if post.comments_locked or not public.community_comments_enabled(post.trader_id) then
      raise exception 'comments_off' using errcode = '42501';
    end if;
  end if;
  if clean_body = '' then
    raise exception 'empty' using errcode = '22023';
  end if;

  -- Replies hang off a top-level comment of the same post.
  if target_parent_id is not null then
    select * into parent from public.community_comments c where c.id = target_parent_id;
    if not found or parent.post_id <> target_post_id then
      raise exception 'invalid_parent' using errcode = '22023';
    end if;
    top_parent := coalesce(parent.parent_id, parent.id);
  end if;

  -- Only people in this academy can be mentioned.
  select coalesce(array_agg(distinct u.id), '{}')
    into clean_mentions
    from unnest(coalesce(target_mentioned_user_ids, '{}')) as u(id)
   where u.id <> auth.uid()
     and (
       exists (select 1 from public.trader_members tm where tm.trader_id = post.trader_id and tm.user_id = u.id)
       or exists (
         select 1 from public.student_applications sa
          where sa.trader_id = post.trader_id and sa.student_user_id = u.id and sa.status <> 'rejected')
     );

  insert into public.community_comments (trader_id, post_id, parent_id, author_id, body, mentioned_user_ids)
  values (post.trader_id, target_post_id, top_parent, auth.uid(), clean_body, clean_mentions)
  returning id into new_id;

  return query select new_id, top_parent, clean_mentions;
end;
$$;

-- Author or mentor. Removed comments keep their place so replies still read
-- in order, but the text is cleared.
create or replace function public.delete_community_comment(target_comment_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare
  comment record;
begin
  select * into comment from public.community_comments c where c.id = target_comment_id;
  if not found then
    raise exception 'not_found' using errcode = 'P0002';
  end if;
  if not (
    public.is_trader_member(comment.trader_id)
    or (comment.author_id = auth.uid() and public.has_student_module_access(comment.trader_id))
  ) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  delete from public.community_reactions r
   where r.target_type = 'comment' and r.target_id = target_comment_id;
  if exists (select 1 from public.community_comments c where c.parent_id = target_comment_id) then
    update public.community_comments c
       set deleted_at = now(), body = '[removed]', mentioned_user_ids = '{}'
     where c.id = target_comment_id;
  else
    delete from public.community_comments c where c.id = target_comment_id;
  end if;
  return true;
end;
$$;

-- ─── Reactions ───────────────────────────────────────────────────────────────

-- Same emoji again removes it; another emoji replaces it. Returns the
-- person's reaction afterwards (null when removed).
create or replace function public.toggle_community_reaction(
  reaction_target_type text,
  reaction_target_id uuid,
  reaction_emoji text
)
returns text
language plpgsql
security definer
set search_path to ''
as $$
declare
  target_trader uuid;
  existing text;
begin
  if reaction_target_type = 'post' then
    select p.trader_id into target_trader from public.community_posts p
     where p.id = reaction_target_id
       and (p.status = 'published' or public.is_trader_member(p.trader_id));
  elsif reaction_target_type = 'comment' then
    select c.trader_id into target_trader from public.community_comments c
     where c.id = reaction_target_id and c.deleted_at is null;
  end if;
  if target_trader is null or not public.has_student_module_access(target_trader) then
    raise exception 'forbidden' using errcode = '42501';
  end if;

  select r.emoji into existing from public.community_reactions r
   where r.user_id = auth.uid() and r.target_type = reaction_target_type and r.target_id = reaction_target_id;

  if existing = reaction_emoji then
    delete from public.community_reactions r
     where r.user_id = auth.uid() and r.target_type = reaction_target_type and r.target_id = reaction_target_id;
    return null;
  end if;

  insert into public.community_reactions (trader_id, target_type, target_id, user_id, emoji)
  values (target_trader, reaction_target_type, reaction_target_id, auth.uid(), reaction_emoji)
  on conflict (user_id, target_type, target_id) do update set emoji = excluded.emoji, created_at = now();
  return reaction_emoji;
end;
$$;

-- ─── Settings, mutes, reports ────────────────────────────────────────────────

create or replace function public.set_community_settings(
  target_trader_id uuid,
  new_post_policy text,
  new_comments_enabled boolean
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
begin
  if not public.is_trader_member(target_trader_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.community_settings (trader_id, post_policy, comments_enabled, updated_at, updated_by)
  values (target_trader_id, new_post_policy, new_comments_enabled, now(), auth.uid())
  on conflict (trader_id) do update
    set post_policy = excluded.post_policy,
        comments_enabled = excluded.comments_enabled,
        updated_at = now(),
        updated_by = auth.uid();
  return true;
end;
$$;

create or replace function public.set_community_mute(
  target_trader_id uuid,
  target_user_id uuid,
  muted boolean
)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
begin
  if not public.is_trader_member(target_trader_id) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  if exists (select 1 from public.trader_members tm
              where tm.trader_id = target_trader_id and tm.user_id = target_user_id) then
    raise exception 'cannot_mute_mentor' using errcode = '42501';
  end if;
  if muted then
    insert into public.community_mutes (trader_id, user_id, muted_by)
    values (target_trader_id, target_user_id, auth.uid())
    on conflict do nothing;
  else
    delete from public.community_mutes m
     where m.trader_id = target_trader_id and m.user_id = target_user_id;
  end if;
  return muted;
end;
$$;

create or replace function public.report_community_content(
  target_post_id uuid,
  target_comment_id uuid,
  report_reason text
)
returns uuid
language plpgsql
security definer
set search_path to ''
as $$
declare
  target_trader uuid;
  new_id uuid;
begin
  if target_comment_id is not null then
    select c.trader_id, c.post_id into target_trader, target_post_id
      from public.community_comments c where c.id = target_comment_id;
  else
    select p.trader_id into target_trader from public.community_posts p where p.id = target_post_id;
  end if;
  if target_trader is null or not public.has_student_module_access(target_trader) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  insert into public.community_reports (trader_id, post_id, comment_id, reporter_id, reason)
  values (target_trader, target_post_id, target_comment_id, auth.uid(), nullif(btrim(coalesce(report_reason, '')), ''))
  returning id into new_id;
  return new_id;
end;
$$;

create or replace function public.resolve_community_report(target_report_id uuid)
returns boolean
language plpgsql
security definer
set search_path to ''
as $$
declare
  target_trader uuid;
begin
  select r.trader_id into target_trader from public.community_reports r where r.id = target_report_id;
  if target_trader is null or not public.is_trader_member(target_trader) then
    raise exception 'forbidden' using errcode = '42501';
  end if;
  update public.community_reports r
     set resolved_at = now(), resolved_by = auth.uid()
   where r.id = target_report_id;
  return true;
end;
$$;

-- ─── Grants ──────────────────────────────────────────────────────────────────

revoke all on function public.create_community_post(uuid, text, text, text[]) from public, anon;
revoke all on function public.edit_community_post(uuid, text, text) from public, anon;
revoke all on function public.delete_community_post(uuid) from public, anon;
revoke all on function public.moderate_community_post(uuid, text) from public, anon;
revoke all on function public.create_community_comment(uuid, text, uuid, uuid[]) from public, anon;
revoke all on function public.delete_community_comment(uuid) from public, anon;
revoke all on function public.toggle_community_reaction(text, uuid, text) from public, anon;
revoke all on function public.set_community_settings(uuid, text, boolean) from public, anon;
revoke all on function public.set_community_mute(uuid, uuid, boolean) from public, anon;
revoke all on function public.report_community_content(uuid, uuid, text) from public, anon;
revoke all on function public.resolve_community_report(uuid) from public, anon;

grant execute on function public.create_community_post(uuid, text, text, text[]) to authenticated;
grant execute on function public.edit_community_post(uuid, text, text) to authenticated;
grant execute on function public.delete_community_post(uuid) to authenticated;
grant execute on function public.moderate_community_post(uuid, text) to authenticated;
grant execute on function public.create_community_comment(uuid, text, uuid, uuid[]) to authenticated;
grant execute on function public.delete_community_comment(uuid) to authenticated;
grant execute on function public.toggle_community_reaction(text, uuid, text) to authenticated;
grant execute on function public.set_community_settings(uuid, text, boolean) to authenticated;
grant execute on function public.set_community_mute(uuid, uuid, boolean) to authenticated;
grant execute on function public.report_community_content(uuid, uuid, text) to authenticated;
grant execute on function public.resolve_community_report(uuid) to authenticated;

grant select on public.community_settings, public.community_posts, public.community_comments,
  public.community_reactions, public.community_mutes, public.community_reports to authenticated;
