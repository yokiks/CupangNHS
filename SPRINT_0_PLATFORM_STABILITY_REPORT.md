# Sprint 0 — Platform Stability Report

**Status:** Implemented locally; runtime/database verification still required

## Completed

- Removed startup-time `ALTER TABLE users ADD COLUMN email` logic. Schema changes remain migration-only.
- Added actionable migration-lock diagnostics without automatically unlocking a potentially active migration.
- Added `GET /api/readiness`, which checks database connectivity and returns `503` when the database is unavailable.
- Added graceful shutdown handlers for `SIGINT` and `SIGTERM`.
- Preserved the existing liveness endpoint at `GET /api/health`.
- Preserved the existing data and migration order; no destructive data operation was performed.

## Verification

- `node --check server/server.js` — passed
- `node --check server/app.js` — passed
- `git diff --check` — passed

## Still required before Sprint 1

- Run migrations with one server instance only.
- Confirm `/api/health` and `/api/readiness` return expected responses.
- Run the backend suite to completion against the configured test database.
- Run the frontend production build in a non-OneDrive or CI workspace if the local filesystem continues to return `EACCES`.
- Document backup and restore steps.
