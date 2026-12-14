-- Students submit their own projects; mentors mark them (Approved / Needs changes)
-- and give feedback.
--
--  * A project can now belong to a student (student_user_id). Mentor-made
--    showcase projects keep student_user_id null.
--  * review_status tracks marking: submitted (ready for marking),
--    needs_help, needs_changes, approved.
--  * Two separate switches: published = show to students in the app,
--    show_on_website = show on the academy's public website.
--    A student's project can only be shown if the student allowed it.
--  * Files live in a private bucket under <academy>/<student>/...; the app
--    hands out short-lived signed links only to the student and the mentors.
--  * student_project_messages is the feedback thread (both directions).

alter table public.student_projects
  add column if not exists student_user_id uuid references auth.users(id) on delete set null,
  add column if not exists review_status text,
  add column if not exists showcase_consent boolean not null default false,
  add column if not exists show_on_website boolean not null default false,
  add column if not exists file_paths text[] not null default '{}',
  add column if not exists submitted_at timestamptz,
  add column if not exists updated_at timestamptz not null default now();

-- Before this change "published" meant both the app and the website.
update public.student_projects set show_on_website = published where show_on_website is distinct from published;

alter table public.student_projects drop constraint if exists student_projects_review_status_check;
alter table public.student_projects
  add constraint student_projects_review_status_check check (
    review_status is null
    or review_status in ('submitted', 'needs_help', 'needs_changes', 'approved')
  );

alter table public.student_projects drop constraint if exists student_projects_file_count;
alter table public.student_projects
  add constraint student_projects_file_count check (cardinality(file_paths) <= 10);

-- A student's work is only shown with their permission.
alter table public.student_projects drop constraint if exists student_projects_showcase_consent;
alter table public.student_projects
  add constraint student_projects_showcase_consent check (
    student_user_id is null or showcase_consent or (not published and not show_on_website)
  );

create index if not exists student_projects_student_idx
  on public.student_projects (trader_id, student_user_id, created_at desc);

-- Students can read their own submissions (published ones were already readable).
drop policy if exists students_read_own_student_projects on public.student_projects;
create policy students_read_own_student_projects
  on public.student_projects
  for select
  using (student_user_id = auth.uid());

create table if not exists public.student_project_messages (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.student_projects(id) on delete cascade,
  trader_id uuid not null references public.traders(id) on delete cascade,
  author_id uuid references auth.users(id) on delete set null,
  author_role text not null check (author_role in ('mentor', 'student')),
  body text not null default '' check (char_length(body) <= 5000),
  verdict text check (verdict is null or verdict in ('approved', 'needs_changes')),
  file_paths text[] not null default '{}' check (cardinality(file_paths) <= 10),
  created_at timestamptz not null default now()
);

create index if not exists student_project_messages_project_idx
  on public.student_project_messages (project_id, created_at);

alter table public.student_project_messages enable row level security;

drop policy if exists mentors_read_student_project_messages on public.student_project_messages;
create policy mentors_read_student_project_messages
  on public.student_project_messages
  for select
  using (public.is_super_admin() or public.is_trader_member(trader_id));

drop policy if exists students_read_own_student_project_messages on public.student_project_messages;
create policy students_read_own_student_project_messages
  on public.student_project_messages
  for select
  using (
    exists (
      select 1 from public.student_projects p
      where p.id = student_project_messages.project_id
        and p.trader_id = student_project_messages.trader_id
        and p.student_user_id = auth.uid()
    )
  );

-- Writes go through the app's server routes, which check the academy first.
grant select on public.student_project_messages to authenticated;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values (
  'project-submissions',
  'project-submissions',
  false,
  209715200,
  array[
    'application/pdf',
    'image/png', 'image/jpeg', 'image/webp', 'image/gif',
    'video/mp4', 'video/quicktime', 'video/webm',
    'application/msword',
    'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
    'application/vnd.ms-excel',
    'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    'application/vnd.ms-powerpoint',
    'application/vnd.openxmlformats-officedocument.presentationml.presentation',
    'text/plain', 'text/csv',
    'application/zip', 'application/x-zip-compressed'
  ]
)
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;
