-- Bank checks: two free per academy, then R10 each, paid by card first.
-- A paid row is one extra check. Paystack charges KaiMentors R3 per check,
-- so a mentor who keeps getting their details wrong can't cost us money.

create table if not exists public.payout_check_credits (
  id            uuid primary key default gen_random_uuid(),
  trader_id     uuid not null references public.traders(id) on delete cascade,
  reference     text not null unique check (char_length(reference) between 8 and 100),
  amount_cents  integer not null check (amount_cents > 0),
  status        text not null default 'pending' check (status in ('pending', 'paid', 'failed')),
  created_by    uuid references auth.users(id) on delete set null,
  paid_at       timestamptz,
  created_at    timestamptz not null default now()
);
create index if not exists payout_check_credits_trader_idx
  on public.payout_check_credits (trader_id, status);

alter table public.payout_check_credits enable row level security;

drop policy if exists "academy reads its check credits" on public.payout_check_credits;
create policy "academy reads its check credits"
  on public.payout_check_credits for select
  to authenticated
  using (public.is_super_admin() or public.is_trader_member(trader_id));
