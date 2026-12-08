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
- **Writes that touch several tables** go through Postgres functions that are
  still to be written (slices 2–4). For now, direct inserts are blocked on:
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
4. Under **Authentication → URL Configuration**, add `http://localhost:5173` and,
   later, the Cloudflare Pages URL.
5. Apply the four files in `migrations/` in order. Either the developer applies
   them through Claude's Supabase connection once the project is visible there,
   or paste each into **SQL Editor** and run it.
6. Create the first guidance counselor:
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
2. Sign-up and login. Login by username or LRN goes through an Edge Function
   that looks up the email server-side. Also: approval and revalidation
   functions, and the school ID upload.
3. `submit_concern()`, so students can create and view concerns, with
   attachments in Storage.
4. Counselor workflow functions: assign, assess, follow up, messages.
5. Realtime notifications in the React app, replacing SSE.
6. Gmail SMTP for Auth emails, and an Edge Function for parent and counselor alerts.
7. Everything else: governance, procedures, school years, reports, demo data.

Then come the free-plan safeguards: a keep-alive ping, a nightly `pg_dump`
through GitHub Actions, and shrinking images before upload.
