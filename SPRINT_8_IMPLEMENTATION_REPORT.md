# Sprint 8 Implementation Report

**Project:** Cupang NHS Student Concern Tracking Management System  
**Sprint:** 8 — Controlled Closure, Reopening, Withdrawal, and Records Archive  
**Implementation date:** October 5, 2026  
**Status:** Implemented and verified

## Outcome

Sprint 8 separates case outcome from records management. A case can no longer be directly marked resolved through the old generic status endpoint. Closure now requires an eligible closure review and a complete disposition record. Withdrawal is a reviewed request, reopening preserves prior closure history, and archive is an independent records state available only after closure or approved withdrawal.

The existing concern record remains the case root. Existing IDs, reports, assessment data, interventions, referrals, coordination, follow-ups, notifications, and status history are preserved.

## Database changes

Migrations:

- `server/migrations/033_create_case_disposition.js`
- `server/migrations/034_add_withdrawal_decision_details.js`

### Concern record changes

Added or extended:

- `withdrawn` lifecycle stage
- `record_state` with `active` or `archived`
- Archive date, actor, and reason
- Legacy-resolution review marker

Lifecycle and archive state are intentionally separate. A closed or withdrawn case remains active until an authorized records archive action is completed.

### New historical tables

- `concern_closure_reviews` — eligibility result and checklist snapshot
- `concern_closures` — closure reason, outcome, all dispositions, residual risk, student-safe summary, closer, and timestamp
- `concern_reopenings` — reason, target stage, actor, and timestamp
- `concern_withdrawal_requests` — request, decision, internal note, student-safe decision note, continuing school action, actors, and timestamps
- `concern_archive_events` — append-only archive and unarchive events

Migration 034 safely adds the final withdrawal-decision fields to databases where migration 033 had already been applied during development. On a fresh database it is an idempotent compatibility step.

## Backend implementation

New modules:

- `server/controllers/caseDispositionController.js`
- `server/middleware/caseLifecycleMiddleware.js`

Updated modules:

- `server/controllers/concernController.js`
- `server/routes/concernRoutes.js`
- `server/services/concernAccess.js`
- `server/tests/helpers.js`

### New endpoints

- `GET /api/concerns/:id/disposition`
- `POST /api/concerns/:id/closure-review`
- `POST /api/concerns/:id/close`
- `POST /api/concerns/:id/reopen`
- `POST /api/concerns/:id/withdrawal-request`
- `PATCH /api/concerns/:id/withdrawal-request/:requestId`
- `POST /api/concerns/:id/archive`
- `POST /api/concerns/:id/unarchive`

The legacy restore route now performs an authorized records unarchive for compatibility.

## Controlled closure

The server computes closure eligibility from current records. The checklist verifies:

- A structured assessment exists
- No urgent alert remains unacknowledged
- Confirmed special procedures have been reviewed
- No intervention remains planned or active
- No referral remains pending or active
- No follow-up remains scheduled or due
- High-Risk cases have a recorded intervention or referral disposition path
- No withdrawal request remains pending

Closing additionally requires:

- Closure reason
- Case outcome
- Intervention disposition
- Referral disposition
- Follow-up disposition
- Residual-risk review
- Student-safe closing summary
- Authorized counselor action

An eligible closure review moves the case to `closure_review`. Standard professional mutations invalidate that review and return the case to an assessed active stage. The counselor must run a fresh review before closure.

Closed and withdrawn cases are read-only until formally reopened. The old direct `resolved` status update returns a controlled-closure error.

## Reopening

Only an authorized counselor can reopen a closed or withdrawn active record. Reopening:

- Requires a reason
- Requires an approved active target stage
- Creates an immutable reopening record
- Returns the legacy display status to `in_review`
- Preserves all prior closure, withdrawal, and case-action history

## Student withdrawal

A student may request withdrawal from an active concern but cannot delete, hide, or directly archive the school record.

The counselor decision requires:

- Approved or rejected decision
- Internal decision note
- Separate student-safe decision note
- Continuing school-action statement

Approval moves the lifecycle to `withdrawn`; it does not delete the concern. Rejection keeps the active lifecycle intact. Safeguarding responsibilities may continue even when voluntary guidance participation is withdrawn.

## Records archive

Archive is counselor-only and requires a reason. It is allowed only for:

- Properly closed cases
- Approved withdrawn cases

Active and reopened cases cannot be archived. Legacy resolved records marked for review cannot be silently archived without first completing the approved review process.

Archived records:

- Retain their closed or withdrawn lifecycle result
- Are excluded from normal active lists
- Appear in a separate records-archive view
- Are denied to student access
- Can be unarchived only by an authorized counselor with a reason
- Preserve archive/unarchive event history

## Privacy and access behavior

Students receive only the approved student-safe closure summary and student-safe withdrawal decision. Internal closure reviews, residual-risk notes, internal decision notes, and records-management history remain in the authorized counselor view.

Archived records are blocked from student report and case access. Case access continues to be enforced by the shared concern-access service.

## Frontend implementation

New component:

- `src/components/concerns/CaseDispositionSection.jsx`

Updated components:

- `src/components/concerns/CounselorReviewPanel.jsx`
- `src/components/concerns/StudentConcernDetail.jsx`
- `src/components/concerns/ConcernList.jsx`
- `src/components/concerns/ConcernCard.jsx`
- `src/components/concerns/ConcernFilters.jsx`
- `src/pages/Dashboard.jsx`

Counselors now have:

- Closure-readiness checklist
- Required disposition form
- Withdrawal decision workspace
- Formal reopen action
- Separate archive and unarchive actions
- Closure and reopening history
- Warning for legacy resolved cases needing review

Students now have:

- Withdrawal-request action
- Student-safe closure summary
- Student-safe withdrawal decision history

Filters now distinguish Closed, Withdrawn, and Records Archive.

## Tests

New integration suite:

- `server/tests/integration/case-disposition.test.js`

Coverage includes:

- Closure blocked by incomplete mandatory work
- Student denial from professional disposition actions
- Required closure fields and eligible review
- Student-safe closure response
- Finalized-case immutability
- Authorized reopening with preserved history
- Reviewed student withdrawal
- Lifecycle/archive separation
- Student denial from archived records
- Archive/unarchive event history
- Protection against silent archival of legacy resolved records
- Rejection of the old direct-resolution path

## Verification results

- Focused Sprint 8 integration suite: **9 tests passed**
- Full backend regression suite: **15 files, 125 tests passed**
- Frontend production build: **passed, 1,786 modules transformed**
- Non-blocking build warning: the main JavaScript bundle is approximately 548 kB after minification

## Deferred to later sprints

Sprint 8 does not implement:

- CPC, adviser, administrator, school-head, and mental-health-specific portal roles/access — subsequently delivered in Sprint 9
- Append-only audit coverage for sensitive views, exports, disclosures, and lifecycle actions — subsequently delivered in Sprint 9
- Retention schedules and automated disposition/destruction policy — Sprint 9 governance work
- SMS, calendar, or direct external-provider integrations

## Final Sprint 8 workflow

**Completed intervention/referral/follow-up → closure-readiness review → complete disposition and residual-risk review → authorized closure → optional aftercare → formal reopening when needed → policy-authorized records archive**

For withdrawal:

**Student withdrawal request → counselor review → student-safe decision plus continuing school action → approved withdrawal or continued active case → later archive only under the records process**

Software records and supports the school process; it does not replace professional judgment or guarantee legal compliance.
