# CupangNHS on Supabase

This folder is the Supabase version of the backend (branch `feat/supabase-migration`).
The Express + MySQL app in `server/` stays untouched on `fix/session-account-status`
as the working fallback until this version is finished.

| Path | What it is |
|---|---|
| `migrations/20261208000100_baseline_schema.sql` | All tables and enum types (the 37 MySQL migrations squashed into one) |
| `migrations/20261208000200_reference_data.sql` | Categories, policies, permissions and checkpoint lists, generated from `server/migrations/026` and `035` |
| `migrations/20261208000300_auth_and_rls.sql` | Profile creation on sign-up, access helpers, row-level security, Realtime |
| `migrations/20261208000400_storage.sql` | Private upload buckets and their access rules |
| `migrations/20261208000500_account_lifecycle.sql` | Sign-up checks, registration review, revalidation, login lookups |
| `functions/sign-in/` | Edge Function: log in with username or LRN |
| `tests/rls-check.mjs` | Access-rule tests on an in-memory Postgres. Run `npm run test:db`; no Docker needed |

## How access works

- **Sign-up** creates a Supabase Auth user. A trigger copies the sign-up details
  into `profiles` as a `student` with status `pending_approval`.
  Students can't choose their role: it comes only from `app_metadata`, which
  only the service role can set.
- **Who may use the system** follows the Express rule in `server/services/accountAccess.js`.
  A guidance counselor always may. Anyone else may only while their status is
  `active`, `pending_revalidation` or `inactive`. Pending or rejected users can
  still sign in and read their own profile, so the app can show the right screen.
- **What a role may do** comes from `role_permissions`, checked with `has_permission()`.
- **Who sees a concern** is decided by `can_view_concern()`:
  - its student
  - roles with `case.view_all`
  - currently assigned staff
  - anyone with an unexpired, unrevoked `case_access` grant
- **Login** goes through the `sign-in` Edge Function. Students type a username
  or LRN; the function looks up the email with the service role, signs in, and
  answers with the same messages as the Express `loginUser` (pending, rejected,
  graduated, and so on). Only then does the app get a session. It also keeps
  the Express limit of 10 attempts per username/LRN per 15 minutes.
- **Registration** happens in the browser, in this order:
  1. `registration_conflict()` checks that the username, LRN and email are free.
  2. `supabase.auth.signUp()` creates the user; the trigger checks the fields
     and creates the pending profile.
  3. The school ID is shrunk (images, to about 300 KB) and uploaded to
     `school-id-proofs/<uid>/`, then `record_school_id_proof()` stores it.
  4. `upsert_my_student_record()` saves the grade and section to the roster.

  The new account then signs out. If step 3 or 4 fails, sending the same form
  again picks up from step 3.
- **Account review** uses these functions. Each one checks that the caller is a
  guidance counselor or has `staff.manage`:
  - `approve_registration()` and `reject_registration()`
  - `set_student_account_status()`
  - `allow_revalidation_submission()` and `mark_student_graduated()`
  - `approve_revalidation()` and `reject_revalidation()`

  Students use `get_revalidation_summary()` and `submit_revalidation()`.
- **Writes that touch several tables** go through Postgres functions. Those for
  concerns and case work are still to be written (slices 3–4). For now, direct
  inserts are blocked on:
  - `concerns`, `concern_messages` and `concern_attachments`
  - `revalidation_requests` and `notifications`
  - role and status changes on `profiles`
- **Uploaded files** go in three private buckets: `school-id-proofs/<user id>/…`,
  `profile-photos/<user id>/…` and `concern-attachments/<concern id>/…`.
  The app gets short-lived links with `createSignedUrl()`.

## Setting up the school's dev project

Done by whoever holds the school-owned Supabase account:

1. Create an organization under the school's account. Then create the project:
   - Name: `cupangnhs-dev`
   - Region: **Southeast Asia (Singapore)**
   - Plan: Free
2. Under **Organization → Team**, invite the developer's Supabase account.
   Give it the **Developer** role. If applying migrations is refused, raise it
   to Administrator.
3. Under **Authentication → Sign In / Providers → Email**:
   - keep Email enabled
   - turn **Confirm email off**

   Students upload their school ID right after signing up, which needs a session.
   Counselor approval is what actually lets them in.
4. Under **Authentication → URL Configuration**, add `http://localhost:3000` (the Vite dev server) and,
   later, the Cloudflare Pages URL.
5. Apply the files in `migrations/` in filename order. Either the developer applies
   them through Claude's Supabase connection once the project is visible there,
   or paste each into **SQL Editor** and run it.
6. Deploy the `sign-in` Edge Function with the Supabase CLI. Run it from the
   repository root, logged in as a project member:
   ```
   npx supabase login
   npx supabase functions deploy sign-in --project-ref <project ref> --no-verify-jwt
   ```
   `--no-verify-jwt` is needed because people call it before they have a
   session. It needs no secrets of its own: Supabase gives every function
   `SUPABASE_URL`, `SUPABASE_ANON_KEY` and `SUPABASE_SERVICE_ROLE_KEY`.
   Optionally, once the site has its address, limit which sites may call it:
   ```
   npx supabase secrets set ALLOWED_ORIGIN=https://<pages address> --project-ref <project ref>
   ```
7. Under **Authentication → Email Templates → Reset Password**, keep the
   default link. The app's `/reset-password` page reads it. Under
   **URL Configuration**, the site URL must be the app's address, and
   `/reset-password` on each allowed address must be accepted. A wildcard such
   as `http://localhost:3000/**` covers it.
8. In the frontend `.env` (see `.env.example` in the repository root), set
   `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY` from **Project Settings → API**.
9. Add an active school year. Registrations can't be approved without one:
   ```sql
   insert into public.school_years (label, status) values ('2026-2027', 'active');
   ```
10. Create the first guidance counselor:
   - Add the user under **Authentication → Users → Add user**.
   - Then run this in the SQL Editor:
     ```sql
     update public.profiles
        set role = 'guidance_counselor', account_status = 'active',
            username = 'counselor1', first_name = 'First', last_name = 'Last'
      where email = 'counselor@example.com';
     ```

## Still to build (in order)

1. ~~Schema, access rules, buckets~~ (done)
2. ~~Sign-up and login, account review, revalidation, profile photos~~ (done; see
   "Slice 2 notes" below)
3. `submit_concern()`, so students can create and view concerns, with
   attachments in Storage.
4. Counselor workflow functions: assign, assess, follow up, messages.
5. Realtime notifications in the React app, replacing SSE.
6. Gmail SMTP for Auth emails, and an Edge Function for parent and counselor alerts.
7. Everything else: governance, procedures, school years, reports, demo data.

Then come the free-plan safeguards: a keep-alive ping, a nightly `pg_dump`
through GitHub Actions, and shrinking images before upload.

## Slice 2 notes

What moved to Supabase:
- the login, registration, forgot-password and reset-password pages
- the revalidation page
- profile photos on the dashboard
- the counselor's registration, revalidation and student-account panels
- the "allow revalidation" and "mark graduated" buttons on a student's page

Every other page still calls the Express API. Those calls no longer carry a
login token, so they fail until their slice is done.

Changes from the Express version:
- Rejecting a registration now needs a reason. Rejecting a revalidation still
  doesn't.
- Forgot-password no longer shows the development reset link. Supabase sends
  the email; its built-in sender has a low hourly limit until Gmail SMTP is set
  up (slice 6).
- Uploaded images are shrunk in the browser before upload, so the stored file
  is a JPEG of about 300 KB rather than the original.
- The registration form checks whether the username, LRN and email are free
  before signing up. Express answered the same question during registration,
  so this reveals nothing new.
- Express had no staff-account creation, so there is no `create-staff`
  function yet. Staff accounts are still made by hand (step 10 above, with the
  role set to the staff role).
- Account review actions are now audited; Express logged none of them. Each
  successful call writes one `audit_events` row with the reviewer as
  `actor_id` (`20261208000600_account_review_audit.sql`):
  `registration_approved`, `registration_rejected`, `student_status_changed`,
  `revalidation_submission_allowed` and `student_graduated` (entity
  `student_account`, the student's id), and `revalidation_approved` and
  `revalidation_rejected` (entity `revalidation_request`, the request id).
  `safe_metadata` holds only ids, statuses, the school year and `hasReason`;
  never the reason text or personal details. Refused calls write nothing.

Not checked without a real project:
- the `sign-in` Edge Function (it was not run or type-checked; no Deno here)
- sign-up, sessions and password-reset emails in Supabase Auth
- Storage uploads, signed links, and the bucket size and type limits

`npm run test:db` checks the database functions and access rules only.
