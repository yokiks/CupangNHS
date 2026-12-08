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
| `migrations/20261208000600_account_review_audit.sql` | Audit rows for the account review functions |
| `migrations/20261208000700_student_concerns.sql` | Students submit, list and open their concerns; attachments, withdrawal requests, follow-up answers |
| `migrations/20261208000800_counselor_workflow.sql` | The guidance counselor's case work: queue, assessment, assignments, follow-ups, messages, closure, archive |
| `migrations/20261208000900_notifications.sql` | Notification list and mark-read functions; publishes `concerns` to Realtime |
| `migrations/20261208001000_table_grants.sql` | Table privileges for signed-in users (new projects grant none by default) |
| `migrations/20261208001100_email_alerts.sql` | Counselor alert trigger (`pg_net`), Vault secret, parent-email functions |
| `migrations/20261208001200_school_years.sql` | Create, activate and archive school years; the school-year report |
| `migrations/20261208001300_governance.sql` | Specialized-staff access grants, scoped workspace, procedure checkpoints, case audit |
| `migrations/20261208001400_reports_and_student_profile.sql` | Operational and trend reports; the counselor's student profile |
| `seed.sql` | Demo roster and demo concerns (dev or demo projects only) |
| `config.jsonc` | Supabase CLI settings; marks `sign-in` as needing no JWT |
| `functions/sign-in/` | Edge Function: log in with username or LRN |
| `functions/concern-alert/`, `functions/notify-parent/` | Edge Functions: counselor alert and parent emails (slice 6) |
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
- **Writes that touch several tables** go through Postgres functions: the
  student side of concerns (slice 3) and the counselor's case work (slice 4),
  both below. Direct inserts are blocked on:
  - `concerns`, `concern_messages` and `concern_attachments`
  - `revalidation_requests`, `concern_withdrawal_requests` and `notifications`
  - role and status changes on `profiles`
- **Uploaded files** go in three private buckets: `school-id-proofs/<user id>/…`,
  `profile-photos/<user id>/…` and `concern-attachments/<concern id>/…`.
  The app gets short-lived links with `createSignedUrl()`.
- **Table privileges are granted explicitly.** New Supabase projects don't
  give `anon` or `authenticated` select, insert, update or delete on new
  tables. `20261208001000_table_grants.sql` grants `authenticated` what the
  app needs, and row-level security limits the rows. `anon` gets no table
  access. **Every new table needs its own `grant` in its migration**,
  or every read of it fails with "permission denied". `npm run test:db`
  starts from the same defaults, so it catches a missing grant.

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
5. Apply the files in `migrations/` with the Supabase CLI, from the repository
   root, logged in as a project member:
   ```
   npx supabase login
   npx supabase link --project-ref <project ref>
   npx supabase db push --remote --dry-run
   npx supabase db push --remote
   ```
   The dry run lists the files that would be applied. Without `--remote` the
   CLI targets a local stack, which needs Docker. Pasting each file into
   **SQL Editor** in filename order also works.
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
9. Add an active school year. Registrations can't be approved without one.
   Later years are made in the app (School Years); this first one is SQL:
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
11. Email (slice 6). All of this is done by whoever holds the school's Gmail
    account, `cupangnhs@gmail.com`. Nobody else needs to see the password.
    1. In that Google account, turn on **2-Step Verification**. Then open
       **Security → App passwords**, create one named "Supabase", and keep the
       16 letters for the next two steps.
    2. Under **Authentication → Emails → SMTP Settings**, turn on custom SMTP:
       - Sender email: `cupangnhs@gmail.com`
       - Sender name: `Cupang National High School`
       - Host `smtp.gmail.com`, port `465`
       - Username `cupangnhs@gmail.com`, password: the App Password

       Supabase Auth then sends password-reset emails through Gmail instead
       of its own test mailer, which only reaches project members.
    3. Give the Edge Functions the same login and the app's address:
       ```
       npx supabase secrets set GMAIL_USER=cupangnhs@gmail.com --project-ref <project ref>
       npx supabase secrets set GMAIL_APP_PASSWORD="<the 16 letters>" --project-ref <project ref>
       npx supabase secrets set APP_URL=http://localhost:3000 --project-ref <project ref>
       ```
       Set `APP_URL` to the Cloudflare Pages address once there is one: it is
       the link in counselor alerts. Optional: `GMAIL_FROM_NAME`,
       `GUIDANCE_ALERT_EMAIL` (comma-separated addresses that receive counselor
       alerts instead of the counselors' own), and
       `EMAIL_COUNSELOR_ON_NEW_CONCERN=false` (email urgent concerns only).
    4. Deploy the two functions:
       ```
       npx supabase functions deploy concern-alert --project-ref <project ref> --no-verify-jwt
       npx supabase functions deploy notify-parent --project-ref <project ref>
       ```
    5. Tell the database where the functions are, in the SQL Editor. This
       address is not secret:
       ```sql
       select vault.create_secret('https://<project ref>.supabase.co/functions/v1', 'edge_functions_url');
       ```
       The migration already made the other Vault secret,
       `concern_alert_secret`. Until `edge_functions_url` exists, every new
       concern is audited as `counselor_alert_email` with reason
       `not_configured` and no email goes out.

## Still to build (in order)

1. ~~Schema, access rules, buckets~~ (done)
2. ~~Sign-up and login, account review, revalidation, profile photos~~ (done; see
   "Slice 2 notes" below)
3. ~~`submit_concern()`, so students can create and view concerns, with
   attachments in Storage~~ (done; see "Slice 3 notes" below)
4. ~~Counselor workflow functions: assign, assess, follow up, messages~~ (done;
   see "Slice 4 notes" below)
5. ~~Realtime notifications in the React app, replacing SSE~~ (done; see
   "Slice 5 notes" below)
6. ~~Gmail SMTP for Auth emails, and Edge Functions for parent and counselor
   alerts~~ (done; see "Slice 6 notes" below)
7. ~~Everything else: governance, procedures, school years, reports, demo
   data~~ (done; see "Slice 7 notes" below)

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

## Slice 3 notes

No new setup steps: apply `20261208000700_student_concerns.sql` with the
others. There is no Edge Function in this slice (see "Counselor emails" below).

### How a student submits a concern

1. The form checks the files first (at most 10; JPG, JPEG, PNG, PDF, DOC or
   DOCX with a matching type; non-images up to 10 MB).
2. `submit_concern()` runs in one transaction and creates:
   - the concern and its intake details (incident date, place, safety answers)
   - the first status-history row (`pending`)
   - the involved students
   - an assignment, if there is exactly one active counselor (stage `triage`)
   - an urgent alert, if any safety answer is "yes"
   - a notification for every active counselor
3. Each file is shrunk if it is an image (`src/lib/storage.js`), then uploaded to
   `concern-attachments/<concern id>/<time>-<random>.<ext>`.
4. `record_concern_attachments()` checks that each object is in that folder and
   really exists, and applies the Express type and size rules. Storage's own
   record of the size and type wins over what the browser reports.

Only the student who owns the concern, while active, can do steps 3 and 4,
and only while the concern is open.

### What the student pages call

| Express route | Supabase |
|---|---|
| `POST /api/concerns` | `submit_concern()` + upload + `record_concern_attachments()` |
| `GET /api/concerns` (student) | `list_my_concerns()` |
| `GET /api/concerns/:id/report`, `/follow-ups`, `/disposition` (student) | `get_my_concern_detail()` |
| `GET /api/concerns/:id/attachments/:fileId` | `open_concern_attachment()`, then a 5-minute signed link |
| `POST /api/concerns/:id/withdrawal-request` | `request_concern_withdrawal()` |
| `POST /api/concerns/:id/follow-ups/:fid/response` | `respond_to_follow_up()` |
| `GET /api/students/search` | `search_students()` |
| `GET /api/concern-metadata/categories` and `/procedures` | direct reads of the category and policy tables |

Audit rows, as Express wrote them:
- `case_view` / `case_report` each time a student opens a concern
- `attachment_download` / `concern_attachment`, with `scanStatus`
- `withdrawal_requested` / `withdrawal`
- `follow_up_student_response` / `follow_up`

Submitting a concern writes no audit row; Express didn't either.

The message thread inside the student's concern moved in slice 4.

### Counselor emails

Express also emails the Guidance Office when a concern comes in (always for
urgent ones; routine ones unless `EMAIL_COUNSELOR_ON_NEW_CONCERN=false`) and
audits each attempt as `counselor_alert_email`. That needs SMTP, so it moves
to the slice 6 Edge Function. Until then counselors get only the in-app
notification row.

### Changes from the Express version

- Only students can call `submit_concern()`. Express also let a guidance
  counselor post to `/api/concerns`.
- The `FEATURE_STUDENT_CONCERN_INTAKE` switch (a 503 during a controlled
  rollout) isn't ported. Submission is always on.
- Attachments are uploaded after the concern is saved, not in the same
  request. If an upload fails, the concern still exists and the student is
  told which files didn't go through. Express saved all or nothing.
- A student could only attach files while submitting. Now the owner can add
  files while the concern is open, up to 10 in all.
- Images are shrunk to about 300 KB JPEGs before upload, so an image over
  10 MB is no longer refused.
- A title, description or category made only of spaces is refused, and all
  text is trimmed. Express accepted spaces and stored the title untrimmed.
- The incident time is sent with the browser's time zone. Express read the
  form's local time in the server's time zone.
- Involved students are picked by their user id (a UUID).
- Students no longer read or insert `concern_withdrawal_requests` directly.
  The direct insert skipped the closed and already-pending checks and the
  counselor notifications. The direct read showed the counselor's internal
  `decision_note` and `continuing_school_action`, which Express never sent to
  students. They now see their requests through `get_my_concern_detail()`.
- Counselor notifications about a new concern don't go out as a live push yet
  (Realtime is slice 5). The rows are written now.
- Category support text is read straight from the tables. The app selects
  only student-safe columns, but `policies_and_procedures.internal_description`
  is still readable by any signed-in user through the API. Tightening that
  belongs with slice 7 (governance).

### Not checked without a real project

- Uploads to `concern-attachments` and the signed download links
- That `storage.objects.metadata` holds `size` and `mimetype` as expected (the
  tests use a stand-in table)
- The supabase-js calls from the pages themselves; `npm run test:db` covers
  the database functions and access rules only

## Slice 4 notes

No new setup steps: apply `20261208000800_counselor_workflow.sql` with the
others.

Every Express counselor route was limited to the guidance counselor. Each
function checks `has_permission('case.manage')` first, which only that role
has. Routes that changed a case also ran `requireMutableConcern`; those
functions run `_require_mutable_concern()` next and refuse archived, closed
and withdrawn cases with the Express messages. Body checks come after that,
in the Express order and with the Express messages. Every function returns
the JSON body the Express route sent, wrapper keys included, so the pages
changed only where they call the API. The calls live in `src/lib/caseWork.js`.

### What the counselor pages call

| Express route | Supabase |
|---|---|
| `GET /api/concerns` (counselor) | `list_case_queue()` |
| `PATCH /api/concerns/:id` (status) | `update_concern_status()` |
| `GET` and `PUT /api/concerns/:id/report` (counselor) | `get_case_report()`, `save_case_report()` |
| `GET /api/concerns/urgent-alerts`, `PATCH …/:alertId/acknowledge` | `list_urgent_alerts()`, `acknowledge_urgent_alert()` |
| `GET /api/concerns/report` | `generate_concern_report()` |
| `GET /api/concerns/flagged-students` | `get_flagged_students()` |
| `GET /api/school-years` | direct read of `school_years` |
| `GET /api/concerns/assignees` | `list_assignable_users()` |
| `GET /api/concern-metadata/special-classifications` | `list_special_classifications()` |
| `GET` and `PUT /:id/assessment` | `get_assessment()`, `save_assessment()` |
| `GET` and `PUT /:id/classifications` | `get_classifications()`, `save_classifications()` |
| `GET` and `POST /:id/assignments`, `PATCH …/:aid/end` | `get_assignments()`, `create_assignment()`, `end_assignment()` |
| `GET` and `PUT /:id/procedures` | `get_procedures()`, `save_procedure_decision()` |
| `/:id/interventions` (get, post, patch) | `get_interventions()`, `create_intervention()`, `update_intervention()` |
| `/:id/referrals` (get, post, patch) | `get_referrals()`, `create_referral()`, `update_referral()` |
| `/:id/coordination` (get, post, patch) | `get_coordination()`, `create_coordination()`, `update_coordination()` |
| `/:id/follow-ups` (get, post, patch, complete) | `get_case_follow_ups()`, `create_follow_up()`, `update_follow_up()`, `complete_follow_up()` |
| `GET /api/follow-ups/my` | `get_my_follow_up_queue()` |
| `GET` and `POST /:id/messages` (students too) | `get_concern_messages()`, upload + `post_concern_message()` |
| `GET /:id/disposition` (counselor) | `get_case_disposition()` |
| `POST /:id/closure-review`, `/close`, `/reopen` | `review_closure()`, `close_concern()`, `reopen_concern()` |
| `PATCH /:id/withdrawal-request/:rid` | `decide_withdrawal()` |
| `POST /:id/archive`, `/unarchive` | `archive_concern()`, `unarchive_concern()` |

Still on Express:
- the parent email, `POST /:id/notify-parent` (slice 6 Edge Function)
- the governance pages, checkpoints and the `case_print` client event (slice 7)
- `NotificationFab` and the live pushes (moved in slice 5)

### Audit rows

Written as Express's `auditJson(event, entity)` wrote them, with the affected
row's id as `entity_id`. Metadata holds ids, statuses and counts only, never
reasons or notes.

| Event | Entity | Written by |
|---|---|---|
| `case_view` | `case_report` | `get_case_report()` |
| `case_view` | `assessment` | `get_assessment()` |
| `case_report_changed` | `case_report` | `save_case_report()` |
| `case_export` | `overall_report` | `generate_concern_report()` |
| `assessment_changed` | `assessment` | `save_assessment()` |
| `classification_changed` | `classification` | `save_classifications()` |
| `assignment_created`, `assignment_ended` | `assignment` | `create_assignment()`, `end_assignment()` |
| `procedure_changed` | `procedure` | `save_procedure_decision()` |
| `intervention_created`, `intervention_changed` | `intervention` | the intervention functions |
| `referral_created`, `referral_changed` | `referral` | the referral functions |
| `coordination_created`, `coordination_changed` | `coordination` | the coordination functions |
| `follow_up_created`, `follow_up_changed`, `follow_up_completed` | `follow_up` | the follow-up functions |
| `message_posted` | `message` | `post_concern_message()` |
| `closure_reviewed` | `closure_review` | `review_closure()` |
| `case_closed` | `closure` | `close_concern()` |
| `case_reopened` | `reopening` | `reopen_concern()` |
| `withdrawal_decided` | `withdrawal` | `decide_withdrawal()` |
| `record_archived`, `record_unarchived` | `archive` | `archive_concern()`, `unarchive_concern()` |

Status changes and urgent-alert acknowledgements write no audit row; Express
didn't either. Opening a message attachment writes `attachment_download`
through slice 3's `open_concern_attachment()`.

### Changes from the Express version

- A refused change to a case in closure review leaves it in closure review.
  Express moved it back to `assessed` before checking the request and kept
  that even when the request then failed. A change that succeeds still moves
  it back.
- Follow-up reminders (due today, overdue, High-Risk escalation) run when a
  counselor opens the follow-up queue. Express also swept every follow-up
  every 5 minutes, so reminders reached counselors who never opened the queue.
  Until a scheduled job replaces the sweep (for example `pg_cron`; not built),
  they don't.
- Message files are uploaded first, then the message and its files are saved
  together. A refused message saves no rows, but files already uploaded stay
  in Storage. Express held the files in the same request.
- Message attachments open through `open_concern_attachment()` and a
  5-minute signed link, as concern attachments do.
- The page checks message files (type and size) before uploading them.
- A refused close no longer sends back the checklist. Running the closure
  review again shows it.
- Marking a procedure completed no longer asks the governance API first.
  `save_procedure_decision()` refuses with "Complete all required procedure
  checkpoints before marking this procedure completed." when any are open.
- Times from date pickers (response deadline, follow-up dates) are sent with
  the browser's time zone. Express read them in the server's time zone.
- Follow-up owners, assignees and responsible counselors are user ids
  (UUIDs). The reschedule dialog used to turn the owner id into a number.
- New messages, status updates and follow-up notices don't go out as live
  pushes yet (Realtime is slice 5). The notification rows are written now.
- `list_case_queue()` filters categories the way Express did: a legacy
  concern with no category id matches by its old category name.

### Not checked without a real project

- Every page calls these functions through supabase-js; `npm run test:db`
  covers only the database functions and access rules
- Counselor uploads of message files to `concern-attachments` and the signed
  links for them
- That PostgREST passes the named parameters in `src/lib/caseWork.js` as
  intended, including `null` for blank optional values
- The overall report and printed case report opened from real data

## Slice 5 notes

Setup: apply `20261208000900_notifications.sql` with the others. Realtime is
on by default in a new project. The migrations add the tables to the
`supabase_realtime` publication, so nothing needs switching on in the
dashboard.

### What moved

| Express | Supabase |
|---|---|
| `GET /api/notifications` and `GET /api/notifications/unread/count` | `get_my_notifications()`, one call returning `{ notifications, unreadCount }` |
| `PATCH /api/notifications/:id/read` | `mark_notification_read()` |
| `PATCH /api/notifications/read-all` | `mark_all_notifications_read()` |
| SSE `notification:new` | Realtime insert on `notifications` for the signed-in user |
| SSE `concern:message` | Realtime insert on `concern_messages` |
| SSE `concern:new`, `concern:statusUpdate`, `concern:archived` | Realtime insert or update on `concerns` |

The list is the 50 newest, newest first, in the Express shape (`id`,
`concernId`, `urgentAlertId`, `urgent`, `message`, `type`, `read`,
`createdAt`). As in Express, marking an id that isn't yours changes nothing
and still reports success.

The calls live in `src/lib/notifications.js`. `NotificationFab`,
`ConcernList` and `MessageThread` use them. The SSE client
(`src/utils/secureFiles.js`) is gone; nothing else used it.

Realtime sends a change only to users whose select policies allow the row.
Students never receive internal notes, other students' concerns or other
people's notifications. The app doesn't subscribe to deletes, because
Realtime doesn't check row-level security for them.

### Changes from the Express version

- When something arrives, the notification panel reloads from the database.
  Express added the pushed text straight into the list. The 30-second
  background refresh is kept as a fallback.
- The concern list reloads on any change it hears about, batched over 0.4
  seconds. Express patched a changed status into the list in place, and
  removed deleted or archived concerns without a reload.
- Counselors now get live updates on their own actions too. Express sent
  status changes to every counselor tab, the one that made them included,
  so this matches for status. It is new for messages and notifications.
- Urgent-alert acknowledgements don't arrive live. They change only
  `urgent_alerts`, which isn't published. Another counselor sees the change
  on their next reload. Express pushed `urgent-alert:acknowledged`. With one
  counselor this changes nothing; publish `urgent_alerts` if more are added.
- `concern:deleted` has no equivalent; no Supabase function deletes concerns.
- Users who may not use the system (pending, rejected, graduated) get an
  empty list from `get_my_notifications()`, as the "read own notifications"
  policy already gave.

### Not checked without a real project

- Live delivery itself. There is no Realtime server here, so subscriptions,
  their filters (`user_id=eq.…`, `concern_id=eq.…`), and the RLS check on
  delivered rows were never run. `npm run test:db` checks the functions, the
  table rules and that the publication lists `concern_messages`, `concerns`
  and `notifications`.
- That supabase-js passes the refreshed login token to Realtime after the
  token renews. It does so by default.
- Free-plan Realtime limits (about 200 concurrent connections; each open
  browser tab is one connection, with up to three channels).

## Slice 6 notes

Setup: apply `20261208001100_email_alerts.sql`, then follow step 11 under
"Setting up the school's dev project". The migration turns on `pg_net` and
puts a random `concern_alert_secret` in Vault.

### What moved

| Express | Supabase |
|---|---|
| `alertCounselorsOfNewConcern` (counselorAlertService), run after `createConcern` | Trigger `concerns_counselor_alert` queues a `pg_net` call to the `concern-alert` Edge Function, which reads `counselor_alert_context()`, sends, and writes `record_counselor_alert()` |
| `sendCounselorConcernAlertEmail`, `sendParentConcernNotificationEmail` (mailService) | `supabase/functions/_shared/mail.ts`, same subjects and bodies |
| `POST /api/concerns/:id/notify-parent` | `notify-parent` Edge Function: `start_parent_notice()` as the counselor, then `finish_parent_notice()` per email |
| `sendPasswordResetEmail` | Supabase Auth's own reset email, sent through Gmail SMTP (setup step 11) |

The trigger is deferred, so it runs at commit, once `submit_concern()` has
written the intake details and any urgent alert. `pg_net` sends the call only
if the submission commits. The function checks the `x-alert-secret` header
against Vault through `counselor_alert_context()`. Nobody has to copy that
secret anywhere.

`notify-parent` keeps the Express answer: 200 when at least one email went
out, otherwise 503, both with `{ message, sentCount, attempts }`.
`notifyParent()` in `src/lib/caseWork.js` calls it, and
`CaseActionWorkspace` no longer uses axios.

`counselor_alert_context`, `record_counselor_alert` and
`finish_parent_notice` are for the service role only. `start_parent_notice`
is for signed-in users, and it refuses anyone without `case.manage`.

### Changes from the Express version

- Gmail sign-in uses an App Password over SMTP, not the OAuth refresh token.
  The `GMAIL_CLIENT_ID`, `GMAIL_CLIENT_SECRET`, `GMAIL_REFRESH_TOKEN` and
  `GMAIL_OAUTH_REDIRECT_URI` settings aren't used.
- Only concerns submitted through the app are alerted (the trigger needs a
  signed-in caller). Rows inserted by SQL, such as seed or demo data, send
  nothing.
- A missing `edge_functions_url` is audited as `not_configured` by the
  database itself. Express wrote the same reason when Gmail wasn't set up,
  and the function still does.
- The `parent_disclosure` audit row is written when the counselor's request
  is accepted, before sending, with `{ recipients: n }`. Express wrote it only
  on a 200 answer, with `{ statusCode }`, so a request where every email
  failed (503) left no `parent_disclosure` row. The per-student coordination
  records were written in both.
- Refusals use the slice 4 rules: `case.manage` instead of the counselor
  role, and the closed or archived messages from `_require_mutable_concern()`
  come back as 400, not 409.
- If `notify-parent` stops partway (a timeout, say), the remaining records
  stay `pending`. The counselor can set them by hand in the coordination list.
  Express had the same gap inside one request.
- A counselor could call `start_parent_notice()` directly and get pending
  records without any email. They can already create such records with
  `create_coordination()`, so nothing new is exposed.

### Not checked without a real project

- Neither function's own email path has run end to end yet. Gmail sending
  from the Edge Runtime itself works (see "Dev project status").
- The `pg_net` call, the Vault reads and the deferred trigger on the hosted
  database. `npm run test:db` checks them against stand-ins for `net` and
  `vault`: one queued call per app submission, none for refused submissions or
  rows added by SQL, and the `not_configured` audit.
- Gmail's sending limit (about 500 messages a day for a personal account).
- Supabase Auth's reset email over the school's SMTP.

## Slice 7 notes

Setup: apply `20261208001200_school_years.sql`, `20261208001300_governance.sql`
and `20261208001400_reports_and_student_profile.sql` with the others. No new
secrets or functions to deploy. Once a counselor can log in, new school years
are made under **School Years** in the app; step 9's SQL is only for the very
first one.

After this slice no page calls the Express API. Only the axios setup in
`src/context/AuthContext.jsx` is left, for the cutover.

### What moved

| Express route | Supabase |
|---|---|
| `GET /api/school-years`, `/active` | direct read of `school_years` (`listSchoolYears()` in `src/lib/schoolYears.js`) |
| `POST /api/school-years`, `PATCH …/:id/activate`, `…/:id/archive` | `create_school_year()`, `activate_school_year()`, `archive_school_year()` |
| `GET /api/school-years/:id/report` | `get_school_year_report()` |
| `GET /api/governance/staff` | `list_specialized_staff()` |
| `GET /api/governance/my-cases` | `get_my_assigned_cases()` |
| `GET`, `POST /api/governance/cases/:id/access`, `PATCH …/:grantId/revoke` | `get_case_grants()`, `grant_case_access()`, `revoke_case_access()` |
| `GET /api/governance/cases/:id/workspace` | `get_case_workspace()` |
| `GET`, `PATCH …/procedures/:key/checkpoints[/:templateId]` | `get_procedure_checkpoints()`, `update_procedure_checkpoint()` |
| `GET /api/governance/cases/:id/audit` | `get_case_audit()` |
| `POST /api/governance/cases/:id/client-event` | `record_case_client_event()` |
| `GET /api/governance/reports/operational`, `/trends` | `get_operational_report()`, `get_trend_report()` |
| `GET /api/students/:id/profile` | `get_student_profile()` |
| `GET /api/concerns/:id/procedures` (governance panel) | slice 4's `get_procedures()` |

The governance and report calls live in `src/lib/governance.js`.

Who may call what, as in Express:
- School years and the student profile: `case.manage` (the guidance counselor).
- Staff list and grants: `case.grant_access`. Reports: `report.operational`
  and `report.trends`.
- Workspace, checkpoints and the case audit: `_case_scope()`, a port of
  `getConcernAccess`. The guidance counselor gets scope `*`. A student gets
  only their own case. Anyone else needs a live `case_access` grant, which
  stops working once the case is archived, except for a records auditor.
- Checkpoints also go through `_procedure_allowed()`. CPC members and school
  heads may use the protection checklists; mental-health personnel and school
  heads may use the mental-health ones.
- `_allowed_scopes()` is `ROLE_SCOPES`. A grant may give only the scopes
  listed for the grantee's role.

### Audit rows

| Event | Entity | Written by |
|---|---|---|
| `school_year_created`, `school_year_activated`, `school_year_archived` | `school_year` | the school-year functions (new) |
| `case_access_granted`, `case_access_revoked` | `case_access` | `grant_case_access()`, `revoke_case_access()` |
| `case_view` | `scoped_workspace` | `get_case_workspace()` |
| `procedure_checkpoint_changed` | `procedure_checkpoint` | `update_procedure_checkpoint()` |
| `case_print` (or `case_export`) | `case_report` | `record_case_client_event()` |
| `operational_report_viewed`, `deidentified_trend_report_viewed` | `report` | the two reports |

`school_year_activated` records the label and how many students were sent to
revalidation or graduated. The other rows keep Express's metadata.

### Changes from the Express version

- Creating, activating and archiving a school year are audited. Express logged
  none of them.
- Two counselors activating years at once can no longer both pass the
  "past year" check: activation locks `school_years` first.
- The school-year report counts untagged concerns from 1 June to 1 June in
  Philippine time. Express used the server's clock.
- If creating a year works but activating it fails, the page reloads the list,
  so the new (archived) year shows up.
- `DELETE /api/school-years/:id` isn't ported; no page called it.
- `FEATURE_SPECIALIZED_WORKFLOW` isn't ported. The specialized-staff features
  are always on, as Express had them by default. Slice 3 dropped
  `FEATURE_STUDENT_CONCERN_INTAKE` the same way.
- `grant_case_access()` takes the scopes as a JSON array, keeps each distinct
  scope once in the order given, and takes the grantee as a user id (UUID).
- `get_my_assigned_cases()` and `get_case_audit()` refuse callers who may not
  use the system (pending, rejected, graduated).
- Report counts and averages are numbers. MySQL sent the averages as text.
- The student profile sends `profilePhotoPath`, and the page makes a 1-hour
  signed link from it. Express built a URL to its own upload route.
- Concerns on the student profile carry `lifecycleStage` and `recordState`.
  Express left them out, so the stage badge and stage filter there worked
  from the old status only.

Unchanged, but worth knowing:
- `update_procedure_checkpoint()` doesn't check whether the case is closed or
  archived. Express didn't either.
- `policies_and_procedures.internal_description` is still readable by any
  signed-in user through the API (see the slice 3 notes). This slice did not
  tighten it.

### Demo data

`supabase/seed.sql` is the demo data, in place of
`server/seeds/001_student_records.js` and the demo accounts. It is for a dev
or demo project only; never run it on the school's live project. It is safe
to run more than once.

1. Paste `seed.sql` into the SQL Editor. It adds five roster rows with LRNs
   `109323900001` to `109323900005`.
2. Make the demo accounts the way real ones are made:
   - The counselor: step 10, with the username `demo_counselor`.
   - The student: sign up in the app as `demo_student` with one of those
     LRNs, then approve the registration as the counselor.

   Whoever creates them picks the passwords. Don't write them in the
   repository.
3. Run `seed.sql` again. It now adds two concerns for `demo_student`: one new,
   one under review.

Seeded concerns send no emails: the alert trigger needs a signed-in caller.
On a local stack, `supabase db reset` loads the file after the migrations.

`tests/demo/` and its demo accounts belong to the Express demo and are
unchanged.

### Not checked without a real project

- The new functions are on `cupangnhs-dev` but none has been called there
  yet, and none of the pages has been opened against it. `npm run test:db` covers the functions and
  their privileges only.
- That supabase-js sends `grant_case_access()`'s scopes as JSON, as the tests
  do.
- The signed profile-photo link on the student profile.
- `seed.sql` on the hosted project (it was run only in the test database).

## Dev project status

`cupangnhs-dev` (ref `savyjhjiffyimqyutemr`, Singapore, Free plan) was set up
on 2026-12-08:
- All migrations through `20261208001000_table_grants.sql` applied.
- `20261208001100_email_alerts.sql` applied the same day. The project now
  has `pg_net` 0.20.4, the deferred trigger `concerns_counselor_alert`, and
  `concern_alert_secret` in Vault. The new functions' privileges match the
  tests.
- Email setup (step 11), also on 2026-12-08: the secrets `GMAIL_USER`,
  `GMAIL_APP_PASSWORD` and `APP_URL` are set, `concern-alert` and
  `notify-parent` are deployed, and `edge_functions_url` is in Vault.
  Smoke tests: `concern-alert` answers 401 without the secret or with a wrong
  one, and 400 without `concernId`. That shows it starts, loads nodemailer
  and reaches the database. `notify-parent` answers 401 without a login, and
  its CORS preflight passes. Auth's custom SMTP settings were not checked
  from here.
- Gmail sending confirmed the same day. A temporary function, since deleted,
  used the same secrets and settings as `_shared/mail.ts` (nodemailer, port
  465, App Password). It sent one test email, and Gmail answered
  `250 2.0.0 OK`.
- `sign-in` deployed. A made-up account gets "Invalid credentials."
- School year `2026-2027` is active.
- The first guidance counselor is `counselor1` (Guidance Counselor).
- Slice 7's migrations (`20261208001200` to `20261208001400`) applied on
  2026-12-08. All 26 new functions exist there as security definer, with the
  privileges the tests expect: none for `anon`, and the `_` helpers closed to
  `authenticated` too. `seed.sql` has not been run there.

Checked on the real project:
- Counselor login through `sign-in` and loading the profile.
- The slice 2 to 6 live tests, reported passing by the user on 2026-12-08:
  student sign-up and approval, a concern with a file attached, messages both
  ways, live notifications, the counselor alert email, and "Email
  parent/guardian".

Found while setting up: the project granted no table access to signed-in
users, so every table read failed and nobody could log in. The tests had
assumed the older defaults. Both are fixed (see "Table privileges" above).

## Live site

The frontend went live on 2026-12-08 at
https://cupangnhs.cupangnhs.workers.dev, on `cupangnhs-dev`. It runs on
Cloudflare **Workers**, not Pages: a build connected to GitHub deploys `main`.
Every page address serves the app, so deep links such as `/dashboard` and
`/reset-password` work without a `_redirects` file.

Settings it needs:
- Cloudflare, under Settings, **Build**, Variables and secrets:
  `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` (the publishable key) and
  `NODE_VERSION=22`, plus the optional `VITE_GUIDANCE_*` contact details.
  Vite reads them while it builds. The separate "Variables and Secrets" box
  at the top of Settings is for the running Worker, and a build ignores it.
  Rebuild after any change.
- Supabase Auth, URL Configuration: Site URL is the address above, and
  `https://cupangnhs.cupangnhs.workers.dev/**` is in Redirect URLs (the
  localhost ones stay for development).
- Function secret `APP_URL` is the address above. `ALLOWED_ORIGIN` is still
  unset, so local development can call the functions too.

To check a deploy, fetch the `/assets/index-*.js` file named in the page and
look for `savyjhjiffyimqyutemr.supabase.co`. If it is missing, the build ran
without the variables and the console says "Supabase is not configured".

Checked on the live site on 2026-12-08: `counselor1` signs in through
`sign-in` and the counselor dashboard loads, and none of its 16 Supabase
requests failed. Not checked there yet: a student concern with an
attachment, live notifications, the password-reset link and the
counselor alert link.

To roll back, see `SUPABASE_MERGE_ROLLBACK_PLAN.md` in the repository root.
