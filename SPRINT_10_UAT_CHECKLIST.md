# Sprint 10 User Acceptance Testing Checklist

**Prepared:** October 5, 2026  
**Environment:** Non-production environment with synthetic records only  
**Approval status:** Pending school stakeholder execution and sign-off

This checklist is the formal handoff for user acceptance testing. Automated tests do not replace school approval, professional-procedure review, privacy review, or production authorization.

## Automated pre-UAT evidence

The engineering release gate completed successfully before stakeholder execution:

- Migration rehearsal: **passed** — all 35 migrations applied, synthetic legacy counts preserved, zero checked relationship orphans, rollback/reapply passed.
- Backend regression: **passed** — 17 test files, 140 tests.
- Browser lifecycle regression: **passed** — 10 Playwright scenarios covering registration, approval, concern submission, counselor review, reporting, coordination workspace, and print preview.
- Production frontend build: **passed** — 1,799 modules transformed.

These results are evidence that the checked-in build is testable. They do not replace the role-based UAT scenarios below or authorize production use.

## Participants and sign-off

| Role | Named participant | Date | Result | Signature/approval reference |
| --- | --- | --- | --- | --- |
| Guidance counselor | Pending | Pending | Not run | Pending |
| Administrator/records representative | Pending | Pending | Not run | Pending |
| CPC/protection representative | Pending | Pending | Not run | Pending |
| Adviser representative | Pending | Pending | Not run | Pending |
| Mental-health/Care Center representative | Pending | Pending | Not run | Pending |
| Student usability tester | Pending | Pending | Not run | Pending |
| Data Protection Officer/privacy representative | Pending | Pending | Not run | Pending |

## Test-data rules

- Use invented names, LRNs, narratives, attachments, contact details, and provider information.
- Do not copy real student cases into screenshots, training materials, or shared test accounts.
- Give each tester a separate account with only the role and case grants needed for the scenario.
- Remove or archive synthetic records after sign-off according to the test-data procedure.

## Acceptance scenarios

Record each result as `Pass`, `Fail`, or `Blocked`, with an evidence reference and defect ID when applicable.

| ID | Scenario | Expected result | Owner | Result/evidence |
| --- | --- | --- | --- | --- |
| UAT-01 | Student reads privacy/emergency notice, registers, and submits proof | Registration remains pending until authorized approval | Student + administrator | Pending |
| UAT-02 | Counselor approves a complete registration for the active school year | Student can log in; validation history is retained | Guidance counselor | Pending |
| UAT-03 | Student submits each grouped/canonical category and `Other` detail | Category metadata is correct and the student receives a safe confirmation | Student | Pending |
| UAT-04 | Student answers an immediate-risk question affirmatively | Urgent guidance appears and an authorized urgent alert is created | Student + guidance counselor | Pending |
| UAT-05 | Counselor acknowledges an urgent alert and completes triage | Acknowledgment, assessment, severity, rationale, and deadlines are auditable | Guidance counselor | Pending |
| UAT-06 | Counselor assigns a standard case | Current owner and assignment history update correctly | Guidance counselor | Pending |
| UAT-07 | CPC member receives an explicit grant to a child-protection case | CPC sees only the granted case and applicable procedure workspace | CPC representative | Pending |
| UAT-08 | Adviser receives a minimum-necessary coordination grant | Adviser cannot see internal counselor or unrelated case data | Adviser | Pending |
| UAT-09 | Mental-health representative receives and updates a referral | Acceptance, status, minimum-necessary outcome, and aftercare are recorded | Mental-health representative | Pending |
| UAT-10 | Counselor records intervention and coordination decisions | Owner, dates, disclosure scope, outcomes, and history are retained | Guidance counselor | Pending |
| UAT-11 | Counselor schedules, completes, and reschedules follow-up | Due/overdue queues and next-action dates update correctly | Guidance counselor | Pending |
| UAT-12 | Counselor attempts closure with incomplete requirements | Closure is blocked with actionable validation messages | Guidance counselor | Pending |
| UAT-13 | Authorized closer completes closure, reopens with reason, then re-closes | Closure and reopening history is preserved | Guidance counselor | Pending |
| UAT-14 | Student requests withdrawal while active work exists | Request is recorded without hiding the institutional case | Student + counselor | Pending |
| UAT-15 | Records owner archives an eligible closed case | Lifecycle status remains distinct from record archive state | Records representative | Pending |
| UAT-16 | Unauthorized user guesses a concern or attachment ID | Access is denied without leaking record details | Privacy representative | Pending |
| UAT-17 | User's case grant expires or is revoked | Access ends immediately and the event is auditable | Privacy representative | Pending |
| UAT-18 | Student opens their concern detail | Only student-safe fields and updates are visible | Student | Pending |
| UAT-19 | Authorized staff prints/exports a report | Output is escaped, minimized, labeled, and audit-recorded | Privacy representative | Pending |
| UAT-20 | Staff reviews notifications and email delivery state | Messages omit sensitive narratives and failures are visible to staff | Guidance counselor | Pending |
| UAT-21 | Administrator reviews school-year and aggregate reports | Counts reconcile and de-identified views contain no direct identifiers | Administrator | Pending |
| UAT-22 | Feature flags are disabled and re-enabled in a rehearsal | Intake and specialized workflows pause independently without data loss | Technical owner | Pending |

## Accessibility and usability observations

- Keyboard navigation and focus order:
- Labels, instructions, error recovery, and required-field clarity:
- Mobile/tablet layout:
- Student language clarity and non-stigmatizing wording:
- Staff queue clarity and workload visibility:
- Emergency instruction clarity:

## Defect and decision log

| ID | Severity | Scenario | Description | Owner | Resolution/status |
| --- | --- | --- | --- | --- | --- |
| Pending | Pending | Pending | No stakeholder UAT has been executed yet | Pending | Pending |

## Exit decision

Production approval requires all critical and high-severity defects to be resolved or formally accepted, role/access boundaries to be approved, privacy review to be complete, incident ownership to be assigned, and every required participant above to record a decision.

**Decision:** Pending  
**Approved pilot scope:** Pending  
**Approved production date:** Pending  
**Approver references:** Pending
