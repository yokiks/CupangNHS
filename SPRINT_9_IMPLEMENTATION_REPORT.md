# Sprint 9 Implementation Report

**Project:** Cupang NHS Student Concern Tracking Management System  
**Sprint:** 9 — Specialized Procedures and Operational Governance  
**Implementation date:** October 5, 2026  
**Status:** Implemented and verified

## Outcome

Sprint 9 adds specialized professional roles, explicit case-level access grants, scoped workspaces, required procedure checkpoints, append-only access/action auditing, and aggregate operational and de-identified reports.

The implementation extends the classification, procedure, assignment, case-action, follow-up, and closure modules delivered in earlier sprints. It does not duplicate or replace them.

## Database changes

Migration: `server/migrations/035_create_operational_governance.js`

### Specialized roles

The user role enum now supports:

- Student
- Guidance Counselor
- Adviser
- Administrator
- Child Protection Committee member
- School head/protection lead
- Mental-health/Care Center personnel
- Records auditor

Public registration remains student-only. Specialized staff accounts must be provisioned through the school’s approved identity-administration process.

### Permission and access tables

- `permission_definitions` — granular system permission catalog
- `role_permissions` — role-to-permission mappings
- `case_access` — case-specific grants, approved scopes, confidentiality ceiling, grant/revocation actors, expiry, and reasons

Role permission determines what kind of work is allowed. A case grant determines which case and sections the staff member may access. Administrators do not automatically inherit student case narratives.

### Procedure tables

- `procedure_checkpoint_templates` — required checklist items for specialized procedures
- `concern_procedure_checkpoints` — case-specific checkpoint completion, note, actor, and time

Configured workspaces cover:

- Anti-Bullying
- Child Protection/CPC
- Mental Health and Well-Being
- Safety/Emergency
- CAR/CICL
- Harassment/Discrimination safeguarding

### Audit table

`audit_events` records:

- Actor and concern where applicable
- Event and entity type
- Safe non-narrative metadata
- Request method and path
- Limited request context
- Timestamp

Secrets and case narratives are not copied into audit metadata.

## Backend implementation

New modules:

- `server/controllers/governanceController.js`
- `server/routes/governanceRoutes.js`
- `server/services/permissionService.js`
- `server/services/auditService.js`

Updated modules include:

- `server/app.js`
- `server/middleware/authMiddleware.js`
- `server/services/concernAccess.js`
- `server/controllers/procedureController.js`
- `server/controllers/caseDispositionController.js`
- `server/controllers/reportController.js`
- `server/controllers/concernController.js`
- `server/routes/concernRoutes.js`

### Governance endpoints

- `GET /api/governance/staff`
- `GET /api/governance/my-cases`
- `GET /api/governance/cases/:id/access`
- `POST /api/governance/cases/:id/access`
- `PATCH /api/governance/cases/:id/access/:grantId/revoke`
- `GET /api/governance/cases/:id/workspace`
- `GET /api/governance/cases/:id/procedures/:procedureKey/checkpoints`
- `PATCH /api/governance/cases/:id/procedures/:procedureKey/checkpoints/:templateId`
- `GET /api/governance/cases/:id/audit`
- `POST /api/governance/cases/:id/client-event`
- `GET /api/governance/reports/operational`
- `GET /api/governance/reports/trends`

## Least-privilege behavior

### Guidance Counselor

- Continues to manage the full concern lifecycle
- Grants and revokes specialized case access
- Completes specialized procedure workspaces
- Reviews the case audit timeline
- Accesses operational and trend reports

### Adviser

- Sees only explicitly assigned cases
- Receives only case summary and assigned coordination sections
- Does not receive the full student narrative, LRN, internal report, attachments, or unrelated case sections

### Child Protection Committee

- Sees only assigned cases
- Can work on approved protection procedure checkpoints
- Cannot open unassigned cases

### Mental-health/Care Center personnel

- Sees only assigned cases
- Receives only approved summary, referral, follow-up, and mental-health procedure sections
- Does not automatically receive parent/adviser coordination details

### School head/protection lead

- Uses explicitly assigned oversight and urgent/procedure scopes
- Does not automatically receive all cases

### Administrator

- Can administer access and view approved aggregate reports
- Does not automatically receive case narratives or full case workspaces

### Records auditor

- Uses assigned audit scope and de-identified trends
- Does not automatically receive case narratives

## Scoped endpoint protection

Specialized users cannot bypass their workspace through the older full-report, case-disposition, follow-up, or attachment endpoints. Those endpoints remain restricted to the reporting student’s safe view or the Guidance Counselor’s authorized internal view.

Archived-record access also remains separate and requires the appropriate assigned records role.

## Procedure completion and closure

A specialized procedure cannot be marked completed until all required configured checkpoints are completed with notes.

The Sprint 8 closure-readiness calculation now separately checks for missing required specialized-procedure checkpoints. This means a procedure decision alone cannot satisfy closure requirements.

## Audit coverage

The system now records successful sensitive events for:

- Case/report views
- Attachment downloads
- Overall report exports
- Case printing
- Assessments
- Assignments
- Classifications
- Procedure decisions and checkpoints
- Interventions
- Referrals
- Coordination and parent disclosures
- Follow-ups
- Closure review and closure
- Reopening
- Withdrawal request/decision
- Archive/unarchive
- Case-access grant/revocation
- Operational and de-identified report views

Audit timelines expose safe metadata and actor context only to authorized users.

## Reporting

### Operational report

Provides authorized aggregates for:

- Lifecycle stages
- Severity
- Confirmed/completed procedures
- Urgent alerts awaiting acknowledgment
- Referral status
- Active assignee workload
- Closure outcomes

### De-identified trend report

Provides:

- Category trends
- School-year trends
- Average time to assessment and closure
- Follow-up completion status
- Closure outcome trends

It does not return student names, LRNs, concern titles, descriptions, or case narratives.

## Frontend implementation

New components:

- `src/components/concerns/CaseGovernanceSection.jsx`
- `src/components/concerns/SpecializedOperationsDashboard.jsx`

Updated components/pages:

- `src/components/concerns/CounselorReviewPanel.jsx`
- `src/pages/Dashboard.jsx`

The counselor case panel now includes:

- Specialized staff access grants and revocation
- Role-approved scope display
- Specialized procedure checkpoints
- Case audit timeline

Specialized professional accounts receive a separate assigned-case dashboard instead of the student or full counselor dashboard. Administrator/school-head/records reporting views use aggregate outputs appropriate to their permissions.

## Tests

New integration suite:

- `server/tests/integration/governance.test.js`

Coverage includes:

- Administrator denial from automatic narrative access
- Adviser case and section isolation
- CPC assigned-case and procedure isolation
- Required specialized checkpoints before procedure completion
- Mental-health referral/follow-up scope isolation
- Denial from legacy full-report bypass
- Audit events for sensitive views, grants, and procedure changes
- De-identified trend report content

An older Sprint 5 due-soon test fixture was also changed from a fixed October 5, 2026 timestamp to a relative future timestamp so it remains deterministic after the calendar date changed.

## Verification results

- Focused governance/lifecycle regression: **3 files, 30 tests passed**
- Full backend regression suite: **16 files, 132 tests passed**
- Frontend production build: **passed, 1,788 modules transformed**
- Non-blocking build warning: the main JavaScript bundle is approximately 559 kB after minification

## Sprint 10 follow-through and deployment governance

- Production staff-account provisioning and identity verification
- School-approved final role roster and case-access approvers
- Production-like synthetic migration rehearsal and rollback/forward-fix documentation were delivered in Sprint 10.
- The role-based UAT checklist was delivered in Sprint 10; stakeholder execution and sign-off remain pending.
- Training and controlled-rollout procedures were delivered in Sprint 10; live deployment remains pending school approval.
- Final retention schedule and disposal execution policy
- External SMS, calendar, provider, or agency integrations

## Final Sprint 9 workflow

**Approved professional role → explicit case grant and section scopes → assigned specialized workspace → required procedure checkpoints and case actions → auditable review/disclosure/export → closure gate → authorized aggregate or de-identified reporting**

Software records and supports the school process; it does not replace professional judgment or guarantee legal compliance.
