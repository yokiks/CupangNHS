# Sprint 10 Implementation Report

**Sprint:** Migration rehearsal, UAT, training, and controlled rollout  
**Completed:** October 5, 2026  
**Engineering status:** Implemented and automated verification passed  
**Governance status:** Stakeholder UAT, named production ownership, and live rollout remain pending

## Outcome

Sprint 10 delivers the technical release gate and operational handoff for the Student Concern lifecycle. It proves the migration and application behavior against isolated synthetic data, adds focused release-security checks, updates the browser journey to the current registration and approval workflow, provides independent rollout controls, and supplies the UAT and operations material needed for school review.

No production database was migrated, no real student case was used for UAT, and no production rollout or stakeholder approval is claimed.

## Delivered changes

### Migration rehearsal

Added `server/scripts/rehearseLifecycleMigration.js` and the server command:

```text
npm --prefix server run migration:rehearse
```

The script:

1. creates a uniquely named temporary MySQL database;
2. applies legacy migrations 001–024;
3. inserts synthetic legacy users, concerns, reports, status history, notifications, attachment metadata, involved-student links, and a school year;
4. applies migrations 025–035;
5. verifies preserved counts, legacy category/status mapping, follow-up backfill, relationship integrity, and the `general_legacy` review list;
6. rolls back the latest migration batch and verifies preservation;
7. reapplies the migrations and verifies the resulting counts; and
8. drops only the validated temporary rehearsal database in cleanup.

The rehearsal exposed three foreign-key rollback-order defects. Their `down` migrations now remove constraints before the associated index or column:

- `server/migrations/027_link_concerns_to_categories.js`
- `server/migrations/029_create_urgent_alerts.js`
- `server/migrations/033_create_case_disposition.js`

### Fail-closed startup and rollout controls

- Server startup now stops when migrations fail instead of continuing with a potentially incompatible schema.
- Added `FEATURE_STUDENT_CONCERN_INTAKE`, enabled by default for backward compatibility.
- Added `FEATURE_SPECIALIZED_WORKFLOW`, enabled by default for backward compatibility.
- Student intake can be paused independently with a safe Guidance Office message.
- Specialized governance endpoints can be paused independently.
- `/api/health` reports the effective rollout-feature state.
- `server/.env.example` documents required production configuration using placeholders only.

### Security and privacy regression

Added `server/tests/integration/release-readiness.test.js`, covering:

- health and independent feature-disable behavior;
- expired and revoked case-access denial;
- minimization of counselor and involved-student notifications;
- audit metadata that omits case narratives;
- print/export audit evidence;
- cross-student identifier enumeration denial; and
- guessed attachment identifier denial.

New-concern and involved-student notifications no longer disclose a concern title to recipients who only need an alert that authorized review or a status update exists.

### Browser regression

Updated `tests/e2e/concern-flow.spec.js` to follow the current application:

- privacy notice acknowledgment;
- valid Gmail, LRN, grade/section, parent, and enrollment-proof data;
- pending registration state;
- counselor login without a role selector;
- active-school-year creation when required;
- counselor registration approval;
- current report-save and parent-coordination labels; and
- the existing submission, status, reporting, and print workflow.

### Release command

Added the root command:

```text
npm run release:verify
```

It runs the isolated migration rehearsal, full backend regression suite, and production frontend build. The Playwright suite remains a separate command because it starts browser and application servers:

```text
npm run test:e2e
```

### UAT, training, and operations

- `SPRINT_10_UAT_CHECKLIST.md` provides synthetic role-based scenarios, evidence fields, defect tracking, and an explicit pending sign-off gate.
- `STUDENT_CONCERN_OPERATIONS_RUNBOOK.md` provides owner assignment, backup/restore expectations, migration and post-migration checks, pilot sequencing, feature disablement, rollback/forward-fix guidance, monitoring, incident response, and role-specific quick guides.
- Production UAT and deployment are deliberately not marked complete.

## Verification evidence

### Migration rehearsal

- Status: passed
- Migrations applied: 35
- Synthetic legacy counts preserved:
  - users: 3
  - concerns: 3
  - reports: 1
  - status-history rows: 3
  - notifications: 3
  - attachments: 1
  - involved-student links: 1
  - school years: 1
- Checked relationship orphans: 0
- Legacy `general` review rows: 1
- Rollback and re-migration: passed
- Temporary rehearsal database: removed by cleanup

### Automated suites

- Focused notification regression: 1 file, 15 tests passed
- Full backend regression: 17 files, 140 tests passed
- Playwright end-to-end lifecycle: 10 tests passed
- Frontend production build: passed, 1,799 modules transformed
- Diff whitespace validation: passed

The production build retains a non-blocking warning that the main minified JavaScript bundle is approximately 559 kB. Browser compatibility metadata is also reported as stale; neither warning caused a build or test failure.

## Acceptance status

| Acceptance criterion | Status |
| --- | --- |
| No unexplained data loss or checked relationship breakage in rehearsal | Passed on isolated synthetic rehearsal |
| Critical/high-priority automated tests | Passed |
| UAT stakeholders approve workflows and access boundaries | Pending stakeholder execution |
| Training and operating procedures available | Delivered |
| Production monitoring and incident ownership assigned | Pending school assignment |

## Remaining deployment actions

1. Approve the final role roster, case-access approvers, emergency wording, retention schedule, and incident contacts.
2. Execute and sign `SPRINT_10_UAT_CHECKLIST.md` using synthetic data.
3. Create and restore-test approved production database and upload backups.
4. Run the release gate against a production-like copy in the deployment environment.
5. Deploy during an approved maintenance window with both feature flags disabled.
6. Complete post-migration reconciliation and smoke tests.
7. Enable the staff specialized-workflow pilot, monitor, and obtain pilot approval.
8. Enable student intake only after staff readiness and emergency coverage are confirmed.

## Final release boundary

The checked-in system and release artifacts are ready for school-controlled UAT and deployment preparation. Production authorization remains a human governance decision; the software does not replace safeguarding procedures, qualified professional judgment, privacy review, or emergency services.
