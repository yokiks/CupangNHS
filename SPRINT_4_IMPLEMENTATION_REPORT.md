# Sprint 4 Implementation Report — Incident Details and Immediate Safety Gate

**Project:** Cupang NHS Student Concern Tracking Management System  
**Sprint:** 4 — Incident details and immediate safety gate  
**Implementation date:** October 4, 2026  
**Status:** Implemented and verified

## Outcome

The concern intake now captures structured incident context, student-submitted involved-person roles, and six plain-language immediate-safety answers. A `Yes` answer creates a restricted urgent alert for guidance personnel without changing the student's selected concern category or creating a professional severity, diagnosis, or final legal classification.

Urgent alerts appear in a separate counselor queue and must be acknowledged with a recorded initial action. Notification-read state remains separate from urgent-alert acknowledgment.

Sprint 4 extends the existing concern submission, notification, dashboard, and counselor review modules. It does not replace them or implement Sprint 5's professional assessment workflow.

## Database changes

### Migration 028 — concern intake details

`server/migrations/028_create_concern_intake_details.js` adds `concern_intake_details`, a one-to-one child table of `concerns`, containing:

- Incident date/time.
- Incident location.
- Additional information.
- Original answers for immediate danger, self-harm/suicide risk, violence/serious threat, suspected abuse, urgent help, and another urgent safety issue.
- Derived `immediate_action_required` flag.
- Safety-gate trigger timestamp.

Existing concerns remain valid and may have no intake-details row. New submissions through the updated API require all six safety answers.

The migration also extends `concern_involved_students` with:

- `submitted_role` — the student's intake selection.
- `confirmed_role` — reserved for later authorized counselor confirmation.

Supported roles are `affected_student`, `alleged_respondent`, `witness`, and `other`.

### Migration 029 — urgent alert audit records

`server/migrations/029_create_urgent_alerts.js` adds `urgent_alerts`, containing:

- Concern and alert type.
- Authorized recipient role.
- Triggering answer keys.
- Alert timestamp.
- Acknowledging user and timestamp.
- Initial action.
- Audit timestamps.

`notifications.urgent_alert_id` links each guidance-recipient notification to the shared alert record. This retains actual user delivery records while keeping one acknowledgment state for the case alert.

## Student intake changes

### Incident details

`src/components/concerns/ConcernForm.jsx` now captures optional:

- Incident date and time.
- Incident location.
- Additional information.

The backend rejects invalid future incident timestamps and applies length limits independently of browser validation.

### Involved-person roles

Known active students can still be selected using the existing student search. Each selected person now has a required intake role. The API validates the person identifier, role, active account status, duplicate selection, and self-selection rule.

The student-submitted role remains distinct from the future counselor-confirmed role.

### Immediate safety gate

`src/components/concerns/SafetyGate.jsx` implements the six questions defined in the Sprint 0 governance baseline. Every question supports:

- Yes.
- No.
- I am not sure.
- Prefer to explain in the description.

All six answers are required for a new submission. `Yes` is the approved implemented trigger rule for an urgent alert. `I am not sure` is preserved for professional review but does not automatically create a high-risk classification or urgent alert.

When immediate danger is answered `Yes`, the student sees the baseline emergency guidance. No unapproved phone number, office hours, or local contact is hard-coded.

The question wording and final emergency contact content still require school review before production deployment.

## Backend processing

`server/services/safetyGateService.js`:

- Parses and validates all safety responses.
- Preserves the original answers.
- Derives the triggering answer keys.
- Stores intake details.
- Creates the restricted urgent-alert record.

`server/controllers/concernController.js` now validates and stores incident details, roles, and safety responses. The following records commit in one database transaction:

- Concern root record.
- Intake details.
- Initial status history.
- Involved-person records and submitted roles.
- Attachment metadata.
- Urgent alert when triggered.
- Guidance-recipient notifications.

Real-time notifications are sent only after a successful commit.

The student's canonical category remains unchanged when the safety gate triggers.

## Restricted urgent workflow

Guidance-counselor-only endpoints were added:

- `GET /api/concerns/urgent-alerts`
- `PATCH /api/concerns/urgent-alerts/:alertId/acknowledge`

The list supports acknowledged/unacknowledged filtering. Acknowledgment requires a non-empty initial-action record and stores the guidance user and timestamp.

Students are denied access to both urgent-alert endpoints. Student notifications and submission confirmation do not expose triggering indicators or a professional classification.

## Counselor UI

### Separate urgent queue

`src/components/concerns/ConcernList.jsx` visibly separates unacknowledged urgent concerns above the ordinary concern filters and list. Real-time concern and acknowledgment events refresh this queue.

### Concern cards

`src/components/concerns/ConcernCard.jsx` displays:

- Urgent — awaiting acknowledgment.
- Urgent alert acknowledged.
- Student-submitted involved-person roles.

### Review panel and acknowledgment

`src/components/concerns/CounselorReviewPanel.jsx` displays:

- Incident date/time, location, and additional information.
- All original safety-gate answers.
- The urgent-alert state.
- Initial-action entry and acknowledgment action.
- Acknowledging user/time and saved initial action after acknowledgment.

The panel explicitly states that the alert does not determine severity, diagnosis, or final professional classification.

### Notifications

`src/components/NotificationFab.jsx` distinguishes urgent notifications visually. Marking a notification read does not acknowledge the urgent alert.

## Files added

- `server/migrations/028_create_concern_intake_details.js`
- `server/migrations/029_create_urgent_alerts.js`
- `server/services/safetyGateService.js`
- `server/tests/integration/safety-gate.test.js`
- `src/components/concerns/SafetyGate.jsx`
- `SPRINT_4_IMPLEMENTATION_REPORT.md`

## Principal files updated

- `server/controllers/concernController.js`
- `server/controllers/reportController.js`
- `server/controllers/notificationController.js`
- `server/routes/concernRoutes.js`
- `server/tests/helpers.js`
- Existing concern integration tests and Playwright concern flow.
- `src/components/concerns/ConcernForm.jsx`
- `src/components/concerns/ConcernList.jsx`
- `src/components/concerns/ConcernCard.jsx`
- `src/components/concerns/CounselorReviewPanel.jsx`
- `src/components/NotificationFab.jsx`

## Acceptance check

| Requirement | Result | Evidence |
| --- | --- | --- |
| Capture incident context | Complete | Dedicated intake table, form fields, API validation, counselor display. |
| Capture involved-person roles | Complete | Submitted and confirmed-role fields; current form captures the submitted role. |
| Six plain-language safety questions | Complete | `SafetyGate.jsx` and backend validation. |
| Urgent answer does not change category | Complete | Integration test verifies `academic` remains `academic`. |
| Do not self-diagnose severity | Complete | No severity control or automatic severity value is created. |
| Authorized urgent notification | Complete | Linked notifications go to guidance counselor accounts only. |
| Unauthorized access denied | Complete | Both urgent-alert endpoints require `guidance_counselor`. |
| Auditable acknowledgment | Complete | Acknowledging user/time and initial action are required and stored. |
| Separate unacknowledged queue | Complete | Counselor concern list has a dedicated urgent section. |
| Normal submissions stay in ordinary queue | Complete | No urgent-alert record is created when no response is `Yes`. |
| Original submission traceable | Complete | Original responses and intake details are preserved separately from later assessment. |

## Verification

Executed after Sprint 4 implementation:

- `npm run build` — **Passed**.
- `npm --prefix server run test` — **Passed**; 11 test files and 96 tests passed after final transaction hardening.
- `git diff --check` — **Passed**; no whitespace errors after cleanup.
- `tests/e2e/concern-flow.spec.js` — updated for all required safety answers; live browser execution still requires running test services and configured counselor credentials.

The Playwright concern-flow specification was updated, but a live browser run was not included because it requires running frontend/backend test services and configured counselor credentials.

## Deployment and governance notes

1. Back up the production database.
2. Apply migrations 028 and 029 before deploying the API or frontend.
3. Confirm that all production guidance accounts intended to receive alerts are active and monitored.
4. Have authorized school personnel approve the final question wording, trigger rule, emergency guidance, local contacts, response hours, and acknowledgment responsibility.
5. Establish an operational fallback for times when no authorized user is online; software notification alone is not an emergency response.
6. Train personnel that notification-read and urgent acknowledgment are different actions.
7. Validate the urgent flow through school user-acceptance and incident-response exercises before production use.

## Deferred to Sprint 5 and later

- Counselor-confirmed General, Moderate, or High-Risk severity.
- Severity rationale and response deadline.
- Assigned case owner/team.
- Confirmed bullying, child-protection, mental-health, safety, CAR/CICL, harassment, or discrimination classifications.
- Counselor confirmation of involved-person roles.
- Procedure confirmation and routing.
- Structured intervention, referral, coordination, follow-up, and closure.

## Subsequent delivery

Sprint 5 has since added the professional assessment, severity, assignment history, confirmed classifications, procedure decisions, lifecycle stage, and dashboard filtering. Sprint 4's safety trigger remains a separate intake alert and is not silently converted into a final severity or legal classification.
