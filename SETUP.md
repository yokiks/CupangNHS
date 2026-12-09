# Setup

How to run the app on your own computer against a Supabase project, and how to run the tests.

The app is a React frontend that talks only to Supabase. There is no backend to start. The `server/` folder is the old Express + MySQL backend and is not needed (see the end of this file).

## 1. Prerequisites

- Node.js 22 (the live build uses 22; the end-to-end config needs at least 20.12) and npm
- Git
- A Supabase account, for a project of your own. The free plan is enough.

The Supabase CLI runs through `npx supabase`, so it needs no separate install. Docker is not needed.

## 2. Install

```bash
git clone <repository-url>
cd CupangNHS
npm install
```

## 3. Get a Supabase project

Use a project of your own. **Never develop against `cupangnhs-dev`**: it backs the live site.

Follow "Setting up the school's dev project" in [supabase/README.md](supabase/README.md), steps 1 to 10, with your own project name. In short:

1. Create the project (region Southeast Asia (Singapore), Free plan).
2. **Authentication → Sign In / Providers → Email:** keep Email on, turn **Confirm email off**.
3. **Authentication → URL Configuration:** set the Site URL to `http://localhost:3000` and allow `http://localhost:3000/**`, so password-reset links come back to the dev server.
4. Apply the migrations and deploy the `sign-in` Edge Function from the repository root:
   ```bash
   npx supabase login
   npx supabase link --project-ref <project ref>
   npx supabase db push --remote --dry-run
   npx supabase db push --remote
   npx supabase functions deploy sign-in --project-ref <project ref> --no-verify-jwt
   ```
5. In the SQL Editor, add an active school year (registrations can't be approved without one):
   ```sql
   insert into public.school_years (label, status) values ('2026-2027', 'active');
   ```
6. Create the first guidance counselor: add a user under **Authentication → Users → Add user** (tick **Auto Confirm User**), then in the SQL Editor:
   ```sql
   update public.profiles
      set role = 'guidance_counselor', account_status = 'active',
          username = 'counselor1', first_name = 'First', last_name = 'Last'
    where email = 'counselor@example.com';
   ```

Email (step 11 of the Supabase README: Gmail SMTP, `concern-alert`, `notify-parent`) is optional for development. Without it, new concerns are audited as `not_configured` and no email goes out. Password-reset emails then come from Supabase's built-in sender, which reaches only members of the project's organization.

For demo data, see "Demo data" under "Slice 7 notes" in the Supabase README.

## 4. Configure the frontend

```bash
cp .env.example .env
```

Fill in from **Project Settings → API** of your project:

- `VITE_SUPABASE_URL`
- `VITE_SUPABASE_ANON_KEY`: the anon or publishable key, never the service-role key

The `VITE_GUIDANCE_*` values are optional. `.env` is git-ignored.

## 5. Run

```bash
npm run dev
```

Open http://localhost:3000. Sign in as `counselor1` with the password you chose. To try the student side, register a student at `/register` (the LRN must be 12 digits beginning with `109323`), then approve the registration from the counselor's dashboard.

If `.env` is missing or incomplete, the app still loads, logs "Supabase is not configured" in the browser console, and every Supabase call fails. Restart `npm run dev` after changing `.env`.

## 6. Run the tests

### Unit tests

```bash
npm run test:unit
```

Vitest runs `src/**/*.test.js` and `worker/**/*.test.js`. The modules in `src/lib/` are tested against an in-memory fake Supabase client (`src/test/fakeSupabase.js`), so no project is needed.

### Database tests

```bash
npm run test:db
```

`supabase/tests/rls-check.mjs` applies every file in `supabase/migrations/` to an in-memory Postgres (PGlite) with small stand-ins for Supabase Auth and Storage, then checks what each kind of user can see and change. No project and no Docker needed. Run it after every migration change.

### End-to-end tests

```bash
npx playwright install chromium   # once
npm run test:e2e
```

These run in a real browser against a separate Supabase project, `cupangnhs-e2e`, set up once as described in [tests/e2e/README.md](tests/e2e/README.md), with its settings in `.env.e2e` (copy `.env.e2e.example`). Playwright builds the app into `dist-e2e/` and serves it on port 3100. The config refuses to run against the project behind the live site, or against the project in your `.env`.

## 7. Build

```bash
npm run build
```

The output is in `dist/`. `npm run preview` serves it locally. The live site is deployed by Cloudflare's Git-connected build when `main` changes; see "Deployment" in [README.md](README.md).

## Changing the database

Add a new file to `supabase/migrations/` (named `<timestamp>_<name>.sql`, later than the last one) instead of editing an applied one. Every new table needs its own `grant` to `authenticated`, or every read of it fails with "permission denied". Run `npm run test:db`, then apply it with `npx supabase db push --remote` to each project that needs it.

## Troubleshooting

- **Port 3000 in use:** set the `PORT` environment variable before `npm run dev` (`vite.config.js` reads it), and add that address to the project's URL Configuration.
- **"permission denied for table …":** a migration is missing a `grant`; see "Changing the database".
- **Login says "Invalid credentials." for a user that exists:** the `sign-in` Edge Function looks users up by username or LRN in `profiles`. Check that the profile has a username, and that `sign-in` is deployed with `--no-verify-jwt`.
- **Too many login attempts:** `sign-in` allows 10 attempts per username or LRN in 15 minutes.

## The old Express backend (`server/`)

Only needed to work on the old backend itself. It uses MySQL or MariaDB through Knex:

```bash
npm --prefix server install
npm --prefix server run test        # integration tests, same as npm run test:integration
npm run release:verify              # migration rehearsal, backend tests and a frontend build
```

The tests use a separate MySQL database, `cupangnhs_test`, configured in `server/.env.test` (start from `server/.env.example` and set `DB_NAME=cupangnhs_test`). They empty it on every run. Never edit an existing Knex migration in `server/migrations/`; add a new one.
