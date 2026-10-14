# Sprint 6 Implementation Report

**Project:** Cupang NHS Student Concern Tracking Management System  
**Sprint:** 6 — Intervention, Referral, and Coordination  
**Implementation date:** October 4, 2026  
**Status:** Implemented and verified

## Outcome

Sprint 6 replaces free-text-only action tracking with structured intervention, referral, and coordination records while retaining the existing counselor report narrative.

The implementation does not automate parent/adviser contact based on category or severity. Contact remains an authorized counselor decision and requires a recorded purpose, disclosure scope, and authority or consent basis.

## Database changes

Migration: `server/migrations/031_create_case_actions.js`

### `concern_interventions`

Stores:

- Intervention type and plan
- Responsible counselor
- Target outcome and safeguards
- Planned, in-progress, completed, or cancelled status
- Start/completion timestamps
- Outcome and creator

### `concern_referrals`

Stores:

- Destination type and name
- Urgency and reason
- Information disclosed
- Authority or consent note
- Referrer and handoff timestamps
- Status, outcome, and next action

### `concern_referral_status_history`

Provides append-only referral transition history containing:

- Previous and new status
- Required transition reason
- Actor and timestamp

The server enforces the referral transition sequence. Invalid backward or terminal-state transitions are rejected.

### `concern_coordination`

Stores:

- Parent, guardian, adviser, school-head, or other coordination type
- Person contacted and method
- Coordination reason
- Information disclosed
- Authority or consent note
- Authorizer and coordinator
- Contact/delivery status
- Outcome, agreed action, and delivery error

## Backend implementation

New controllers:

- `server/controllers/interventionController.js`
- `server/controllers/referralController.js`
- `server/controllers/coordinationController.js`

New counselor-only endpoints:

- `GET/POST /api/concerns/:id/interventions`
- `PATCH /api/concerns/:id/interventions/:interventionId`
- `GET/POST /api/concerns/:id/referrals`
- `PATCH /api/concerns/:id/referrals/:referralId`
- `GET/POST /api/concerns/:id/coordination`
- `PATCH /api/concerns/:id/coordination/:coordinationId`

The existing parent-email endpoint remains compatible at its URL but now requires a documented coordination basis:

- `POST /api/concerns/:id/notify-parent`

For each reporting or involved student recipient, the server creates a pending coordination record before attempting delivery. It then records `sent` or `failed`, the contact timestamp, and any delivery error. A failed or unavailable email service never marks coordination as successful.

Student-safe concern/report responses were not expanded with intervention, referral, or coordination data. These professional endpoints remain restricted to guidance counselors under the current role model.

## Frontend implementation

New workspace component:

- `src/components/concerns/CaseActionWorkspace.jsx`

Integrated into:

- `src/components/concerns/CounselorReviewPanel.jsx`

The counselor workspace now provides:

- Intervention creation, responsibility, safeguards, progress, completion, and outcome
- Referral planning, urgency, controlled disclosure, handoff/acceptance status, outcome, next action, and status history
- Manual parent/guardian/adviser/school-head/other coordination records
- A documented parent-email action that requires reason, minimum disclosure, and authority/consent notes
- Visible delivery failures and coordination history

The existing report fields (`admin_notes`, `findings`, `recommendations`, and `closing_remarks`) remain available as narrative documentation.

## Lifecycle effects

- Starting or completing an intervention moves an eligible active case to `active_intervention`.
- Sending or accepting a referral moves an eligible active case to `referred`.
- Closed and closure-review cases are not silently moved backward by these actions.
- Sprint 8 remains responsible for the final controlled closure and reopening rules.

## Tests

New integration test:

- `server/tests/integration/case-actions.test.js`

Coverage includes:

- Student denial from professional action endpoints
- Structured intervention creation and completion
- Referral creation, handoff, acceptance, and append-only history
- Invalid referral transition rejection
- Manual adviser coordination without automatic contact
- Required parent-email disclosure basis
- Failed-email delivery records

The existing parent-email integration suite was updated for the documented coordination contract.

## Verification results

- Backend integration tests: **13 files, 110 tests passed**
- Frontend production build: **passed, 1,783 modules transformed**
- Build warning: the main JavaScript bundle is approximately 526 kB after minification; this is non-blocking and can be addressed through later code splitting

## Deferred to later sprints

Sprint 6 does not implement:

- Repeatable follow-up encounters, reminders, overdue queues, and escalation were subsequently delivered in Sprint 7. See `SPRINT_7_IMPLEMENTATION_REPORT.md`.
- Controlled closure, reopening, withdrawal, or archive separation — Sprint 8
- CPC, adviser, administrator, school-head, and mental-health-specific portal roles/access — Sprint 9
- General append-only audit events beyond referral status history — Sprint 9
- External-provider portal accounts or automatic agency transmission

## Final Sprint 6 workflow

**Assessment and procedure decision → intervention plan/action → controlled referral when appropriate → documented coordination decision/contact → referral and action outcomes → Sprint 7 follow-up**

Software records and supports the school process; it does not determine legal compliance or replace professional judgment.
