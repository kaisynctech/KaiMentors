-- Projects, round 3.
--  * project_briefs: assignments a mentor sets (instructions, optional course,
--    due date, marking checklist). Students submit against a brief.
--  * Marking checklist results are stored on the mentor's review message.
--  * student_project_versions keeps each earlier version when a student
--    resubmits, so mentors can compare.
--  * Mentors can attach files to feedback: they upload into
--    <academy>/feedback/... for an academy they belong to.

create table if not exists public.project_briefs (
  id uuid primary key default gen_random_uuid(),
  trader_id uuid not null references public.traders(id) on delete cascade,
  title text not null check (char_length(btrim(title)) between 1 and 200),
  instructions text not null default '' check (char_length(instructions) <= 10000),
  course_id uuid references public.courses(id) on delete set null,
  due_at timestamptz,
  checklist text[] not null default '{}' check (cardinality(checklist) <= 20),
  status text not null default 'open' check (status in ('open', 'closed')),
  created_by uuid references auth.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists project_briefs_trader_idx on public.project_briefs (trader_id, created_at desc);

alter table public.project_briefs enable row level security;

drop policy if exists mentors_all_project_briefs on public.project_briefs;
create policy mentors_all_project_briefs
  on public.project_briefs
  for all
  using (public.is_super_admin() or public.is_trader_member(trader_id))
  with check (public.is_super_admin() or public.is_trader_member(trader_id));

drop policy if exists students_read_project_briefs on public.project_briefs;
create policy students_read_project_briefs
  on public.project_briefs
  for select
  using (public.has_student_module_access(trader_id));

grant select, insert, update, delete on public.project_briefs to authenticated;

alter table public.student_projects
  add column if not exists brief_id uuid references public.project_briefs(id) on delete set null;

create index if not exists student_projects_brief_idx on public.student_projects (brief_id);

alter table public.student_project_messages
  add column if not exists checklist jsonb;

create table if not exists public.student_project_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.student_projects(id) on delete cascade,
  trader_id uuid not null references public.traders(id) on delete cascade,
  version integer not null,
  title text not null,
  description text,
  category text,
  live_url text,
  github_url text,
  file_paths text[] not null default '{}',
  review_status text,
  submitted_at timestamptz,
  created_at timestamptz not null default now(),
  unique (project_id, version)
);

alter table public.student_project_versions enable row level security;

drop policy if exists mentors_read_student_project_versions on public.student_project_versions;
create policy mentors_read_student_project_versions
  on public.student_project_versions
  for select
  using (public.is_super_admin() or public.is_trader_member(trader_id));

drop policy if exists students_read_own_student_project_versions on public.student_project_versions;
create policy students_read_own_student_project_versions
  on public.student_project_versions
  for select
  using (
    exists (
      select 1 from public.student_projects p
      where p.id = student_project_versions.project_id
        and p.student_user_id = auth.uid()
    )
  );

grant select on public.student_project_versions to authenticated;

drop policy if exists "mentors upload project feedback files" on storage.objects;
create policy "mentors upload project feedback files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'project-submissions'
    and split_part(name, '/', 2) = 'feedback'
    and position('..' in name) = 0
    and case
      when split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.is_trader_member(split_part(name, '/', 1)::uuid)
      else false
    end
  );
