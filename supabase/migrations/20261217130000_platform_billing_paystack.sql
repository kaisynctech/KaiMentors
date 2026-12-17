-- KaiMentors' own R450/month fee for each academy, paid by card through
-- Paystack (straight to KaiMentors, no split). KSI and KaiTrades are free.

alter table public.subscriptions
  add column if not exists billing_exempt boolean not null default false,
  add column if not exists renewal_attempts integer not null default 0,
  add column if not exists last_renewal_attempt_at timestamptz;

-- New academies: R450/month, no free trial. They have 7 days of grace from
-- the day they are created (or from 1 January 2027, whichever is later).
alter table public.subscriptions
  alter column monthly_amount_cents set default 45000,
  alter column status set default 'active',
  alter column current_period_ends_at set default greatest(now(), timestamptz '2026-12-31 22:00:00+00');

update public.subscriptions
set billing_exempt = true
where trader_id in (
  'f5184d50-5d96-42b6-91ca-4ccfa0c91afa', -- KaiSync Institution (KSI)
  'cf6c1fc0-fe69-41cd-bb38-ad06fa098dfc'  -- KaiTrades
);

-- Everyone else: R450/month, first payment due 1 January 2027 (SA time).
update public.subscriptions
set monthly_amount_cents = 45000,
    status = 'active',
    current_period_ends_at = timestamptz '2026-12-31 22:00:00+00',
    updated_at = now()
where billing_exempt = false
  and status in ('active', 'trialing')
  and current_period_ends_at is null;

create table if not exists public.platform_billing_payments (
  id uuid primary key default gen_random_uuid(),
  trader_id uuid not null references public.traders(id) on delete cascade,
  reference text not null unique,
  kind text not null check (kind in ('first', 'renewal')),
  amount_cents integer not null check (amount_cents > 0),
  currency text not null default 'ZAR',
  status text not null default 'pending' check (status in ('pending', 'success', 'failed')),
  paid_at timestamptz,
  provider_fee_cents integer,
  failure_reason text,
  period_start timestamptz,
  period_end timestamptz,
  created_at timestamptz not null default now()
);
create index if not exists platform_billing_payments_trader_idx
  on public.platform_billing_payments (trader_id, created_at desc);

create table if not exists public.platform_billing_cards (
  trader_id uuid primary key references public.traders(id) on delete cascade,
  authorization_code text not null,
  email text not null,
  card_label text,
  reusable boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.platform_billing_emails (
  id uuid primary key default gen_random_uuid(),
  trader_id uuid not null references public.traders(id) on delete cascade,
  kind text not null,
  dedupe_key text not null default '',
  sent_at timestamptz not null default now(),
  unique (trader_id, kind, dedupe_key)
);

alter table public.platform_billing_payments enable row level security;
alter table public.platform_billing_cards enable row level security;
alter table public.platform_billing_emails enable row level security;
-- No policies: only the server (service role) reads or writes these tables.

-- Free academies are always active; unpaid academies keep 7 days of grace
-- after their period ends before the mentor dashboard locks.
create or replace function public.is_academy_active(target_trader_id uuid)
returns boolean
language plpgsql
stable security definer
set search_path to ''
as $function$
declare
  trader_environment text;
  sub_status public.subscription_status;
  sub_trial_ends_at timestamptz;
  sub_period_ends_at timestamptz;
  sub_exempt boolean;
begin
  select t.environment into trader_environment
  from public.traders t where t.id = target_trader_id;

  if trader_environment = 'acceptance_test' then
    return true;
  end if;

  select s.status, s.trial_ends_at, s.current_period_ends_at, s.billing_exempt
  into sub_status, sub_trial_ends_at, sub_period_ends_at, sub_exempt
  from public.subscriptions s
  where s.trader_id = target_trader_id;

  if not found then
    return false;
  end if;

  if sub_exempt then
    return true;
  end if;

  if sub_status in ('cancelled', 'past_due') then
    return false;
  end if;

  if sub_status = 'active' then
    if sub_period_ends_at is not null and sub_period_ends_at + interval '7 days' <= now() then
      return false;
    end if;
    return true;
  end if;

  if sub_status = 'trialing' then
    if sub_trial_ends_at is not null and sub_trial_ends_at <= now() then
      return false;
    end if;
    return true;
  end if;

  return false;
end;
$function$;
