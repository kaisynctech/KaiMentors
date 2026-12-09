-- A student's typed answer when their mentor asks for more information.
-- Written only by the server (service role) after checking the student owns
-- the application; mentors read it through their existing academy-scoped
-- access to student_applications.
alter table public.student_applications
  add column if not exists student_reply text,
  add column if not exists student_reply_at timestamptz,
  -- The mentor's question the student answered (status_reason is replaced
  -- with STUDENT_REPLIED / PROOF_RESUBMITTED once they answer).
  add column if not exists info_request text;

alter table public.student_applications
  drop constraint if exists student_applications_student_reply_length;
alter table public.student_applications
  add constraint student_applications_student_reply_length
  check (student_reply is null or char_length(student_reply) <= 1000);
