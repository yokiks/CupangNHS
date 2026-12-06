# MVP Readiness Checklist

**Date:** December 7, 2026
**Goal:** Decide whether the system is ready for an MVP launch, meaning a **controlled pilot**: one guidance counselor and a small group of students, using real accounts on a hosted server.

Legend: ✅ Done · 🟡 Partly done · ❌ Not done

---

## Summary

| Area | Status | Blocks the pilot? |
|---|---|---|
| 1. Core features | ✅ | No |
| 2. Mobile and UI | ✅ | No |
| 3. Automated tests | 🟡 | No |
| 4. Security | 🟡 | No, for a small pilot |
| 5. Deployment | ❌ | **Yes** |
| 6. Email | 🟡 | **Yes** |
| 7. Privacy and safety | 🟡 | **Yes** |
| 8. Backups | 🟡 | **Yes** |
| 9. User acceptance testing | ❌ | **Yes** |
| 10. Documentation | 🟡 | No |

**Verdict:** The features and UI are at MVP level. Launch is blocked by deployment, live email, privacy sign-off, a tested backup, and running the UAT with real users. Most of that is setup and school approval, not coding.

---

## 1. Core features ✅

- [x] Student registration with enrollment proof, held until the counselor approves it
- [x] Login, logout, forgot and reset password
- [x] Annual enrollment revalidation and school-year management
- [x] Student submits a concern by category, with attachments
- [x] Safety questions; an immediate-risk answer creates an urgent alert and shows hotlines
- [x] Counselor queue with filters, overview tiles and a follow-up queue
- [x] Case workflow: assess, plan response, follow up, close or reopen, archive
- [x] Counselor-student messaging per concern
- [x] In-app notifications
- [x] Printable per-case and overall reports
- [x] Student account management (activate, deactivate, graduate, transfer, archive)

## 2. Mobile and UI ✅

- [x] No sideways scrolling at phone width (375px) on any page checked
- [x] Mobile menu, compact student dashboard, full-screen case panels on phones
- [x] Buttons tall enough to tap on touch screens; no iPhone zoom on form fields
- [x] Empty, loading and error states on the concern list
- [x] Login, Register, Forgot and Reset Password checked at phone and tablet width
- [x] All six case-review tabs checked on a phone with real data; the active tab scrolls into view
- [x] Student profile, School Years and the student's own concern view checked on a phone
- [x] Tablet (768px) and 1024px checked; tablets get the menu button instead of a crowded top bar
- [ ] Revalidation page checked in code only (it opens only for accounts pending revalidation)
- [ ] Test on a real Android phone and a real iPhone (so far only phone-size browser emulation)
- [ ] Accessibility pass: screen reader, keyboard-only use, colour contrast

## 3. Automated tests 🟡

- [x] 14 Playwright end-to-end tests pass (registration through print preview)
- [x] Backend integration tests exist (140 tests in the Sprint 10 report)
- [x] Production build passes
- [ ] No CI: there is no `.github/workflows`, so tests only run when someone runs them by hand
- [ ] Backend tests were not re-run today. They wipe the shared test database, which another session was using.

## 4. Security 🟡

Already in place:

- [x] Passwords hashed with bcrypt
- [x] Server refuses to start in production without a strong `JWT_SECRET` (32+ characters, no placeholders)
- [x] Rate limiting on login and password reset
- [x] Security headers (nosniff, frame deny, referrer policy, HSTS over HTTPS)
- [x] CORS limited to `CLIENT_ORIGIN`
- [x] Upload limits: 10 MB, file type checked, extension matched to type
- [x] No known vulnerabilities in production dependencies (`npm audit --omit=dev`, frontend and backend, December 7, 2026). Dev-only tooling still has advisories: the Vite dev server's esbuild (needs a Vite major upgrade) and the backend test runner.
- [x] `TRUST_PROXY` setting so rate limits and HTTPS detection work behind nginx
- [x] Concern attachments and enrollment proofs served only through authenticated routes
- [x] Request IDs, health endpoint, graceful shutdown, clear error on port conflict

Acceptable for a pilot, fix later:

- [ ] The login token is kept in `localStorage`. HttpOnly cookies would be safer against cross-site scripting.
- [ ] Uploaded files are not scanned for malware
- [ ] The rate limiter keeps counts in memory, so it only works with one backend instance (fine for a pilot)
- [ ] No error tracking or alerting service

## 5. Deployment ❌ (blocks launch)

- [ ] Choose hosting: a server for Node.js and MySQL, plus a place for the built frontend
- [ ] Domain with HTTPS
- [x] Decide how the frontend reaches the API: nginx serves `dist/` and forwards `/api` and `/uploads` to the backend (`DEPLOYMENT.md`)
- [ ] Keep the backend running and restart it after a crash or reboot (a process manager such as pm2, or a system service)
- [ ] Production `server/.env` filled in from `server/.env.example`, with real secrets that are never committed
- [ ] Run migrations on the production database (`npm --prefix server run migrate:latest`)
- [ ] Persistent storage for `server/uploads/`, included in backups
- [ ] Start with `FEATURE_STUDENT_CONCERN_INTAKE=false`, then turn it on when the pilot starts (per the operations runbook)

## 6. Email 🟡 (blocks launch)

- [x] Gmail OAuth sending is implemented: password reset, counselor alerts, urgent alerts
- [ ] Create the Gmail OAuth client and refresh token for the school's guidance account
- [ ] Test the real emails end to end: password reset, a new-concern alert, an urgent alert
- [ ] Decide on `EMAIL_COUNSELOR_ON_NEW_CONCERN` and `GUIDANCE_ALERT_EMAIL`

Without email, students cannot reset their own passwords and the counselor gets no urgent-alert emails.

## 7. Privacy and safety 🟡 (blocks launch)

- [x] Registration shows a Data Privacy Act (RA 10173) notice
- [x] Urgent-help notice with hotlines (911, NCMH 1553)
- [ ] The school re-checks the hotline numbers and emergency wording (`src/config/urgentHelp.js` asks for this)
- [ ] The school's Data Protection Officer approves the privacy notice and consent wording
- [ ] Parental consent rules for minors decided and reflected in the notice
- [ ] Record retention period decided: how long concerns are kept before archive or deletion
- [ ] Named owners for privacy incidents and records (runbook section 1, all "Pending")
- [ ] Who may see restricted cases, and when parents or advisers are told, confirmed by the school

## 8. Backups 🟡 (blocks launch)

- [x] Backup procedure documented (`mysqldump` in `STUDENT_CONCERN_OPERATIONS_RUNBOOK.md`)
- [ ] Automatic daily database backup scheduled
- [ ] Uploads folder backed up too
- [ ] Backups stored encrypted and outside the server
- [ ] **Restore tested once** on a separate database

## 9. User acceptance testing ❌ (blocks launch)

- [x] UAT scenarios written (`SPRINT_10_UAT_CHECKLIST.md`, `CUPANG_SYSTEM_USER_ACCEPTANCE_TEST.md`)
- [ ] Run the UAT with the real guidance counselor
- [ ] Run it with 3 to 5 students on their own phones
- [ ] Sign-off from the counselor, an administrator and the privacy representative (all "Pending" now)
- [ ] Fix any defects found, then remove the test data before go-live

## 10. Documentation 🟡

- [x] Operations runbook, UAT checklists, QA assessment, sprint reports
- [x] `AGENTS.md` and `README.md` describe the database correctly (MySQL/MariaDB)
- [x] A short deployment guide for whoever hosts it (`DEPLOYMENT.md`)
- [ ] A one-page quick guide each for students and for the counselor

---

## Suggested order to reach the MVP

1. **Deploy to a staging server** with HTTPS and live email (sections 5 and 6)
2. **Set up and test backups**, including one restore (section 8)
3. **Get the school's approval** for privacy wording, hotlines and owners (section 7)
4. **Run the UAT** with the counselor and a few students on real phones (sections 2 and 9)
5. Fix what the UAT finds, remove the test data, switch on concern intake, and **start the pilot**

Later, not needed for the MVP: CI pipeline, HttpOnly cookies, malware scanning, error tracking.
