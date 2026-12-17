-- One row per subscription email sent, so the daily job, the webhook and the
-- payment callback never send the same email twice.
create table if not exists public.subscription_emails (
  id uuid primary key default gen_random_uuid(),
  subscription_id uuid not null references public.student_subscriptions(id) on delete cascade,
  kind text not null check (kind in (
    'receipt', 'manual_activation', 'trial_started', 'trial_ending',
    'renewal_reminder', 'payment_failed', 'cancelled',
    'mentor_new_subscriber', 'mentor_trial_started', 'mentor_cancelled', 'mentor_payment_failed'
  )),
  dedupe_key text not null default '',
  sent_at timestamptz not null default now(),
  unique (subscription_id, kind, dedupe_key)
);

alter table public.subscription_emails enable row level security;
-- No policies: only the server (service role) reads or writes this table.
