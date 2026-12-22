-- The broker price feed each academy's live chart shows (picked by its mentors).
create table if not exists public.academy_chart_settings (
  trader_id uuid primary key references public.traders(id) on delete cascade,
  price_feed text not null default 'OANDA'
    check (price_feed in ('OANDA', 'PEPPERSTONE', 'ICMARKETS', 'FOREXCOM', 'FPMARKETS', 'EIGHTCAP')),
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

alter table public.academy_chart_settings enable row level security;

revoke all on public.academy_chart_settings from anon, authenticated;
grant select on public.academy_chart_settings to authenticated;

drop policy if exists academy_chart_settings_select on public.academy_chart_settings;
create policy academy_chart_settings_select on public.academy_chart_settings
  for select to authenticated
  using (public.is_super_admin() or public.is_trader_member(trader_id));
