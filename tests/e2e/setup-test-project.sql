-- One-time setup for the end-to-end test project (cupangnhs-e2e).
-- Run it in that project's SQL Editor after the migrations, and after adding
-- the counselor user under Authentication -> Users (see tests/e2e/README.md).
-- Never run it on cupangnhs-dev: that project backs the live site.
--
-- Safe to run more than once.

-- Registrations can't be approved without an active school year.
insert into public.school_years (label, status)
select '2026-2027', 'active'
 where not exists (select 1 from public.school_years where status = 'active');

-- The only guidance counselor in the project. The spec expects the
-- single-counselor setup, so don't add a second one.
update public.profiles
   set role = 'guidance_counselor', account_status = 'active',
       username = 'e2e_counselor', first_name = 'Test', last_name = 'Counselor'
 where email = 'e2e-counselor@example.com';

-- Check: this should return one row.
select id, username, role, account_status
  from public.profiles
 where role = 'guidance_counselor';
