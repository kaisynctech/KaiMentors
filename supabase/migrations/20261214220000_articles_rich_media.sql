-- Articles with pictures, videos and files, a cover image, their own page,
-- categories, students-only articles, scheduling, pinning and notifications.
alter table public.market_articles
  add column if not exists slug text,
  add column if not exists content jsonb not null default '[]'::jsonb,
  add column if not exists cover_path text,
  add column if not exists category text,
  add column if not exists visibility text not null default 'public',
  add column if not exists pinned boolean not null default false,
  add column if not exists notify_students boolean not null default false,
  add column if not exists notified_at timestamptz;

alter table public.market_articles
  drop constraint if exists market_articles_visibility_check,
  add constraint market_articles_visibility_check check (visibility in ('public', 'students')),
  drop constraint if exists market_articles_category_check,
  add constraint market_articles_category_check check (category is null or char_length(category) between 1 and 40),
  drop constraint if exists market_articles_content_array_check,
  add constraint market_articles_content_array_check check (jsonb_typeof(content) = 'array' and jsonb_array_length(content) <= 80),
  drop constraint if exists market_articles_slug_check,
  add constraint market_articles_slug_check check (slug is null or slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 90);

-- Give existing rows a link of their own.
update public.market_articles m
set slug = left(
      coalesce(nullif(trim(both '-' from regexp_replace(lower(m.title), '[^a-z0-9]+', '-', 'g')), ''), 'article'),
      70
    ) || '-' || left(replace(m.id::text, '-', ''), 6)
where m.slug is null;

create unique index if not exists market_articles_trader_slug_key
  on public.market_articles (trader_id, slug);

create index if not exists market_articles_trader_published_idx
  on public.market_articles (trader_id, published, published_at desc);

-- Students only see articles whose publish time has come.
drop policy if exists students_read_published_market_articles on public.market_articles;
create policy students_read_published_market_articles on public.market_articles
  for select using (
    published = true
    and published_at is not null
    and published_at <= now()
    and exists (
      select 1 from public.student_applications sa
      where sa.trader_id = market_articles.trader_id
        and sa.student_user_id = auth.uid()
        and sa.status is distinct from 'rejected'::verification_status
    )
  );

-- Pictures, videos and files used in articles. Private: the app hands out
-- short-lived links only for articles the reader is allowed to see.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'article-media',
  'article-media',
  false,
  2147483648,
  array[
    'image/jpeg', 'image/png', 'image/webp', 'image/gif',
    'video/mp4', 'video/webm', 'video/quicktime',
    'application/pdf'
  ]
)
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "mentors upload article media" on storage.objects;
create policy "mentors upload article media" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'article-media'
    and position('..' in name) = 0
    and case
      when split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.is_trader_member(split_part(name, '/', 1)::uuid)
      else false
    end
  );
