-- Private storage buckets for uploads. Replaces server/uploads/ on disk.
--
-- Limits match the Multer rules in server/routes (10 MB, same file types).
-- Every bucket is private: the app downloads with createSignedUrl(), which
-- only works when the policies below allow the read.
--
-- Object paths:
--   school-id-proofs/<user uuid>/<file>       registration and revalidation
--   profile-photos/<user uuid>/<file>
--   concern-attachments/<concern id>/<file>   evidence and message files

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('school-id-proofs', 'school-id-proofs', false, 10485760,
    array['image/jpeg', 'image/png', 'application/pdf']),
  ('profile-photos', 'profile-photos', false, 10485760,
    array['image/jpeg', 'image/png', 'image/webp', 'image/gif']),
  ('concern-attachments', 'concern-attachments', false, 10485760,
    array[
      'image/jpeg', 'image/png', 'application/pdf', 'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
    ]);

-- First folder of an object path, as a concern id (null if it isn't a number).
create function public.storage_concern_id(object_name text) returns bigint
language sql immutable set search_path = '' as $$
  select case
    when (storage.foldername(object_name))[1] ~ '^[0-9]+$'
      then ((storage.foldername(object_name))[1])::bigint
  end;
$$;

-- ---------------------------------------------------------------------------
-- school-id-proofs: the owner uploads into their own folder. They may do this
-- while still pending approval, since the upload is part of registering.
-- Reviewers can read every proof. Files are never overwritten or deleted by
-- users, so the review trail stays intact.
-- ---------------------------------------------------------------------------
create policy "upload own school id proof" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'school-id-proofs'
    and (storage.foldername(name))[1] = auth.uid()::text);

create policy "read own school id proof" on storage.objects
  for select to authenticated using (
    bucket_id = 'school-id-proofs'
    and (storage.foldername(name))[1] = auth.uid()::text);

create policy "reviewers read school id proofs" on storage.objects
  for select to authenticated using (
    bucket_id = 'school-id-proofs' and public.can_review_accounts());

-- ---------------------------------------------------------------------------
-- profile-photos: the owner manages their own folder; anyone who can use the
-- system can view photos (they appear in staff lists and message threads).
-- ---------------------------------------------------------------------------
create policy "manage own profile photo" on storage.objects
  for all to authenticated
  using (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id = 'profile-photos' and (storage.foldername(name))[1] = auth.uid()::text);

create policy "signed-in users view profile photos" on storage.objects
  for select to authenticated using (
    bucket_id = 'profile-photos' and public.can_use_system());

-- ---------------------------------------------------------------------------
-- concern-attachments: anyone who can see the concern can read its files.
-- The student who owns the concern (while active) and case managers can add
-- files. Nobody deletes evidence from the app.
-- ---------------------------------------------------------------------------
create policy "view concern attachments" on storage.objects
  for select to authenticated using (
    bucket_id = 'concern-attachments'
    and public.can_view_concern(public.storage_concern_id(name)));

create policy "upload concern attachments" on storage.objects
  for insert to authenticated with check (
    bucket_id = 'concern-attachments'
    and (
      (public.is_concern_owner(public.storage_concern_id(name)) and public.is_active())
      or public.can_manage_concern(public.storage_concern_id(name))
    ));
