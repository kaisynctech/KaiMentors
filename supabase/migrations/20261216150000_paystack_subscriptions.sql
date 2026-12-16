-- Paystack replaces PayFast for student subscriptions.
--
-- Paystack charges the first payment on its own checkout page and saves the
-- student's card. We then renew by charging that saved card ourselves (a daily
-- job), which also lets a later version split each payment with a mentor's
-- Paystack subaccount.

alter table public.student_subscriptions
  add column if not exists provider text not null default 'manual',
  add column if not exists billing_interval text not null default 'month',
  add column if not exists renewal_attempts integer not null default 0,
  add column if not exists last_renewal_attempt_at timestamptz;

alter table public.student_subscriptions
  drop constraint if exists student_subscriptions_provider_check;
alter table public.student_subscriptions
  add constraint student_subscriptions_provider_check
  check (provider in ('manual', 'payfast', 'paystack'));

alter table public.student_subscriptions
  drop constraint if exists student_subscriptions_billing_interval_check;
alter table public.student_subscriptions
  add constraint student_subscriptions_billing_interval_check
  check (billing_interval in ('month', 'year'));

-- Old PayFast rows keep their label.
update public.student_subscriptions
set provider = 'payfast'
where payfast_token is not null and provider = 'manual';

create index if not exists student_subscriptions_renewal_idx
  on public.student_subscriptions (provider, status, current_period_end);

-- The saved card. Only the server reads it: RLS is on and there are no
-- policies, so students and mentors can't see the authorization code.
create table if not exists public.subscription_payment_methods (
  subscription_id    uuid primary key references public.student_subscriptions(id) on delete cascade,
  authorization_code text not null,
  customer_code      text,
  email              text not null,
  card_label         text,
  reusable           boolean not null default false,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
alter table public.subscription_payment_methods enable row level security;

-- One row per charge attempt: the first payment and every renewal.
create table if not exists public.subscription_payments (
  id                  uuid primary key default gen_random_uuid(),
  subscription_id     uuid not null references public.student_subscriptions(id) on delete cascade,
  trader_id           uuid not null references public.traders(id) on delete cascade,
  portal_id           uuid not null references public.portals(id) on delete cascade,
  student_user_id     uuid not null references auth.users(id) on delete cascade,
  provider            text not null default 'paystack' check (provider in ('paystack')),
  reference           text not null unique check (char_length(reference) between 8 and 100),
  kind                text not null check (kind in ('first', 'renewal')),
  amount_cents        integer not null check (amount_cents > 0),
  currency            text not null default 'ZAR',
  platform_fee_cents  integer not null default 0 check (platform_fee_cents >= 0),
  status              text not null default 'pending' check (status in ('pending', 'success', 'failed')),
  failure_reason      text,
  provider_fee_cents  integer,
  paid_at             timestamptz,
  created_at          timestamptz not null default now()
);
create index if not exists subscription_payments_subscription_idx
  on public.subscription_payments (subscription_id, created_at desc);
create index if not exists subscription_payments_trader_idx
  on public.subscription_payments (trader_id, created_at desc);

alter table public.subscription_payments enable row level security;

drop policy if exists "students read own payments" on public.subscription_payments;
create policy "students read own payments"
  on public.subscription_payments for select
  to authenticated
  using (student_user_id = auth.uid());

drop policy if exists "academy reads its payments" on public.subscription_payments;
create policy "academy reads its payments"
  on public.subscription_payments for select
  to authenticated
  using (public.is_super_admin() or public.is_trader_member(trader_id));
