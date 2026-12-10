-- Removes what end-to-end runs left behind: every test student
-- (cupangnhs+e2e...@gmail.com), their concerns and everything attached to
-- them, their roster rows, notifications, audit events and sign-in attempts.
-- See "Cleaning up" in tests/e2e/README.md.
--
-- Run it in the project's SQL Editor, or from the repository root with the
-- CLI linked to the project:
--   npx supabase db query --remote -f tests/e2e/cleanup-test-data.sql
--
-- All or nothing: if any step fails, nothing is deleted. It refuses to run if
-- an account with a test address is anything but a student.
--
-- It can't delete files: Supabase only removes stored files through its
-- Storage API. The last result lists the test students' files (school IDs,
-- profile photos, concern attachments);
-- remove them as the README describes. Running it again is safe: with no
-- test students left, it deletes nothing.

drop table if exists e2e_cleanup;
create temporary table e2e_cleanup (what text, n bigint, detail text) on commit preserve rows;

do $$
declare
  v_users uuid[];
  v_concerns bigint[];
  v_lrns text[];
  v_usernames text[];
  n bigint;
begin
  select coalesce(array_agg(id), '{}') into v_users
    from auth.users where email like 'cupangnhs+e2e%@gmail.com';

  if exists (select 1 from public.profiles where id = any(v_users) and role <> 'student') then
    raise exception 'A test address belongs to a non-student account. Nothing was deleted.';
  end if;

  select coalesce(array_agg(id), '{}') into v_concerns from public.concerns where user_id = any(v_users);
  select coalesce(array_agg(lrn), '{}') into v_lrns from public.profiles where id = any(v_users) and lrn is not null;
  select coalesce(array_agg(lower(username)), '{}') into v_usernames from public.profiles where id = any(v_users);

  -- Listed before the accounts go: the files are kept under each student's id.
  insert into e2e_cleanup
  select 'file to remove', null, 'ss:///' || bucket_id || '/' || name
    from storage.objects
   where (bucket_id in ('school-id-proofs', 'profile-photos')
          and (storage.foldername(name))[1] = any(select id::text from unnest(v_users) id))
      or (bucket_id = 'concern-attachments'
          and (storage.foldername(name))[1] = any(select id::text from unnest(v_concerns) id));

  delete from public.audit_events
   where actor_id = any(v_users)
      or concern_id = any(v_concerns)
      or entity_id = any(select id::text from unnest(v_users) id);
  get diagnostics n = row_count;
  insert into e2e_cleanup values ('audit events deleted', n, null);

  delete from public.login_attempts
   where identifier like 'e2e_student_%' or lower(identifier) = any(v_usernames) or identifier = any(v_lrns);
  get diagnostics n = row_count;
  insert into e2e_cleanup values ('sign-in attempts deleted', n, null);

  delete from public.student_records where lrn = any(v_lrns);
  get diagnostics n = row_count;
  insert into e2e_cleanup values ('roster rows deleted', n, null);

  -- The concerns before the accounts: their status history names the
  -- student, and a cascade from the profile can't remove it in time.
  delete from public.concerns where id = any(v_concerns);
  get diagnostics n = row_count;
  insert into e2e_cleanup values ('concerns deleted (with messages, follow-ups, history)', n, null);

  -- Profiles, notifications and the rest cascade from the accounts.
  delete from auth.users where id = any(v_users);
  get diagnostics n = row_count;
  insert into e2e_cleanup values ('test students deleted', n, null);
end $$;

select what, n, detail from e2e_cleanup order by detail nulls first, what;
