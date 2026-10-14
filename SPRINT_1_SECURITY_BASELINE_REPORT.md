# Sprint 1 — Security Baseline Report

**Status:** Implemented locally; deployment and integration verification pending

## Completed

- Added dependency-free login rate limiting: 10 requests per IP/path per 15 minutes.
- Added password-reset request rate limiting: 5 requests per IP/path per 15 minutes.
- Added `Retry-After` and `X-RateLimit-*` response headers.
- Disabled Express `X-Powered-By` disclosure.
- Added baseline security headers: `X-Content-Type-Options`, `X-Frame-Options`, `Referrer-Policy`, and `Permissions-Policy`.
- Added HSTS only when the request is actually HTTPS or forwarded as HTTPS.
- Kept the limiter in-memory for the current single-instance pilot. A shared store is required before horizontal scaling.

## Verification

- `node --check server/middleware/rateLimit.js` — passed
- `node --check server/routes/authRoutes.js` — passed
- `node --check server/app.js` — passed
- `git diff --check` — passed
- Added regression coverage for database readiness and student-safe access to resolved archived records.

## Follow-up before production

- Move rate-limit state to a shared store when more than one backend instance is deployed.
- Add automated tests for 429 responses and header values.
- Replace localStorage token storage with an approved secure session design.
- Run cross-student authorization and attachment-access regression tests.
