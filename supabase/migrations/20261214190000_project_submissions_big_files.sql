-- Project submissions: whole zipped folders (e.g. code) must fit.
--  * 2 GB per file (the same as academy media), plus RAR and 7z.
--  * Files are sent with resumable uploads, signed in as the student, so the
--    storage rules allow each person to upload only into their own folder
--    for an academy they have access to: <academy id>/<own user id>/...
--    Reading stays server-only (short-lived signed links).

update storage.buckets
set file_size_limit = 2147483648,
    allowed_mime_types = array[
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
      'application/zip', 'application/x-zip-compressed',
      'application/vnd.rar', 'application/x-rar-compressed',
      'application/x-7z-compressed'
    ]
where id = 'project-submissions';

drop policy if exists "project members upload own project files" on storage.objects;
create policy "project members upload own project files"
  on storage.objects for insert to authenticated
  with check (
    bucket_id = 'project-submissions'
    and split_part(name, '/', 2) = auth.uid()::text
    and position('..' in name) = 0
    and case
      when split_part(name, '/', 1) ~ '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
        then public.has_student_module_access(split_part(name, '/', 1)::uuid)
      else false
    end
  );
