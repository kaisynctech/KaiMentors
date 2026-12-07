-- XM activity imports (phase 1).
--
-- XM's partner API only answers "is this account under my code". Balances
-- and trading activity exist only in two CSV reports in the XM partner
-- dashboard: the trader list and the lot rebate report. A mentor uploads
-- them (later an automated job does), and the portal matches each row to a
-- student by XM account number or XM client ID.
--
-- Tables:
--   xm_report_imports    one row per uploaded file
--   xm_report_rows       the account rows of each file, as XM reported them
--   student_xm_accounts  extra XM accounts a student links to their profile
--
-- Everything is scoped by trader_id. Mentors of the academy read their own
-- rows; students read only their own linked accounts. All writes go through
-- server routes with the service role after a membership check, so there are
-- no insert/update policies for authenticated users.
--
-- Nothing here changes access. Rules and warnings come in phase 2.

create table if not exists public.xm_report_imports (
  id uuid primary key default gen_random_uuid(),
  trader_id uuid not null references public.traders(id) on delete cascade,
  report_type text not null check (report_type in ('trader_list', 'lot_rebate')),
  file_name text not null check (char_length(file_name) between 1 and 200),
  source text not null default 'manual' check (source in ('manual', 'automation')),
  row_count integer not null default 0 check (row_count >= 0),
  matched_student_count integer not null default 0 check (matched_student_count >= 0),
  uploaded_by uuid references public.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (id, trader_id)
);

create index if not exists xm_report_imports_trader_type_created_idx
  on public.xm_report_imports (trader_id, report_type, created_at desc);

create table if not exists public.xm_report_rows (
  id uuid primary key default gen_random_uuid(),
  import_id uuid not null,
  trader_id uuid not null,
  report_type text not null check (report_type in ('trader_list', 'lot_rebate')),
  client_id text not null check (char_length(client_id) between 1 and 32),
  account_id text not null check (char_length(account_id) between 1 and 32),
  partner_code text,
  campaign text,
  account_type text,
  currency text check (currency is null or char_length(currency) = 3),
  country text,
  xm_verified boolean,
  signup_at timestamptz,
  activated_at timestamptz,
  balance numeric(18, 2),
  lots numeric(18, 5),
  commission numeric(18, 5),
  created_at timestamptz not null default now(),
  foreign key (import_id, trader_id)
    references public.xm_report_imports(id, trader_id) on delete cascade
);

create index if not exists xm_report_rows_import_idx
  on public.xm_report_rows (import_id);
create index if not exists xm_report_rows_trader_account_idx
  on public.xm_report_rows (trader_id, account_id);
create index if not exists xm_report_rows_trader_client_idx
  on public.xm_report_rows (trader_id, client_id);

create table if not exists public.student_xm_accounts (
  id uuid primary key default gen_random_uuid(),
  trader_id uuid not null references public.traders(id) on delete cascade,
  student_user_id uuid not null references public.profiles(id) on delete cascade,
  account_id text not null check (account_id ~ '^[0-9]{5,12}$'),
  created_at timestamptz not null default now()
);

-- One XM account belongs to one student per academy.
create unique index if not exists student_xm_accounts_trader_account_key
  on public.student_xm_accounts (trader_id, account_id);
create index if not exists student_xm_accounts_student_idx
  on public.student_xm_accounts (trader_id, student_user_id);

alter table public.xm_report_imports enable row level security;
alter table public.xm_report_rows enable row level security;
alter table public.student_xm_accounts enable row level security;

drop policy if exists mentors_read_xm_report_imports on public.xm_report_imports;
create policy mentors_read_xm_report_imports
  on public.xm_report_imports
  for select
  using (public.is_super_admin() or public.is_trader_member(trader_id));

drop policy if exists mentors_read_xm_report_rows on public.xm_report_rows;
create policy mentors_read_xm_report_rows
  on public.xm_report_rows
  for select
  using (public.is_super_admin() or public.is_trader_member(trader_id));

drop policy if exists read_student_xm_accounts on public.student_xm_accounts;
create policy read_student_xm_accounts
  on public.student_xm_accounts
  for select
  using (
    student_user_id = auth.uid()
    or public.is_super_admin()
    or public.is_trader_member(trader_id)
  );

grant select on public.xm_report_imports to authenticated;
grant select on public.xm_report_rows to authenticated;
grant select on public.student_xm_accounts to authenticated;

comment on table public.xm_report_imports is
  'XM partner dashboard reports uploaded by a mentor. Read by the academy''s mentors only.';
comment on table public.xm_report_rows is
  'Account rows from an XM report: balances, lots and commission as XM reported them.';
comment on table public.student_xm_accounts is
  'Extra XM trading accounts a student links. Counted only when a report places them under the same XM client ID as the student''s verified account.';
