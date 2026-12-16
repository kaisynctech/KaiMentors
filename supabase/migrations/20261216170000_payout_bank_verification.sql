-- Bank account checks for mentor payouts.
--
-- Card payments only pay out to an account that is 'verified': either
-- Paystack confirmed it with the bank (name, ID and account open), or, for
-- banks Paystack can't check, a platform admin approved a bank letter.

alter table public.academy_payout_accounts
  add column if not exists account_type text check (account_type is null or account_type in ('personal', 'business')),
  add column if not exists verification_status text not null default 'unverified'
    check (verification_status in ('unverified', 'verified', 'pending_review', 'rejected')),
  add column if not exists verification_method text check (verification_method is null or verification_method in ('paystack', 'bank_letter', 'platform')),
  add column if not exists verified_at timestamptz,
  add column if not exists bank_letter_path text,
  add column if not exists review_note text check (review_note is null or char_length(review_note) <= 500),
  add column if not exists reviewed_by uuid references auth.users(id) on delete set null,
  add column if not exists reviewed_at timestamptz;

-- KSI pays into the platform account: nothing to verify.
update public.academy_payout_accounts
set verification_status = 'verified', verification_method = 'platform', verified_at = now()
where mode = 'platform';

-- Each Paystack check costs R3: count them to cap tries per academy per day.
create table if not exists public.payout_verification_attempts (
  id          uuid primary key default gen_random_uuid(),
  trader_id   uuid not null references public.traders(id) on delete cascade,
  actor_id    uuid references auth.users(id) on delete set null,
  verified    boolean not null,
  message     text,
  created_at  timestamptz not null default now()
);
create index if not exists payout_verification_attempts_trader_idx
  on public.payout_verification_attempts (trader_id, created_at desc);
alter table public.payout_verification_attempts enable row level security;

-- Bank confirmation letters: private, server-only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payout-documents', 'payout-documents', false, 4194304,
        array['application/pdf', 'image/png', 'image/jpeg', 'image/webp'])
on conflict (id) do update
set public = false,
    file_size_limit = excluded.file_size_limit,
    allowed_mime_types = excluded.allowed_mime_types;
