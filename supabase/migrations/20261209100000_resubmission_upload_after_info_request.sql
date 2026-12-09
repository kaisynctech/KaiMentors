-- Students could not upload a picture after their mentor asked for more
-- information: the resubmission storage policies only allowed pending and
-- manual_review applications. Add needs_more_information so the student can
-- answer the request. Same folder rules as before: the student's own folder
-- ({trader_id}/{auth.uid()}/resubmission/...) in an academy they applied to.

DROP POLICY IF EXISTS "students upload resubmission verification proofs"
  ON storage.objects;

CREATE POLICY "students upload resubmission verification proofs"
ON storage.objects FOR INSERT
TO authenticated
WITH CHECK (
  bucket_id = 'verification-proofs'
  AND (storage.foldername(name))[3] = 'resubmission'
  AND (storage.foldername(name))[2]::uuid = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.student_applications sa
    WHERE sa.trader_id = (storage.foldername(name))[1]::uuid
      AND sa.student_user_id = auth.uid()
      AND sa.status IN (
        'pending'::public.verification_status,
        'manual_review'::public.verification_status,
        'needs_more_information'::public.verification_status
      )
  )
);

DROP POLICY IF EXISTS "students update resubmission verification proofs"
  ON storage.objects;

CREATE POLICY "students update resubmission verification proofs"
ON storage.objects FOR UPDATE
TO authenticated
USING (
  bucket_id = 'verification-proofs'
  AND (storage.foldername(name))[3] = 'resubmission'
  AND (storage.foldername(name))[2]::uuid = auth.uid()
)
WITH CHECK (
  bucket_id = 'verification-proofs'
  AND (storage.foldername(name))[3] = 'resubmission'
  AND (storage.foldername(name))[2]::uuid = auth.uid()
  AND EXISTS (
    SELECT 1 FROM public.student_applications sa
    WHERE sa.trader_id = (storage.foldername(name))[1]::uuid
      AND sa.student_user_id = auth.uid()
      AND sa.status IN (
        'pending'::public.verification_status,
        'manual_review'::public.verification_status,
        'needs_more_information'::public.verification_status
      )
  )
);
