# Agent Guidance for CupangNHS

## Purpose
This repository is a full-stack student concern management system.
- Frontend: React + Tailwind CSS + Vite
- Backend: Node.js + Express + MySQL/MariaDB via Knex and `mysql2` (server directory)
- Authentication: JWT and bcrypt
- Testing: Playwright end-to-end tests and backend integration tests

## Key entry points
- `src/App.jsx` - application routes and layout
- `src/main.jsx` - frontend entry point
- `src/context/AuthContext.jsx` - auth state + token handling
- `src/pages/` - main page views
- `src/components/` - reusable UI components
- `server/server.js` - Express server startup
- `server/routes/` - request routing
- `server/controllers/` - business logic for auth, concerns, notifications, reports, students
- `server/db/knex.js` - shared Knex instance
- `server/knexfile.js` - database connection settings (reads `DB_*` from `server/.env`)
- `server/migrations/` - Knex migrations; the source of truth for the schema
- `server/middleware/authMiddleware.js` - protected route enforcement

## Recommended commands
Use from repository root.
- `npm install` - install frontend dependencies
- `cd server && npm install` - install backend dependencies
- `npm run dev` - run frontend Vite dev server
- `npm --prefix server start` - run the old Express server on its own (the frontend no longer calls it)
- `npm run build` - build frontend for production
- `npm run test:e2e` - run Playwright tests
- `npm --prefix server run test` - run backend tests

## Environment
The backend loads `.env` from `server/.env`.
- `PORT` controls the backend port
- `JWT_SECRET` is required for auth
- Database: MySQL or MariaDB, set with `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` (defaults: `localhost`, `3306`, `cupangnhs`, `root`, empty password)
- The database itself must already exist; the server runs `knex.migrate.latest()` on startup to create and update tables
- See `server/.env.example` for every setting

## Frontend conventions
- Uses React Router v6 for routing
- Uses Tailwind CSS utility classes and some custom CSS in `style.css`
- Uses context-driven auth state via `AuthContext`
- Uses protected routes for authenticated pages
- Data calls go to Supabase through the modules in `src/lib/`; the frontend does not call the Express API

## Backend conventions
- Controllers are separated from routes
- Route files live in `server/routes`
- Authentication middleware protects backend endpoints
- Schema changes go in a new Knex migration in `server/migrations/` (`npm --prefix server run migrate:make <name>`); never edit an existing migration
- If startup reports a stale migration lock, run `npm --prefix server run migrate:unlock` once after confirming no other server is running

## Testing notes
- `tests/e2e/` contains Playwright flow tests
- Backend tests are under `server/tests`
- Use `npm run test:e2e` for frontend flows and `npm --prefix server run test` for backend integration tests
- E2E tests run against their own Supabase project (`cupangnhs-e2e`, settings in the git-ignored `.env.e2e`), never the one behind the live site; setup is in `tests/e2e/README.md`
- Backend tests use the separate `cupangnhs_test` MySQL database (`server/.env.test`), never the main one. They wipe it, which also removes the local demo accounts (`tests/demo/DEMO_ACCOUNTS.md`)

## Figma / design note
No Figma assets or Figma references were found in the repository.
- Treat the current UI as the source of truth for layout, style, and components.
- If design changes require Figma-specific guidance, request the Figma link or exported design specs.

## How to use this file
- Use this document to understand repo structure quickly
- Prefer existing code and docs over inventing architecture
- Do not assume additional design assets exist outside the repository
