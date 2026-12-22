-- Each academy's look (colours, light or dark, fonts, corners). Written by the
-- server after an owner check; read by the server to style the app.
create table if not exists public.academy_themes (
  trader_id uuid primary key references public.traders(id) on delete cascade,
  theme jsonb not null,
  updated_by uuid references auth.users(id) on delete set null,
  updated_at timestamptz not null default now(),
  constraint academy_themes_theme_object check (jsonb_typeof(theme) = 'object' and octet_length(theme::text) < 4096)
);

alter table public.academy_themes enable row level security;

revoke all on public.academy_themes from anon, authenticated;
grant select on public.academy_themes to authenticated;

drop policy if exists academy_themes_select on public.academy_themes;
create policy academy_themes_select on public.academy_themes
  for select to authenticated
  using (public.is_super_admin() or public.is_trader_member(trader_id));
