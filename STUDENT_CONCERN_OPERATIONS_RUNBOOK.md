# Student Concern Lifecycle Operations Runbook

**Prepared:** October 5, 2026  
**Scope:** Migration, verification, pilot control, monitoring, incident response, and operator training  
**Production status:** Not deployed by this work; school approval and named owners are pending

## 1. Required owners before deployment

Assign named people and contact paths before scheduling a maintenance window.

| Responsibility | Required owner | Status |
| --- | --- | --- |
| Deployment and database recovery | Technical owner | Pending |
| Guidance workflow and urgent queue | Guidance lead | Pending |
| CPC/protection escalation | Protection lead | Pending |
| Privacy incident and disclosure review | Data Protection Officer | Pending |
| Records retention and archive authorization | Records owner | Pending |
| Service communications and user support | Support owner | Pending |

## 2. Pre-deployment gate

1. Obtain the signed UAT decision in `SPRINT_10_UAT_CHECKLIST.md`.
2. Confirm the production role roster, case-access approvers, escalation contacts, retention schedule, and emergency wording.
3. Confirm a maintenance window and user communication.
4. Set both rollout flags to `false` before the first production start:
   - `FEATURE_STUDENT_CONCERN_INTAKE=false`
   - `FEATURE_SPECIALIZED_WORKFLOW=false`
5. Create and validate a database backup and an upload-storage backup. Store them in an approved encrypted location; do not place backups in the repository.
6. Record database row counts and application version/commit.
7. Run `npm run release:verify` against a production-like copy. Run `npm run test:e2e` separately in the approved browser-test environment.

Example MySQL backup command for the authorized operator to adapt and run outside this repository:

```text
mysqldump --single-transaction --routines --triggers --host=<host> --user=<backup-user> --password <database> > <approved-encrypted-backup-path>
```

Never paste a production password into shell history, logs, tickets, or this document. Verify restoration on an isolated database before relying on a backup.

## 3. Migration rehearsal evidence

`npm --prefix server run migration:rehearse` creates a uniquely named temporary MySQL database, applies migrations 001–024, inserts synthetic legacy data, applies migrations 025–035, validates mappings and relationships, rolls back the latest batch, reapplies it, and removes the temporary database.

The rehearsal checks:

- preserved users, concerns, reports, status history, notifications, attachments, involved students, and school years;
- `general` to `general_legacy` review mapping;
- resolved-to-closed and deleted-to-archived compatibility;
- legacy follow-up backfill;
- orphan counts for the migrated relationships;
- rollback and forward reapplication.

The script is destructive only to its own validated, randomly suffixed rehearsal database. Do not point application traffic at that database.

## 4. Production migration procedure

1. Put the application in the approved maintenance state and verify the two rollout flags remain disabled.
2. Confirm the backup timestamp, checksum/location, restore-test result, and responsible operator.
3. Install the reviewed release dependencies.
4. From `server/`, run `npm run migrate:latest`.
5. Stop if a migration fails. Server startup now fails closed when migrations fail.
6. Run the post-migration checks below before enabling any workflow.
7. Record command output, row counts, migration list, operator, timestamps, and incident/approval references.

If startup reports `Migration table is already locked`, first verify that no server, migration, deployment, or rehearsal process is running. Only after confirming the lock is stale, run `npm --prefix server run migrate:unlock`, followed by `npm --prefix server run migrate:latest`. Never unlock while another migration may still be active.

## 5. Post-migration checks

- `/api/health` is healthy and reports both rollout flags as disabled.
- All migrations through 035 are recorded.
- Pre/post counts reconcile for users, concerns, reports, history, notifications, attachments, involved-student links, and school-year links.
- No unexpected foreign-key orphan exists.
- Every legacy category and status has the documented mapped value.
- The unresolved `general_legacy` review list is exported only to the authorized review owner.
- Sample legacy cases retain reports, history, attachments, participants, notifications, and school-year association.
- Student-safe detail omits internal notes and staff-only fields.
- Authorized attachment download works; direct/static URL access does not.
- Login, SSE session exchange, urgent acknowledgment, access grants, audit events, print/export, follow-up, closure, and reopening smoke tests pass.

## 6. Rollout sequence

1. Keep student intake and specialized workflow disabled while staff accounts, role scopes, and case grants are verified.
2. Enable `FEATURE_SPECIALIZED_WORKFLOW=true` for the approved staff pilot.
3. Execute the pilot scenarios and monitor errors, urgent alerts, overdue work, access denials, and audit events.
4. Obtain the documented pilot decision.
5. Enable `FEATURE_STUDENT_CONCERN_INTAKE=true` only after staff readiness and emergency coverage are confirmed.
6. Expand to all approved users only after the rollout owner signs off.

Feature changes require a controlled environment update and service restart. Confirm `/api/health` after each change.

## 7. Disable, rollback, and forward-fix

For an application defect, disable the affected flag first. This preserves submitted records while pausing new work.

For a migration incident:

- stop application writes;
- preserve logs and capture current counts;
- use `npm --prefix server run migrate:rollback` only when the release owner confirms that the affected batch is reversible and no accepted production records depend on it;
- restore the verified backup when rollback cannot safely reconstruct the prior state;
- prefer a reviewed forward-fix migration for irreversible category/status backfills; never hand-edit production rows without an approved, logged procedure;
- rerun post-migration checks before restoring traffic.

Do not delete audit evidence to conceal or simplify recovery.

## 8. Monitoring and incident response

Monitor at minimum:

- application and migration errors;
- urgent alerts awaiting acknowledgment;
- overdue assessments, assignments, referrals, and follow-ups;
- failed email/delivery states;
- repeated authentication failures and access denials;
- revoked/expired-grant access attempts;
- attachment authorization failures;
- report print/export events;
- unexpected growth or absence of audit events;
- database capacity and backup success.

For a suspected confidentiality or integrity incident:

1. Preserve evidence and record time, reporter, affected accounts/cases, and observed behavior.
2. Disable the narrow affected feature or revoke access; do not broadly delete records.
3. Notify the technical owner and Data Protection Officer through the approved channel.
4. Protect immediate student safety through the school's offline/emergency procedure.
5. Determine containment, notification, recovery, and regulatory steps with authorized school officials.
6. Document restoration checks and the decision to resume service.

## 9. Operator quick guides

### Student intake

- Read the privacy and emergency notice.
- Select the best matching category and provide factual details.
- Answer safety questions accurately; the portal is not an emergency service.
- Submit only relevant evidence and review student-safe status updates.
- Request correction or withdrawal rather than attempting to hide an active institutional case.

### Counselor triage and assessment

- Review the urgent queue first and acknowledge alerts promptly.
- Confirm intake facts, record structured assessment, severity rationale, protective factors, confidentiality, and deadline.
- Assign an owner and only the minimum necessary case access.
- Apply the required classification/procedure checklist before disposition.

### High-Risk handling

- Follow the school-approved emergency procedure and professional judgment.
- Record acknowledgment, immediate safeguards, authorized escalation, handoff, and next check.
- Do not rely on portal notifications as the only emergency contact method.

### CPC and specialized roles

- Work only from explicitly granted cases and scoped queues.
- Record required checkpoints, protective actions, monitoring, and outcome.
- Do not copy case narratives into unsecured messages or local files.

### Referral and coordination

- Record why contact/referral is appropriate, authority/consent basis, minimum disclosure, destination, urgency, handoff, acceptance, result, and next action.
- Verify recipient identity before disclosure.

### Follow-up and closure

- Set an owner and due date for every required follow-up.
- Record encounters, remaining risk, outcome, and next date.
- Complete closure prerequisites, residual-risk review, student-safe summary, outcome, and aftercare.
- Reopen only with an authorized reason; archive only under the approved records policy.

### Privacy, access, and export

- Grant the least access for the shortest justified period.
- Revoke grants when work ends or responsibility changes.
- Use authenticated downloads and approved devices/storage.
- Print/export only when necessary, verify the audience, and handle the output as a sensitive record.
- Review audit events during access, disclosure, and incident investigations.

## 10. Handoff records

Attach or link the approved change ticket, UAT sign-off, backup/restore evidence, migration output, verification results, role roster, incident contacts, pilot decision, and production approval. Until those records exist, the release is technically prepared but not authorized for production.
