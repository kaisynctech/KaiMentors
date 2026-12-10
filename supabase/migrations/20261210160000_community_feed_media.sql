-- Community feed, round 2: photos and videos together in one post.
--
--  * Up to 10 photos or videos per post (swipe through them, like
--    Instagram). The column is renamed media_paths to say so.
--  * Students can upload into their own community folder in academies they
--    have access to (mentors could already upload anywhere in theirs).

alter table public.community_posts rename column image_paths to media_paths;
alter table public.community_posts drop constraint if exists community_posts_image_paths_check;
alter table public.community_posts drop constraint if exists community_posts_media_count;
alter table public.community_posts
  add constraint community_posts_media_count check (cardinality(media_paths) <= 10);

-- A post can be just photos or videos, with no text.
alter table public.community_posts drop constraint if exists community_posts_body_check;
alter table public.community_posts drop constraint if exists community_posts_body_or_media;
alter table public.community_posts
  add constraint community_posts_body_or_media check (
    char_length(body) <= 5000 and (char_length(body) >= 1 or cardinality(media_paths) > 0)
  );

drop function if exists public.create_community_post(uuid, text, text, text[]);

create or replace function public.create_community_post(
  target_trader_id uuid,
  post_topic text,
  post_body text,
  post_media_paths text[] default '{}'
)
returns table (post_id uuid, post_status text)
language plpgsql
security definer
set search_path to ''
as $$
declare
  is_mentor boolean := public.is_trader_member(target_trader_id);
  clean_body text := btrim(coalesce(post_body, ''));
  clean_paths text[] := coalesce(post_media_paths, '{}');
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
  if clean_body = '' and cardinality(clean_paths) = 0 then
    raise exception 'empty' using errcode = '22023';
  end if;
  if cardinality(clean_paths) > 10 then
    raise exception 'too_many_media' using errcode = '22023';
  end if;
  -- Photos and videos must be this person's own uploads in this academy's folder.
  foreach path in array clean_paths loop
    if path is null
      or position('..' in path) > 0
      or path not like target_trader_id::text || '/community/' || auth.uid()::text || '/%'
      or path !~* '\.(jpe?g|png|webp|gif|mp4|webm|mov)$' then
      raise exception 'invalid_media' using errcode = '22023';
    end if;
  end loop;

  insert into public.community_posts (trader_id, author_id, topic, body, media_paths, status)
  values (target_trader_id, auth.uid(), coalesce(post_topic, 'general'), clean_body, clean_paths, new_status)
  returning id into new_id;

  return query select new_id, new_status;
end;
$$;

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
  return post.media_paths;
end;
$$;

-- Text can be cleared on a post that has photos or videos.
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
  if clean_body = '' and cardinality(post.media_paths) = 0 then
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

revoke all on function public.create_community_post(uuid, text, text, text[]) from public, anon;
grant execute on function public.create_community_post(uuid, text, text, text[]) to authenticated;

-- Uploads to <academy>/community/<own user id>/... for people with access to
-- that academy. Nobody can write into another person's or academy's folder.
drop policy if exists "community members upload own community media" on storage.objects;
create policy "community members upload own community media"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'academy-media'
    and split_part(name, '/', 2) = 'community'
    and split_part(name, '/', 3) = auth.uid()::text
    and case
      when split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.has_student_module_access(split_part(name, '/', 1)::uuid)
      else false
    end
  );
