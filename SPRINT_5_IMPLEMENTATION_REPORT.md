# Sprint 5 Implementation Report — Structured Counselor Case Workflow

**Project:** Cupang NHS Student Concern Tracking Management System  
**Sprint:** 5 — Structured assessment, severity, assignment, classifications, and procedures  
**Implementation date:** October 4, 2026  
**Status:** Implemented and verified

## Outcome

The Guidance Office now has a structured professional assessment and routing workspace inside the existing concern review modal. The implementation keeps four data concepts separate:

1. The student's original concern category.
2. Counselor-confirmed severity.
3. One or more counselor-confirmed special classifications.
4. Suggested and counselor-decided procedures or policy references.

The student's category is never overwritten by assessment or classification. Sprint 4 safety-gate answers and urgent alerts also remain separate from professional severity.

## Database changes

Migration `server/migrations/030_create_case_workflow.js` adds:

### `concerns.lifecycle_stage`

Supported stages:

- `submitted`
- `triage`
- `assessed`
- `active_intervention`
- `referred`
- `follow_up`
- `closure_review`
- `closed`

Legacy status remains available for compatibility. Existing `read` and `in_review` cases are backfilled to `triage`, resolved cases to `closed`, and other cases to `submitted`.

### `concern_assessments`

Stores one current structured assessment per concern:

- Assessor.
- General, Moderate, or High-Risk severity.
- Severity rationale.
- Completed immediate-safety review flag.
- Professional immediate-danger indicators.
- Assessment summary.
- Standard, restricted, or highly restricted confidentiality level.
- Response/follow-up deadline.
- Assessment and update timestamps.

### `concern_assignments`

Stores append-only assignment periods rather than overwriting ownership:

- Assigned guidance user and role.
- Assigning user.
- Assignment date and reason.
- End date and end reason.

Reassignment ends the current active assignment and creates a new historical record.

### `concern_special_classifications`

Supports multiple active classifications per concern with:

- Canonical classification reference.
- Classifying counselor.
- Required classification reason.
- Classification timestamp and active state.

### `concern_procedures`

Stores counselor decisions on category/classification suggestions or manual additions:

- Source: category suggestion, classification suggestion, or manual.
- Decision: suggested, confirmed, removed, or completed.
- Decision reason.
- Deciding counselor and timestamp.

## Backend modules and routes

### Structured assessment

Module: `server/controllers/assessmentController.js`

- `GET /api/concerns/:id/assessment`
- `PUT /api/concerns/:id/assessment`

Saving requires a completed immediate-safety review, severity, rationale, assessment summary, and confidentiality level.

A High-Risk assessment is rejected unless the concern already has:

- An active authorized guidance assignment.
- A response deadline.

Saving the first assessment advances `submitted` or `triage` to `assessed` without changing the legacy status or original category.

### Assignment history

Module: `server/controllers/assignmentController.js`

- `GET /api/concerns/assignees`
- `GET /api/concerns/:id/assignments`
- `POST /api/concerns/:id/assignments`
- `PATCH /api/concerns/:id/assignments/:assignmentId/end`

Only guidance-counselor accounts are assignable in the current role model.

### Special classifications

Module: `server/controllers/assessmentController.js`

- `GET /api/concerns/:id/classifications`
- `PUT /api/concerns/:id/classifications`

Multiple classifications are supported. Every selected classification requires a reason. Removed selections are retained as inactive records, preserving the distinction from the original category.

### Applicable procedures

Module: `server/controllers/procedureController.js`

- `GET /api/concerns/:id/procedures`
- `PUT /api/concerns/:id/procedures`

Suggestions are computed from the canonical category mappings and active special-classification mappings created in Sprint 2. Stored counselor decisions are overlaid on those suggestions.

Removing an automatic suggestion requires a reason. Adding a manual procedure/reference also requires a reason.

All Sprint 5 case-workflow routes are restricted to `guidance_counselor`. Students cannot view or mutate professional assessment, assignment, classification, or procedure records.

## Counselor UI

The existing `CounselorReviewPanel.jsx` remains the container and now composes four focused sections:

- `AssessmentSection.jsx`
- `AssignmentSection.jsx`
- `SpecialClassificationSection.jsx`
- `ApplicableProceduresSection.jsx`

This avoids rebuilding the counselor dashboard while preventing the existing review component from absorbing all new logic directly.

### Assessment section

Provides severity, rationale, summary, immediate-safety review confirmation, professional indicators, confidentiality, and deadline controls. It warns that High-Risk requires assignment and deadline.

### Assignment section

Displays the active case owner, permits authorized assignment/reassignment, and exposes the preserved history.

### Classification section

Loads the centralized classification catalog, supports multiple selections, and requires a reason for each selection.

### Procedure section

Shows category and classification suggestions, their source, current decision, and recorded reason. Counselors can confirm, complete, or remove suggestions and add a manual catalog item.

## Dashboard and list changes

`GET /api/concerns` now returns counselor-only assessment summaries, current assignment, classifications, lifecycle stage, and response deadline.

`ConcernCard.jsx` displays:

- Severity or Unassessed.
- Lifecycle stage.
- Special-classification badges.
- Active assignee.
- Response deadline and overdue emphasis.

`ConcernFilters.jsx` and `ConcernList.jsx` now filter by:

- Severity, including Unassessed.
- Special classification.
- Active assignee.
- Deadline status: overdue, due within seven days, or no deadline.

Existing category, legacy status, search, archive, school-year, and activity features remain intact.

## Enforcement and boundaries

- Category is not modified when severity or classifications are saved.
- A safety-gate trigger does not automatically set High-Risk.
- Students cannot access the professional workflow routes.
- High-Risk cannot be saved without assignment and deadline.
- Assignment changes create history.
- Multiple classifications and procedure decisions are supported.
- Procedure suggestions are not legal findings; confirmation remains an authorized school decision.
- Confidentiality level is recorded but full case-level access enforcement for future specialized roles remains later work.

## Files added

- `server/migrations/030_create_case_workflow.js`
- `server/controllers/assessmentController.js`
- `server/controllers/assignmentController.js`
- `server/controllers/procedureController.js`
- `server/tests/integration/case-workflow.test.js`
- `src/components/concerns/AssessmentSection.jsx`
- `src/components/concerns/AssignmentSection.jsx`
- `src/components/concerns/SpecialClassificationSection.jsx`
- `src/components/concerns/ApplicableProceduresSection.jsx`
- `SPRINT_5_IMPLEMENTATION_REPORT.md`

## Principal files updated

- `server/controllers/concernController.js`
- `server/routes/concernRoutes.js`
- `server/tests/helpers.js`
- `src/components/concerns/CounselorReviewPanel.jsx`
- `src/components/concerns/ConcernCard.jsx`
- `src/components/concerns/ConcernFilters.jsx`
- `src/components/concerns/ConcernList.jsx`
- Sprint plan, Sprint 4 report, and historical audit status note.

## Acceptance check

| Requirement | Result | Evidence |
| --- | --- | --- |
| Complete structured triage/assessment | Complete | Assessment API and `AssessmentSection.jsx`. |
| Original category remains visible and unchanged | Complete | Separate tables and integration assertion after High-Risk/classification updates. |
| General/Moderate/High-Risk severity | Complete | Validated assessment enum and UI control. |
| Severity rationale and safety review | Complete | Required server-side fields and counselor controls. |
| Active owner and assignment history | Complete | Period-based assignment records and reassignment test. |
| Multiple classifications | Complete | Active classification set with reasons. |
| Suggested procedures | Complete | Dynamic category/classification mappings. |
| Confirm/add/remove procedures | Complete | Decision API and procedure workspace. |
| Override/removal reason | Complete | Server rejects suggestion removal without reason. |
| Deadline and confidentiality | Complete | Assessment fields and list presentation/filtering. |
| High-Risk prerequisites | Complete | Server rejects missing active assignment or deadline. |
| Student access denied | Complete | Role-protected endpoints with integration coverage. |
| Filter by severity/classification/assignee/due | Complete | API query filters and counselor filter controls. |

## Verification

- Frontend production build: **Passed**.
- Backend test files: **12 passed**.
- Backend tests: **104 passed**.
- Git whitespace/error check: **Passed**.

The Vite build reports a non-blocking warning that the main minified JavaScript chunk exceeds 500 kB. Code splitting is an optimization opportunity but did not fail the build.

The Playwright concern flow remains updated for the Sprint 4 intake. A live browser run was not included because it requires running test services and configured counselor credentials.

## Deployment notes

1. Back up the production database.
2. Apply migration 030 before deploying the updated API/frontend.
3. Review the legacy-status-to-lifecycle-stage backfill counts.
4. Validate the authorized guidance assignee list.
5. Have school personnel approve severity definitions, confidentiality rules, classification criteria, procedure mappings, response deadlines, and override responsibilities.
6. Perform user-acceptance testing with anonymized scenarios for General, Moderate, High-Risk, bullying, child protection, mental health, safety, CAR/CICL, harassment, and discrimination.
7. Do not treat recorded classification or procedure selection as proof of legal compliance; these features support the school's authorized process.

## Deferred to Sprint 6 and later

- Structured interventions and action progress.
- Structured internal/external referrals and handoff acceptance.
- Parent, adviser, and agency coordination records.
- Repeatable follow-up encounters and reminders.
- Controlled closure, aftercare, reopening, and records archive.
- Specialized CPC, adviser, school-head, mental-health, and administrator roles with case-level access.
- Comprehensive append-only workflow and access auditing.

## Next sprint

Sprint 6 subsequently added structured intervention, referral, and coordination records while retaining the existing narrative report fields and the Sprint 5 assessment/routing decisions. See `SPRINT_6_IMPLEMENTATION_REPORT.md`.
