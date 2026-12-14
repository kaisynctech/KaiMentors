-- Articles: academies that are not trading desks write normal articles
-- (title, short summary, body) instead of the "yesterday / today" morning note.
alter table public.market_articles
  add column if not exists kind text not null default 'note',
  add column if not exists summary text,
  add column if not exists body text;

alter table public.market_articles
  alter column yesterday drop not null,
  alter column today drop not null;

alter table public.market_articles
  drop constraint if exists market_articles_kind_check,
  add constraint market_articles_kind_check check (kind in ('note', 'article')),
  drop constraint if exists market_articles_summary_check,
  add constraint market_articles_summary_check check (summary is null or char_length(summary) <= 400),
  drop constraint if exists market_articles_body_check,
  add constraint market_articles_body_check check (body is null or char_length(body) <= 40000),
  drop constraint if exists market_articles_content_check,
  add constraint market_articles_content_check check (
    (kind = 'note' and yesterday is not null and today is not null)
    or (kind = 'article' and body is not null and char_length(body) >= 1)
  );
