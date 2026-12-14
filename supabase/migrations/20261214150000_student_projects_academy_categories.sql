-- Each academy names its own project categories; keep only a sane length check.
alter table public.student_projects drop constraint if exists student_projects_category_check;
alter table public.student_projects add constraint student_projects_category_check
  check (char_length(btrim(category)) between 1 and 60);
