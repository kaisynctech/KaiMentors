-- Subscription academies (KSI): a student who pays by EFT uploads proof of
-- payment, the mentor checks it and switches the plan on.
alter table public.student_applications
  add column if not exists payment_proof_path text,
  add column if not exists payment_proof_plan_id text,
  add column if not exists payment_proof_at timestamptz;

alter table public.student_applications
  drop constraint if exists student_applications_payment_proof_plan_check;
alter table public.student_applications
  add constraint student_applications_payment_proof_plan_check
  check (payment_proof_plan_id is null or payment_proof_plan_id in ('library', 'scholar', 'studio'));

-- Bank proofs of payment are often PDFs.
update storage.buckets
set allowed_mime_types = array['image/png', 'image/jpeg', 'image/webp', 'application/pdf']
where id = 'verification-proofs';
