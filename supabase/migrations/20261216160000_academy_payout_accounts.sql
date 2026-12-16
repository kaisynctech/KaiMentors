-- Mentor payouts through Paystack subaccounts.
--
-- Each academy that sells plans has a Paystack subaccount (its bank account).
-- Every charge is split by Paystack at payment time: the platform fee goes to
-- the KaiMentors account and the rest, less Paystack's own fee, to the mentor.
-- mode 'platform' is for academies whose money is KaiMentors' own (KSI).

create table if not exists public.academy_payout_accounts (
  trader_id             uuid primary key references public.traders(id) on delete cascade,
  mode                  text not null default 'subaccount' check (mode in ('platform', 'subaccount')),
  subaccount_code       text unique,
  business_name         text check (business_name is null or char_length(business_name) between 2 and 120),
  bank_code             text,
  bank_name             text,
  account_last4         text check (account_last4 is null or account_last4 ~ '^[0-9]{4}$'),
  account_name          text,
  platform_fee_percent  numeric(5,2) not null default 7 check (platform_fee_percent >= 0 and platform_fee_percent <= 50),
  updated_by            uuid references auth.users(id) on delete set null,
  created_at            timestamptz not null default now(),
  updated_at            timestamptz not null default now()
);
-- A 'subaccount' row without a code means the fee is set but the mentor has
-- not added a bank account yet: card payments stay off until they do.

alter table public.academy_payout_accounts enable row level security;

-- The academy's own team (and platform admins) can see its payout details.
-- Writes go through the server only.
drop policy if exists "academy reads its payout account" on public.academy_payout_accounts;
create policy "academy reads its payout account"
  on public.academy_payout_accounts for select
  to authenticated
  using (public.is_super_admin() or public.is_trader_member(trader_id));

-- KaiSync Institution is KaiMentors' own academy: no split, no fee.
insert into public.academy_payout_accounts (trader_id, mode, platform_fee_percent)
values ('f5184d50-5d96-42b6-91ca-4ccfa0c91afa', 'platform', 0)
on conflict (trader_id) do nothing;

-- Which subaccount a payment was split with, for the records.
alter table public.subscription_payments
  add column if not exists subaccount_code text;
