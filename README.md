# Cupang National High School - Concern Management System

A web application for students of Cupang National High School to raise concerns with the Guidance Office, and for the guidance counselor and specialized staff to work each case through to closure.

The app is a React single-page app that talks only to [Supabase](https://supabase.com). Supabase holds the database, sign-in, uploaded files, live updates and email. The built site is served by Cloudflare Workers at https://cupangnhs.cupangnhs.workers.dev.

To run it yourself, follow [SETUP.md](SETUP.md).

## Features

- **Accounts and enrollment:** students register with their LRN and school ID, the counselor approves them, and accounts are revalidated each school year
- **Concerns:** students submit concerns with attachments and safety questions, follow their progress and message the counselor
- **Case work:** the counselor assesses, assigns, refers, follows up, closes and archives cases, with an audit trail
- **Specialized staff:** time-limited access grants to single cases, procedure checklists, reports
- **Live updates:** notifications, new concerns and messages arrive without a reload
- **Email:** counselor alerts for new concerns and parent/guardian notices, sent through the school's Gmail

## How it fits together

```
Browser ── React app (Vite build, served by Cloudflare Workers)
              │  @supabase/supabase-js
              ▼
           Supabase
             ├── Postgres    tables, row-level security, Postgres functions (supabase/migrations/)
             ├── Auth        sign-up, sessions, password reset
             ├── Storage     school ID proofs, profile photos, concern attachments (private buckets)
             ├── Realtime    live notifications, concerns and messages
             └── Edge Functions
                   ├── sign-in         log in with username or LRN
                   ├── concern-alert   email the counselor about a new concern
                   └── notify-parent   email a student's parent/guardian
```

There is no app server of our own. Access rules live in the database: row-level security decides which rows each user can read, and writes that touch several tables go through Postgres functions that check permissions. [supabase/README.md](supabase/README.md) explains how access works and lists every migration and function.

## Tech stack

- React 18, React Router 7, Tailwind CSS 3, Vite
- Supabase (`@supabase/supabase-js`): Postgres, Auth, Storage, Realtime, Edge Functions (Deno)
- Cloudflare Workers for hosting (`wrangler.jsonc`, `worker/`)
- Vitest for unit tests, PGlite for database tests, Playwright for end-to-end tests

## Project structure

```
├── src/
│   ├── main.jsx            # Entry point and routes
│   ├── App.jsx             # Root layout (keeps the notification bell mounted)
│   ├── pages/              # One file per route
│   ├── components/         # Shared UI; concerns/ and registrations/ hold the case and account screens
│   ├── context/            # Auth, toasts, live updates, the open case
│   └── lib/                # Everything that calls Supabase
│       ├── supabase.js     # The Supabase client
│       ├── accounts/       # Account & enrollment module
│       ├── caseWorkspace/  # Case workspace module
│       ├── liveUpdates/    # Live-updates module (Realtime)
│       └── *.js            # Concerns, case work, governance, notifications, school years, storage
├── supabase/
│   ├── migrations/         # The database schema, access rules and functions
│   ├── functions/          # Edge Functions
│   ├── tests/rls-check.mjs # Database access-rule tests
│   ├── seed.sql            # Demo data for a dev or demo project
│   └── README.md           # Supabase setup and how access works
├── worker/                 # Cloudflare Worker for /assets/*
├── wrangler.jsonc          # Cloudflare Workers settings
├── tests/e2e/              # Playwright tests and their Supabase project setup
├── docs/architecture/      # Architecture review and module decision records
└── server/                 # The old Express + MySQL backend (not used by the app)
```

## Commands

| Command | What it does |
|---|---|
| `npm run dev` | Vite dev server on http://localhost:3000 |
| `npm run build` | Production build into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run test:unit` | Vitest unit tests (`src/**/*.test.js`, `worker/**/*.test.js`) |
| `npm run test:db` | Applies the migrations to an in-memory Postgres and checks the access rules. No Docker or Supabase project needed |
| `npm run test:e2e` | Playwright tests against the separate `cupangnhs-e2e` Supabase project ([tests/e2e/README.md](tests/e2e/README.md)) |

## Configuration

The frontend reads `.env` in the repository root; copy `.env.example`. Only `VITE_*` values reach the browser.

| Setting | What it is |
|---|---|
| `VITE_SUPABASE_URL` | The Supabase project URL |
| `VITE_SUPABASE_ANON_KEY` | The project's anon (publishable) key. It is public by design; row-level security decides what it can reach. Never put the service-role key here |
| `VITE_GUIDANCE_PHONE`, `VITE_GUIDANCE_EMAIL`, `VITE_GUIDANCE_OFFICE_HOURS` | Guidance Office contact shown to students who can't sign in yet (optional) |

Edge Function secrets (Gmail login, the app's address) are set on the Supabase project, not in `.env`. See step 11 in [supabase/README.md](supabase/README.md).

## Deployment

The live site is a Cloudflare Worker named `cupangnhs` with a Git-connected build from `main`. Every merge to `main` is built and deployed.

- `wrangler.jsonc` serves `dist/` as static assets, with `index.html` as the fallback so deep links work.
- `worker/index.js` runs only for `/assets/*`. It answers a missing build file with a 404 instead of `index.html`, so a tab opened before a deploy reloads once instead of showing a blank page.
- `VITE_SUPABASE_URL`, `VITE_SUPABASE_ANON_KEY` and `NODE_VERSION=22` are set in the Cloudflare dashboard under **Settings → Build → Variables and secrets**. Vite reads them at build time; the runtime variables box is never seen by the build.

Database changes are not deployed by the build. Apply new migrations and Edge Functions with the Supabase CLI ([supabase/README.md](supabase/README.md)).

## The old Express backend

`server/` is the Express + MySQL backend the app used before it moved to Supabase on 2026-12-08. The frontend no longer calls it. It still has its own tests (`npm --prefix server run test`, `npm run test:integration`, `npm run release:verify`), which need a MySQL or MariaDB database named `cupangnhs_test`. `DEPLOYMENT.md` and the `SPRINT_*` reports describe that older setup.

## License

© 2025 Cupang National High School. All Rights Reserved.

Developed by: BSIT
