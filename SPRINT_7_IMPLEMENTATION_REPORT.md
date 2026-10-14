# Sprint 7 Implementation Report

**Project:** Cupang NHS Student Concern Tracking Management System  
**Sprint:** 7 — Follow-up Records, Queues, and Reminders  
**Implementation date:** October 4, 2026  
**Status:** Implemented and verified

## Outcome

Sprint 7 replaces checkbox-only follow-up tracking with repeatable, assigned, dated follow-up records and an operational counselor queue. Each completed follow-up preserves its outcome and remaining-risk review instead of overwriting the prior record.

The existing `concern_reports.follow_up_required` field remains available for compatibility. Existing and newly checked legacy requirements are converted into clearly marked unscheduled review items without inventing a due date.

## Database changes

Migration: `server/migrations/032_create_follow_up_workflow.js`

### `concern_follow_ups`

Stores:

- Concern and assigned owner
- Due and completion dates
- Contact/session type
- Progress and outcome
- Remaining risk
- Next action and optional next follow-up date
- Scheduled, due, completed, missed, or cancelled status
- Legacy unscheduled requirement flag
- Student-visible appointment flag and student-safe note
- Creator and timestamps

### `concern_follow_up_events`

Provides append-only operational events for:

- Scheduling and rescheduling
- Completion, cancellation, and missed contacts
- Due reminders
- Overdue reminders
- High-Risk overdue escalation
- Notification target and delivery timestamp

Unique event keys prevent duplicate reminder and escalation events.

## Migration and compatibility behavior

- Existing report rows with `follow_up_required = true` become unscheduled legacy follow-up requirements.
- No due date is invented during migration.
- The original report checkbox remains unchanged.
- Saving a new checked legacy report flag creates an unscheduled requirement only when no active follow-up already exists.
- A counselor can assign and schedule the legacy requirement through the normal follow-up workspace.

## Backend implementation

New modules:

- `server/controllers/followUpController.js`
- `server/routes/followUpRoutes.js`
- `server/services/followUpReminderService.js`

New routes:

- `GET /api/follow-ups/my`
- `GET /api/concerns/:id/follow-ups`
- `POST /api/concerns/:id/follow-ups`
- `PATCH /api/concerns/:id/follow-ups/:followUpId`
- `POST /api/concerns/:id/follow-ups/:followUpId/complete`

Professional creation, rescheduling, cancellation, missed-contact, and completion actions remain counselor-only. Students can retrieve only approved student-visible appointment fields for their own concern.

Completion requires:

- Progress/outcome
- Remaining-risk review
- Next action
- Optional next follow-up date

When a next follow-up date is supplied, the server creates a new chronological record rather than overwriting the completed record.

## Queues and due-state calculation

The counselor dashboard provides:

- My follow-ups
- Due today
- Due soon
- Overdue
- High-Risk follow-ups
- Legacy requirements needing scheduling

Due states are calculated server-side. Active due or overdue records are normalized to the `due` status.

The nearest active follow-up is also shown on existing concern cards.

## Reminders and escalation

The server runs an initial reminder sweep after startup and repeats it every five minutes.

- Owners receive generic due and overdue notifications.
- High-Risk overdue follow-ups generate a restricted escalation to guidance-counselor accounts only under the current role model.
- Generic notification text does not contain case narratives, risk rationale, or other sensitive details.
- Reminder and escalation events are idempotent and auditable.

Opening the counselor follow-up queue also performs a synchronization pass, providing an additional consistency check.

## Frontend implementation

New components:

- `src/components/concerns/FollowUpSection.jsx`
- `src/components/concerns/FollowUpQueue.jsx`

Updated components:

- `src/components/concerns/CounselorReviewPanel.jsx`
- `src/components/concerns/ConcernList.jsx`
- `src/components/concerns/ConcernCard.jsx`
- `src/components/concerns/StudentConcernDetail.jsx`

Counselors can schedule, assign, complete, reschedule, cancel, or mark a follow-up missed. Students see only appointments explicitly marked for student visibility, including a counselor-authored student-safe note.

## Lifecycle effects

- Scheduling or rescheduling an active follow-up moves an eligible case to `follow_up`.
- Completing a follow-up records the outcome and keeps the case in the follow-up lifecycle stage.
- Closed and closure-review cases are not silently moved backward.
- Sprint 8 subsequently delivered controlled closure, reopening, withdrawal, and archive separation.

## Tests

New integration suite:

- `server/tests/integration/follow-ups.test.js`

Coverage includes:

- Required authorized owner and due date
- Student denial from professional follow-up actions
- Student-safe appointment visibility
- Internal-field exclusion from student responses
- Consistent overdue calculation
- Idempotent owner reminder and High-Risk escalation
- Authorized-role escalation recipients
- Required completion outcome and remaining-risk fields
- Chronological creation of a next follow-up
- Legacy unscheduled review queue
- Compatibility conversion of the original report checkbox

## Verification results

- Backend integration tests: **14 files, 116 tests passed**
- Frontend production build: **passed, 1,785 modules transformed**
- Non-blocking build warning: the main JavaScript bundle is approximately 536 kB after minification

## Deferred to later sprints

Sprint 7 does not implement:

- Controlled closure validation, disposition, reopening, withdrawal, and archive separation — subsequently delivered in Sprint 8
- CPC, adviser, administrator, school-head, and mental-health-specific portal roles/access — Sprint 9
- General audit coverage for every read/export/edit action — Sprint 9
- SMS, calendar, or external-provider reminder delivery

## Final Sprint 7 workflow

**Intervention/referral/coordination → assigned follow-up → due/reminder queue → contact or session → outcome and remaining-risk review → next action or another follow-up → Sprint 8 closure review**

Software records and supports the school process; it does not replace professional judgment or guarantee legal compliance.
