-- TradingView alerts posted straight into an academy.
-- Each academy gets its own secret. The secret alone decides which academy an
-- alert belongs to, so one academy's alerts can never land in another's.
-- Only a hash of the secret is stored.

create table if not exists public.tradingview_webhooks (
  trader_id uuid primary key references public.traders(id) on delete cascade,
  secret_hash text not null unique,
  secret_hint text not null,
  post_to_students boolean not null default false,
  created_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  last_alert_at timestamptz
);

alter table public.tradingview_webhooks enable row level security;

drop policy if exists "mentors read tradingview webhook" on public.tradingview_webhooks;
create policy "mentors read tradingview webhook"
on public.tradingview_webhooks for select
using (public.is_super_admin() or public.is_trader_member(trader_id));

create table if not exists public.tradingview_alerts (
  id uuid primary key default gen_random_uuid(),
  trader_id uuid not null references public.traders(id) on delete cascade,
  received_at timestamptz not null default now(),
  symbol text not null,
  timeframe text,
  direction text not null check (direction in ('buy', 'sell', 'close')),
  price numeric,
  stop numeric,
  target numeric,
  indicator text,
  note text,
  alert_time text,
  is_test boolean not null default false,
  status text not null check (status in ('posted', 'logged', 'duplicate', 'rate_limited', 'failed')),
  message_id uuid,
  conversation_id uuid,
  dedupe_key text,
  unique (trader_id, dedupe_key)
);

create index if not exists tradingview_alerts_trader_received_idx
  on public.tradingview_alerts (trader_id, received_at desc);

alter table public.tradingview_alerts enable row level security;

drop policy if exists "mentors read tradingview alerts" on public.tradingview_alerts;
create policy "mentors read tradingview alerts"
on public.tradingview_alerts for select
using (public.is_super_admin() or public.is_trader_member(trader_id));

-- Posts one alert into the academy's All Students chat, as the academy owner.
-- Only the server (service role) may call it.
create or replace function public.post_tradingview_alert(
  target_trader_id uuid,
  target_body text
)
returns table (message_id uuid, conversation_id uuid)
language plpgsql
security definer
set search_path to ''
as $$
declare
  resolved_owner_id uuid;
  resolved_group_id uuid;
  resolved_conversation_id uuid;
  created_message_id uuid;
begin
  select owner_user_id into resolved_owner_id
  from public.traders where id = target_trader_id;
  if resolved_owner_id is null then
    raise exception 'workspace not found';
  end if;

  resolved_group_id := public.ensure_all_students_group(target_trader_id);

  select c.id into resolved_conversation_id
  from public.conversations c
  where c.group_id = resolved_group_id and c.type = 'group'
  limit 1;
  if resolved_conversation_id is null then
    raise exception 'all students conversation not found';
  end if;

  insert into public.messages (trader_id, conversation_id, sender_user_id, client_message_id, body)
  values (target_trader_id, resolved_conversation_id, resolved_owner_id, gen_random_uuid(), left(trim(target_body), 2000))
  returning id into created_message_id;

  return query select created_message_id, resolved_conversation_id;
end;
$$;

revoke all on function public.post_tradingview_alert(uuid, text) from public, anon, authenticated;
grant execute on function public.post_tradingview_alert(uuid, text) to service_role;
