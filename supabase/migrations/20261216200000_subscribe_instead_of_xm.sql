-- Students who aren't XM-verified can subscribe to a plan instead, and plans
-- can start with a free trial (Percy: 7 days).

-- Plans are the academy's own now: any plan id, not just KSI's three.
alter table public.student_subscriptions drop constraint if exists student_subscriptions_plan_id_check;
alter table public.student_subscriptions
  add constraint student_subscriptions_plan_id_check check (char_length(plan_id) between 1 and 60);
alter table public.student_applications drop constraint if exists student_applications_payment_proof_plan_check;
alter table public.student_applications
  add constraint student_applications_payment_proof_plan_check
  check (payment_proof_plan_id is null or char_length(payment_proof_plan_id) between 1 and 60);

-- A free trial is a subscription row of its own, so it shows up everywhere a plan does.
alter table public.student_subscriptions drop constraint if exists student_subscriptions_provider_check;
alter table public.student_subscriptions
  add constraint student_subscriptions_provider_check
  check (provider = any (array['manual', 'payfast', 'paystack', 'trial']));

alter table public.student_subscription_plans
  add column if not exists trial_days integer not null default 0;
alter table public.student_subscription_plans drop constraint if exists student_subscription_plans_trial_days_check;
alter table public.student_subscription_plans
  add constraint student_subscription_plans_trial_days_check check (trial_days between 0 and 30);

-- XM academies choose whether students may subscribe instead of verifying.
alter table public.portals
  add column if not exists offer_subscriptions boolean not null default false;

-- True when the student became an approved member by paying or by a trial,
-- not by XM or by the mentor. When their plan runs out they go back to
-- pending, so access always matches what was paid for.
alter table public.student_applications
  add column if not exists subscription_verified boolean not null default false;
