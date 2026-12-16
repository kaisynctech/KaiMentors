-- Mentors manage their own plans in the Subscriptions tab, so the plan
-- cards students see come from this table instead of code. Each plan gets
-- its list of highlights and a "Most popular" flag.

alter table public.student_subscription_plans
  add column if not exists highlights text[] not null default '{}',
  add column if not exists is_popular boolean not null default false;

alter table public.student_subscription_plans
  drop constraint if exists student_subscription_plans_name_len,
  add constraint student_subscription_plans_name_len check (char_length(name) between 1 and 60);

-- KSI's three plans, as the code showed them until now.
update public.student_subscription_plans p
set description = v.description,
    highlights  = v.highlights,
    is_popular  = v.popular
from (values
  ('library',
   'All recorded courses, two AI seminars a week, AI tools, and community. Extra one on one sessions are R49 per 45 minutes.',
   array['Full access to all recorded courses','2 AI seminars a week','AI Tools directory','Community and resources','One on one session at R49 / 45 min — submit your problem when you book'],
   false),
  ('scholar',
   'Everything in Library plus one marked assignment each month.',
   array['Everything in Library','1 marked assignment per month'],
   true),
  ('studio',
   'Everything in Scholar plus the Sunday business seminar, one free 45-minute one on one session each month, and eligibility for the public showcase.',
   array['Everything in Scholar','Sunday business seminar','1 free 45-min one on one session per month','Extra one on one session at R49 / 45 min','Eligible for the public showcase — up to 2 featured projects a month'],
   false)
) as v(slug, description, highlights, popular)
where p.trader_id = 'f5184d50-5d96-42b6-91ca-4ccfa0c91afa' and p.slug = v.slug;
