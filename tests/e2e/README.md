# End-to-end tests

`concern-flow.spec.js` walks one student and one guidance counselor through
the whole concern flow in a real browser. It registers a new student, the
counselor approves them, and then they submit, review, message and follow up
on a concern.

The tests run against their own Supabase project, **`cupangnhs-e2e`**. Never
point them at `cupangnhs-dev`: that project backs the live site, and every run
leaves a new student account and a concern behind. `playwright.config.js`
refuses to start if `.env.e2e` names the same project as `.env` or the live one.

## Running

```
npm run test:e2e
```

Playwright builds the app with `.env.e2e` (`vite build --mode e2e`, into
`dist-e2e/`), serves it on port 3100 and runs the spec. There is no backend
to start: the app talks to Supabase directly.

## One-time setup of the test project

Done by whoever holds the school-owned Supabase account. Steps 1 to 4 are the
same as "Setting up the school's dev project" in `supabase/README.md`, with
these differences.

1. **Create the project** in the school's organization:
   - Name: `cupangnhs-e2e`
   - Region: Southeast Asia (Singapore)
   - Plan: Free (an organization gets two free projects)
2. **Authentication → Sign In / Providers → Email:** keep Email enabled and
   turn **Confirm email off**. The spec registers `@gmail.com` addresses that
   nobody owns, so this project must never send sign-up emails.
3. **Authentication → URL Configuration:** set the Site URL to
   `http://localhost:3100`.
4. **Apply the migrations and deploy `sign-in`**, from the repository root:
   ```
   npx supabase login
   npx supabase link --project-ref <e2e project ref>
   npx supabase db push --remote --dry-run
   npx supabase db push --remote
   npx supabase functions deploy sign-in --project-ref <e2e project ref> --no-verify-jwt
   ```
   Afterwards, link the CLI back to the dev project if you use it there:
   `npx supabase link --project-ref <dev project ref>`.
5. **Leave email off.** Skip step 11 of `supabase/README.md` (Gmail SMTP,
   Gmail secrets, `concern-alert`, `notify-parent`, `edge_functions_url`).
   Without them, new concerns are audited as `not_configured` and no email
   goes out. Don't run `seed.sql` either: the spec makes its own data.
6. **Add the counselor:** under **Authentication → Users → Add user → Create
   new user**:
   - Email: `e2e-counselor@example.com`
   - Password: one you choose, used only for this project
   - Tick **Auto Confirm User**
7. **SQL Editor:** paste and run `tests/e2e/setup-test-project.sql`. It adds
   the active school year and turns that user into the only guidance
   counselor, with the username `e2e_counselor`. The last query should return
   one row.
8. **Create `.env.e2e`** in the repository root from `.env.e2e.example`:
   - `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`: from the test project's
     **Project Settings → API** (the anon or publishable key, never the
     service-role key)
   - `E2E_COUNSELOR_PASSWORD`: the password from step 6

   `.env.e2e` is git-ignored.

## Trying the app by hand on the test project

```
npm run dev:test
```

Starts the app on http://localhost:3200 with `.env.e2e`, so it talks to
`cupangnhs-e2e`, never the live site. It refuses to start if `.env.e2e` names
the live project. Register a student there (any `@gmail.com` address works,
since Confirm email is off), approve them as `e2e_counselor` in a private
window, then sign in as the student. No email goes out and nothing reaches
the live site. Clear test students with `cleanup-test-data.sql` when they use
the `cupangnhs+e2e…@gmail.com` addresses; others stay until you delete them.

## Running against the live project

Only while the school isn't using the site yet. Create `.env.e2e` with:

- `VITE_SUPABASE_URL` and `VITE_SUPABASE_ANON_KEY`: the same values as `.env`
- `E2E_COUNSELOR_USERNAME` and `E2E_COUNSELOR_PASSWORD`: the live project's
  only guidance counselor. Type the password yourself.
- `E2E_ALLOW_LIVE_PROJECT=yes`

The tests still run on `http://localhost:3100`, but the data goes to the live
project, and that project sends real email:

- each new concern sends the counselor alert email
- the student and parent addresses are `cupangnhs+e2e…@gmail.com`, so any
  email to them lands in the school's own inbox

Afterwards, remove what the runs added (see "Cleaning up" below), then delete
`E2E_ALLOW_LIVE_PROJECT` from `.env.e2e`.

## What a run leaves behind

Each run adds one student (`e2e_student_<timestamp>`) with their roster row,
school ID upload, notifications and audit events, plus one concern with its
messages and follow-up. Later runs don't depend on any of it, so you can clear
it whenever you like. Clearing it doesn't affect the tests either: they only
need the counselor, the active school year and the settings above.

## Cleaning up

Don't delete the test users under **Authentication → Users**. That fails,
because each concern's history still names its student. It would also leave
the roster rows and audit events behind.

1. Run `cleanup-test-data.sql`, in the project's **SQL Editor** or from the
   repository root with the CLI linked to the project:
   ```
   npx supabase db query --remote -f tests/e2e/cleanup-test-data.sql
   ```
   Either everything is deleted or, if a step fails, nothing is. The script
   refuses to run if an account with a test address isn't a student. Its
   result shows what it deleted and lists the test students' school ID files
   (`ss:///school-id-proofs/…`).
2. Remove those files: delete their folders under **Storage →
   school-id-proofs**, or pass the listed paths to the CLI:
   ```
   npx supabase storage rm --experimental --remote ss:///school-id-proofs/<id>/<file> ...
   ```
   SQL can't remove stored files; only the Storage API can.

What the script leaves:

- **The "overall report" audit entries from test 7.** They are recorded
  under the counselor and look the same as real exports. On a project with
  real data, keep them; on the `cupangnhs-e2e` project they do no harm.
- **The emails** sent to `cupangnhs+e2e…@gmail.com` and the counselor alerts.
  Delete those in the school's Gmail inbox.

## Sign-in limit

The sign-in function allows 10 sign-ins per username in 15 minutes. The spec
signs in through the login page once per role and reuses the session, so a
run uses one counselor sign-in and one student sign-in.
