# Agent Guidance for CupangNHS

## Purpose
A student concern management system for Cupang National High School.
- Frontend: React 18 + React Router 7 + Tailwind CSS + Vite
- Backend: Supabase only (Postgres with row-level security and Postgres functions, Auth, Storage, Realtime, Edge Functions). There is no app server; the frontend calls Supabase through `@supabase/supabase-js`
- Hosting: Cloudflare Workers (`wrangler.jsonc`, `worker/`), Git-connected build from `main`, live at https://cupangnhs.cupangnhs.workers.dev
- Testing: Vitest unit tests, PGlite database tests, Playwright end-to-end tests
- `server/` is the old Express + MySQL backend. The frontend does not call it; see "Old Express backend" below

Setup for humans is in `SETUP.md`; the Supabase side in detail is in `supabase/README.md`.

## Key entry points
- `src/main.jsx` - entry point and all routes (`createBrowserRouter`)
- `src/App.jsx` - root layout; keeps the notification bell mounted across pages
- `src/pages/` - one file per route
- `src/components/` - shared UI; `concerns/` holds the student and counselor case screens, `registrations/` the account review screens
- `src/context/AuthContext.jsx` - session state only (login, logout, auth listener); account loading and registration live in `lib/accounts`
- `src/context/CaseContext.jsx`, `LiveUpdatesContext.jsx`, `BellContext.jsx`, `ToastContext.jsx` - React wrappers around the modules below
- `src/lib/supabase.js` - the Supabase client, `rpc()` and `errorMessage()`
- `src/lib/accounts/` - account & enrollment module (`createAccounts({ db, storage })`; `accounts` is the real instance)
- `src/lib/caseWorkspace/` - case workspace module (`createCaseWorkspace({ db })`, `nextStep`, `caseActions`), used through `CaseProvider`/`useCase()`
- `src/lib/liveUpdates/` - live-updates module (`createLiveUpdates`), used through `useLiveTopic()`/`useAnnounce()`; owns the Realtime channels
- `src/lib/caseWork.js`, `concerns.js`, `governance.js`, `notifications.js`, `schoolYears.js`, `storage.js` - other Supabase calls, grouped by area
- `supabase/migrations/` - schema, access rules and Postgres functions; the source of truth for the database
- `supabase/functions/` - Edge Functions: `sign-in`, `concern-alert`, `notify-parent` (shared mail code in `_shared/`)
- `supabase/README.md` - how access works, setup steps, and what each migration did compared with Express
- `docs/architecture/` - the architecture review and the decision records for the three modules above
- `worker/index.js` - Worker that runs only for `/assets/*` and answers missing build files with 404

## Recommended commands
Use from repository root.
- `npm install` - install dependencies
- `npm run dev` - Vite dev server on http://localhost:3000 (needs `.env`)
- `npm run build` - production build into `dist/`
- `npm run test:unit` - Vitest (`src/**/*.test.js`, `worker/**/*.test.js`); uses the fake client in `src/test/fakeSupabase.js`
- `npm run test:db` - applies `supabase/migrations/` to in-memory Postgres (PGlite) and checks access rules; no Docker or project needed
- `npm run test:e2e` - Playwright against the `cupangnhs-e2e` project (needs `.env.e2e`)
- `npx supabase db push --remote` / `npx supabase functions deploy <name> --project-ref <ref>` - apply migrations / deploy Edge Functions to a linked project. These change a real project: only run them when asked

## Environment
- The frontend reads `.env` in the repository root (copy `.env.example`): `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY`, optional `VITE_GUIDANCE_*`
- Only `VITE_*` values reach the browser. Never put a service-role key in any frontend env file
- Edge Function secrets (`GMAIL_USER`, `GMAIL_APP_PASSWORD`, `APP_URL`, ...) are set with `npx supabase secrets set`, not in `.env`
- On Cloudflare, `VITE_*` values are build variables (Settings → Build), not runtime variables
- `cupangnhs-dev` (ref `savyjhjiffyimqyutemr`) backs the live site. Don't run tests or experiments against it

## Frontend conventions
- Screens call Supabase only through `src/lib/`, never `supabase.from(...)`/`.rpc(...)` directly in a component
- `lib` functions throw errors whose `message` is ready to show the user
- New modules follow the `create*({ db, ... })` pattern with a fake for unit tests (see the decision records in `docs/architecture/`)
- Live updates go through the live-updates module; don't open Realtime channels or add window events in screens
- Tailwind utility classes plus some custom CSS in `style.css` and `src/index.css`
- Protected pages are wrapped in `ProtectedRoute`; public-only pages in `PublicOnlyRoute`

## Database conventions
- Schema changes go in a new file in `supabase/migrations/` named `<timestamp>_<name>.sql`, later than the last one; never edit a migration that has been applied
- Every new table needs row-level security and an explicit `grant` to `authenticated`, or reads fail with "permission denied"
- Writes that touch several tables, or need a permission check, go through a `security definer` Postgres function that checks `has_permission()`; helpers starting with `_` are closed to `authenticated`
- Add or update checks in `supabase/tests/rls-check.mjs` and run `npm run test:db`

## Testing notes
- E2E tests run against their own Supabase project (`cupangnhs-e2e`, settings in the git-ignored `.env.e2e`), never the one behind the live site; setup is in `tests/e2e/README.md`. `playwright.config.js` refuses to run against the live project
- E2E runs leave a student and a concern behind; `tests/e2e/cleanup-test-data.sql` removes them

## Old Express backend (`server/`)
Kept for reference and its own tests; the app does not use it.
- `npm --prefix server run test` (same as `npm run test:integration`) - integration tests
- `npm run release:verify` - migration rehearsal, backend tests and a frontend build
- Backend tests use the separate `cupangnhs_test` MySQL database (`server/.env.test`), never the main one. They wipe it, which also removes the local demo accounts (`tests/demo/DEMO_ACCOUNTS.md`)
- Never edit an existing Knex migration in `server/migrations/`; add a new one (`npm --prefix server run migrate:make <name>`)
- If startup reports a stale migration lock, run `npm --prefix server run migrate:unlock` once after confirming no other server is running
- `DEPLOYMENT.md` and the `SPRINT_*` reports describe this older setup

## Figma / design note
No Figma assets or Figma references were found in the repository.
- Treat the current UI as the source of truth for layout, style, and components.
- If design changes require Figma-specific guidance, request the Figma link or exported design specs.

## How to use this file
- Use this document to understand repo structure quickly
- Prefer existing code and docs over inventing architecture
- Do not assume additional design assets exist outside the repository
