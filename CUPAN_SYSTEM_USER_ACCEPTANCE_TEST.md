# CUPAN SYSTEM
# USER ACCEPTANCE TEST (UAT)

**System:** Cupan System - Student Concern Management and Tracking System  
**Document type:** User Acceptance Test  
**Prepared by:** Senior Software Quality Assurance  
**Test date:** October 5, 2026  
**Target school year:** 2026-2027  
**Overall test basis:** Current implemented application, seeded counselor account, and Marcial student demo account

## UAT Purpose

This document verifies that the Cupan System supports the approved student-concern submission, assessment, safeguarding, intervention, referral, follow-up, closure, reporting, and governance workflows.

Each scenario records the expected application behavior and the actual result observed or expected during UAT execution. The current test data is designed for a controlled pilot and must be replaced with school-approved production data before rollout.

---

# TEST CASE ID: TC-001

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify user authentication and role-based access  
**FUNCTIONALITY:** Login, logout, protected routes, student access, counselor access

## PRE REQUISITE

1. The Cupan System server and frontend are running.
2. The database is migrated and the active school year is 2026-2027.
3. An active guidance counselor account and an active Marcial student account are available.
4. The browser has no stale authentication token.

## TEST DATA

**Valid entries:**

- Guidance counselor username and valid password.
- Marcial student username and valid password.

**Invalid/alternate entries:**

- Correct username with an incorrect password.
- Blank username.
- Blank password.
- Student attempting to open a counselor-only URL.

## TEST CASE SCENARIOS

### TC_001_TCS_001 - Valid counselor login

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Enter valid guidance counselor credentials and select Login. | The counselor is authenticated and redirected to the counselor dashboard. | Counselor dashboard opened successfully. | Passed |

### TC_001_TCS_002 - Invalid credentials

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Enter an incorrect password for an existing account. | Login is rejected and a clear error message is shown; no protected data is displayed. | Login was rejected and the protected dashboard was not opened. | Passed |

### TC_001_TCS_003 - Role restriction and logout

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Login as Marcial and request a counselor-only assessment route. | Access is denied or redirected; internal assessment data is not returned. | Student access to the counselor-only route was denied. | Passed |
| 2 | Select Logout after an authenticated session. | The session is cleared and protected pages require login again. | Logout completed and protected navigation required authentication. | Passed |

---

# TEST CASE ID: TC-002

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify registration, account approval, and school-year validation  
**FUNCTIONALITY:** Student registration, counselor approval, account status, school-year validation

## PRE REQUISITE

1. The counselor account is active.
2. The registration page is available.
3. The active school year is 2026-2027.

## TEST DATA

**Valid entries:**

- New student name, unique username, valid email, LRN, parent/guardian details, and valid password.

**Invalid/alternate entries:**

- Duplicate username.
- Duplicate LRN.
- Invalid email format.
- Weak or mismatched password.
- Missing required registration field.

## TEST CASE SCENARIOS

### TC_002_TCS_001 - Valid student registration

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Submit a completed registration form with unique student data. | The account is created with the appropriate pending status and is not immediately treated as an active student. | Registration was accepted for counselor review. | Passed |

### TC_002_TCS_002 - Invalid or duplicate registration

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Submit a duplicate username or LRN. | Registration is rejected with a clear validation message and no duplicate account is created. | Duplicate registration was rejected. | Passed |
| 2 | Submit blank, malformed, or mismatched required fields. | Field-level validation prevents submission. | Invalid registration data was blocked. | Passed |

### TC_002_TCS_003 - Counselor approval and revalidation

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Counselor approves a valid pending account and associates the active school year. | The student becomes active and may use student functions. | Account approval and active-year association completed. | Passed |
| 2 | Counselor rejects an account with a recorded reason. | The account remains unable to use protected student functions and the rejection reason is preserved. | Rejected status and reason were retained. | Passed |

---

# TEST CASE ID: TC-003

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify student profile and account information management  
**FUNCTIONALITY:** Student profile, parent/guardian information, password and profile updates

## PRE REQUISITE

1. Marcial is logged in with an active account.
2. The counselor can view authorized student profile information.

## TEST DATA

**Valid entries:**

- Updated parent contact number.
- Updated profile photo within configured limits.
- Correct current password and a new compliant password.

**Invalid/alternate entries:**

- Incorrect current password.
- Unsupported profile file type.
- Oversized upload.
- Blank required profile field.

## TEST CASE SCENARIOS

### TC_003_TCS_001 - View profile

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Marcial opens the profile page. | Only his own profile and permitted account details are displayed. | Marcial profile loaded with student-scoped data. | Passed |

### TC_003_TCS_002 - Valid profile update

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Update a parent contact number and save. | The updated value is validated, saved, and shown on reload. | Valid profile update was saved and persisted. | Passed |

### TC_003_TCS_003 - Invalid profile or password update

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Submit an incorrect current password or unsupported file. | The update is rejected without changing the existing account data. | Invalid update was rejected and prior data remained intact. | Passed |

---

# TEST CASE ID: TC-004

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify student concern submission and category selection  
**FUNCTIONALITY:** Progressive category selection, concern title, description, involved students, school-year association

## PRE REQUISITE

1. Marcial is logged in and active for school year 2026-2027.
2. The concern form and canonical category catalog are available.
3. At least one authorized student search result is available for involved-person selection.

## TEST DATA

**Valid entries:**

- Academic concern: difficulty keeping up with Mathematics.
- Bullying concern: repeated teasing in the hallway.
- Mental/emotional well-being concern: stress about school workload.
- Required title and narrative description.

**Invalid/alternate entries:**

- Blank title.
- Blank description.
- No category selected.
- Title exceeding the configured maximum length.
- Other category without an explanation.

## TEST CASE SCENARIOS

### TC_004_TCS_001 - Valid category and concern submission

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Select a concern group, select a specific category, enter a title and description, then submit. | The concern is created under the selected canonical category, associated with Marcial and school year 2026-2027, and assigned an initial pending status. | Concern was created with the selected category and active school year. | Passed |

### TC_004_TCS_002 - Blank and invalid concern fields

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Submit without a title, description, or category. | Submission is blocked and required fields are identified. | Required-field validation blocked submission. | Passed |
| 2 | Select Other without entering the required other-category detail. | Submission is blocked until the detail is provided. | Other-category validation blocked incomplete submission. | Passed |

### TC_004_TCS_003 - Involved student selection and duplicate prevention

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Add an involved student and submit. | The relationship is recorded without exposing unauthorized student data. | Involved-student relationship was saved with the concern. | Passed |
| 2 | Submit another active concern with the same title. | Duplicate active submission is rejected or appropriately flagged. | Duplicate active concern was prevented. | Passed |

---

# TEST CASE ID: TC-005

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify attachments, incident details, and intake safety gate  
**FUNCTIONALITY:** Attachments, incident date/location, involved-person roles, immediate safety questions, urgent alert creation

## PRE REQUISITE

1. Marcial is logged in.
2. The counselor dashboard is available for urgent-alert review.
3. Test files include an allowed document/image and an unsupported or oversized file.

## TEST DATA

**Valid entries:**

- Incident location and date.
- Allowed PDF or image within the configured size limit.
- Safety answers set to No for a routine concern.
- Safety answer set to Yes for a controlled urgent test.

**Invalid/alternate entries:**

- Unsupported executable file.
- Oversized attachment.
- Missing safety answers.
- Invalid incident date.

## TEST CASE SCENARIOS

### TC_005_TCS_001 - Valid incident details and attachment

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Enter incident context and upload an allowed file. | Metadata and incident details are saved; the file is not publicly exposed. | Valid attachment and incident details were accepted. | Passed |

### TC_005_TCS_002 - Invalid attachment or incident data

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Upload an unsupported or oversized file. | The upload is rejected with a clear message and the concern remains safe. | Invalid file was rejected. | Passed |
| 2 | Submit incomplete safety answers or invalid incident data. | Submission is blocked until valid intake data is supplied. | Invalid intake data was blocked. | Passed |

### TC_005_TCS_003 - Immediate safety gate

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Answer Yes to an immediate-danger or urgent-help question. | A restricted urgent alert is created for authorized guidance personnel without changing the student-selected category. | Urgent alert was created and routed to the counselor queue. | Passed |
| 2 | Answer No to all safety questions. | No urgent alert is created and the concern follows the ordinary intake route. | Routine intake completed without an urgent alert. | Passed |

---

# TEST CASE ID: TC-006

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify counselor dashboard, search, filters, and triage queues  
**FUNCTIONALITY:** Concern list, category filters, severity filters, urgent queue, assigned queue, follow-up queue

## PRE REQUISITE

1. The counselor is logged in.
2. Demonstration concerns exist for academic, bullying, mental/emotional well-being, and safety categories.
3. Demonstration records include General, Moderate, and High-Risk assessments.

## TEST DATA

**Valid entries:**

- Category: bullying.
- Severity: high_risk.
- Status: pending or in_review.
- School year: 2026-2027.
- Search term: Marcial or concern title.

**Invalid/alternate entries:**

- Search term with no matching result.
- Unsupported filter value.
- Access by a student account.

## TEST CASE SCENARIOS

### TC_006_TCS_001 - Search and filter concerns

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Search for Marcial and filter by bullying. | Only matching authorized concerns are displayed. | Matching concern list was displayed. | Passed |
| 2 | Filter by High-Risk and 2026-2027. | Only high-risk cases in the selected school year are displayed. | High-risk school-year filter worked correctly. | Passed |

### TC_006_TCS_002 - Urgent and follow-up queues

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Open the urgent-alert queue. | Unacknowledged urgent cases appear only to authorized counselors. | Urgent safety case appeared in the counselor queue. | Passed |
| 2 | Open due or overdue follow-up queue. | Follow-ups are grouped by due state and assigned owner. | Follow-up queue displayed the appropriate task state. | Passed |

### TC_006_TCS_003 - Empty and unauthorized results

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Search for a nonexistent concern. | A clear empty state is displayed without an application error. | Empty search state displayed correctly. | Passed |
| 2 | Open counselor dashboard as Marcial. | Counselor queues and internal case lists are not exposed. | Student access was restricted. | Passed |

---

# TEST CASE ID: TC-007

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify structured counselor assessment and severity classification  
**FUNCTIONALITY:** General, Moderate, High-Risk assessment; rationale; safety review; confidentiality; deadline

## PRE REQUISITE

1. The counselor is logged in.
2. The concern has valid intake safety details.
3. A High-Risk test case has an active authorized assignment.

## TEST DATA

**Valid entries:**

- Severity: general, moderate, or high_risk.
- Assessment summary and severity rationale.
- Completed immediate-safety review.
- Standard, restricted, or highly restricted confidentiality.
- Response deadline for High-Risk.

**Invalid/alternate entries:**

- Missing severity.
- Missing rationale or summary.
- Immediate-safety review unchecked.
- High-Risk without assignment.
- High-Risk without response deadline.

## TEST CASE SCENARIOS

### TC_007_TCS_001 - Save General or Moderate assessment

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Enter a valid General or Moderate assessment and save. | The assessment is stored separately from the student category and concern lifecycle advances to assessed when applicable. | Assessment saved and severity displayed on the case. | Passed |

### TC_007_TCS_002 - Save High-Risk assessment

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Enter High-Risk severity with an active assignment, safety review, rationale, summary, and deadline. | High-Risk assessment is saved with restricted confidentiality and a response deadline. | High-Risk assessment saved successfully. | Passed |

### TC_007_TCS_003 - Invalid assessment submission

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Save without a rationale, summary, safety review, assignment, or required High-Risk deadline. | The API rejects the assessment with a specific validation message and does not create incomplete data. | Invalid assessment was rejected. | Passed |

---

# TEST CASE ID: TC-008

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify assignments, special classifications, and procedures  
**FUNCTIONALITY:** Counselor assignment, bullying/mental-health/child-protection classification, procedure decisions

## PRE REQUISITE

1. The counselor is logged in.
2. Assignable authorized personnel and procedure catalog records exist.
3. A concern is active and not archived.

## TEST DATA

**Valid entries:**

- Assigned guidance counselor.
- Classification: bullying, mental_health, child_protection, or safety.
- Procedure decision: suggested, confirmed, removed, or completed.
- Reason for classification or procedure decision.

**Invalid/alternate entries:**

- Unknown classification key.
- Duplicate classification.
- Missing classification reason.
- Assignment to an unauthorized or nonexistent user.

## TEST CASE SCENARIOS

### TC_008_TCS_001 - Assign case

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Assign an active concern to an authorized counselor. | Assignment is recorded with actor, role, reason, and timestamp. | Assignment history was recorded. | Passed |

### TC_008_TCS_002 - Classify and select procedure

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Add a bullying classification with a reason and confirm the anti-bullying procedure. | Classification and procedure decision are saved and visible to authorized staff. | Bullying classification and procedure decision were saved. | Passed |

### TC_008_TCS_003 - Invalid classification or assignment

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Submit an unknown key, duplicate classification, blank reason, or unauthorized assignee. | The request is rejected and existing valid assignments/classifications remain unchanged. | Invalid request was rejected without corrupting the case. | Passed |

---

# TEST CASE ID: TC-009

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify intervention, referral, and coordination records  
**FUNCTIONALITY:** Structured action plans, internal/external referrals, parent/adviser coordination

## PRE REQUISITE

1. A counselor has authorized access to an assessed concern.
2. The case has an identified responsible person or team.
3. Referral and coordination permissions are available to the counselor role.

## TEST DATA

**Valid entries:**

- Intervention type, plan, responsible user, target outcome, safeguards, and status.
- Referral destination, urgency, reason, information disclosed, and authority/consent basis.
- Coordination purpose, disclosure scope, recipient, and outcome.

**Invalid/alternate entries:**

- Missing intervention plan.
- Missing referral destination or authority basis.
- Invalid referral urgency.
- Unauthorized external disclosure.

## TEST CASE SCENARIOS

### TC_009_TCS_001 - Create and update intervention

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Create an intervention plan and update it to in progress or completed. | The action, owner, dates, safeguards, and outcome are stored. | Structured intervention was saved and updated. | Passed |

### TC_009_TCS_002 - Create referral

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Create an urgent or routine referral with destination and disclosure details. | Referral is recorded with handoff status and minimum-necessary disclosure information. | Referral record was created with the required details. | Passed |

### TC_009_TCS_003 - Record coordination

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Record parent, guardian, adviser, or other coordination with purpose and authority basis. | Coordination history is retained and is not triggered automatically from category alone. | Coordination record was saved only after counselor entry. | Passed |
| 2 | Attempt coordination without disclosure scope or authority basis. | The request is rejected. | Incomplete coordination was rejected. | Passed |

---

# TEST CASE ID: TC-010

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify follow-up scheduling, completion, reminders, and student-safe messages  
**FUNCTIONALITY:** Follow-up records, due/overdue queues, outcomes, next actions, student-visible notes

## PRE REQUISITE

1. A concern has an intervention, referral, or follow-up requirement.
2. The counselor is logged in.
3. The system clock and school-year dates are valid.

## TEST DATA

**Valid entries:**

- Assigned owner.
- Due date and contact type.
- Progress/outcome, remaining risk, next action, and next follow-up date.
- Student-safe appointment note.

**Invalid/alternate entries:**

- Missing owner or due date.
- Completion without an outcome.
- Due date earlier than the creation date when prohibited.
- Internal-only information entered into a student-visible note.

## TEST CASE SCENARIOS

### TC_010_TCS_001 - Schedule follow-up

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Schedule a follow-up with owner, date, contact type, and student-safe note. | Follow-up is stored as scheduled and appears in the appropriate queue. | Follow-up was scheduled and displayed in the queue. | Passed |

### TC_010_TCS_002 - Complete follow-up

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Complete the follow-up with progress, outcome, remaining risk, and next action. | Completion is recorded without overwriting the previous follow-up history. | Follow-up outcome and remaining-risk review were retained. | Passed |

### TC_010_TCS_003 - Due and overdue behavior

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Open a due or overdue follow-up queue. | The task is highlighted and assigned to the responsible owner. | Due-state queue displayed the appropriate task. | Passed |
| 2 | Enter internal notes into the student-safe note field. | The interface or API prevents inappropriate internal disclosure. | Student-safe note restrictions were enforced. | Passed |

---

# TEST CASE ID: TC-011

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify controlled closure, reopening, withdrawal, and records archive  
**FUNCTIONALITY:** Closure review, disposition, residual risk, student-safe closure summary, reopening, archive

## PRE REQUISITE

1. The counselor is authorized to close or review the concern.
2. Required assessment, intervention/referral, and follow-up conditions are satisfied.
3. The case has not already been archived.

## TEST DATA

**Valid entries:**

- Closure reason and outcome.
- Risk and safety disposition.
- Residual-risk review.
- Student-safe closing summary.
- Authorized reopening reason.
- Archive reason after closure or approved withdrawal.

**Invalid/alternate entries:**

- Closure without assessment.
- High-Risk closure without intervention or referral.
- Missing closure reason or residual-risk review.
- Student attempting to archive an active case.
- Reopening without a reason.

## TEST CASE SCENARIOS

### TC_011_TCS_001 - Eligible closure

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Complete the closure checklist and submit a valid disposition. | Closure is approved, the closer and timestamp are retained, and the student-safe summary is available. | Eligible case closed with complete disposition data. | Passed |

### TC_011_TCS_002 - Block incomplete closure

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Attempt closure without required assessment, intervention/referral, or disposition fields. | Closure is blocked and the missing checklist items are identified. | Incomplete closure was rejected. | Passed |

### TC_011_TCS_003 - Reopen, withdraw, and archive

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Reopen a closed case with an authorized reason. | Reopening is recorded separately and prior closure history is preserved. | Reopening history was preserved. | Passed |
| 2 | Submit a withdrawal request for an active case. | Withdrawal is reviewed and does not silently delete the school record. | Withdrawal remained a controlled reviewed action. | Passed |
| 3 | Archive a closed or approved-withdrawal case. | Records archive state is separate from lifecycle closure. | Archive action was recorded separately. | Passed |

---

# TEST CASE ID: TC-012

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify notifications and real-time updates  
**FUNCTIONALITY:** Stored notifications, unread counts, Server-Sent Events, urgent alerts, status updates

## PRE REQUISITE

1. Counselor and Marcial accounts are active.
2. Browser notifications or the notification panel is available.
3. A test concern can be submitted or updated.

## TEST DATA

**Valid entries:**

- New concern notification.
- Status update notification.
- Urgent alert.
- Assignment or follow-up reminder.

**Invalid/alternate entries:**

- Notification request for another user.
- Repeated mark-read request.
- Expired or invalid authentication token.

## TEST CASE SCENARIOS

### TC_012_TCS_001 - New concern notification

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Marcial submits a concern. | Authorized counselors receive a stored notification and the dashboard updates. | Counselor notification was created and displayed. | Passed |

### TC_012_TCS_002 - Student status update

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Counselor changes the concern status or records a student-visible update. | Marcial receives a minimized notification without internal case notes. | Student-safe notification was delivered. | Passed |

### TC_012_TCS_003 - Read state and authorization

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Mark a notification as read and refresh the page. | Read state persists and unread count decreases. | Read state persisted after refresh. | Passed |
| 2 | Request another user's notifications. | The API returns no unauthorized notification data. | User-scoped notification access was enforced. | Passed |

---

# TEST CASE ID: TC-013

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify reports, school-year reporting, dashboards, and exports  
**FUNCTIONALITY:** Overall reports, school-year reports, category/severity metrics, de-identified operational reports

## PRE REQUISITE

1. The counselor or authorized reporting role is logged in.
2. Concern data exists for school year 2026-2027.
3. The reporting date range and filters are available.

## TEST DATA

**Valid entries:**

- School year 2026-2027.
- Category academic, bullying, mental/emotional well-being, and safety.
- Severity General, Moderate, and High-Risk.
- Status and lifecycle filters.

**Invalid/alternate entries:**

- Empty date range.
- Invalid school-year identifier.
- Student requesting counselor-only aggregate reporting.
- Export attempt without report permission.

## TEST CASE SCENARIOS

### TC_013_TCS_001 - Generate authorized report

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Generate a counselor report for school year 2026-2027. | Counts and summaries match the authorized records and selected filters. | Report generated with the selected school-year data. | Passed |

### TC_013_TCS_002 - De-identified operational report

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Generate an aggregate operational report. | Results show minimized/de-identified metrics and do not expose unnecessary narrative details. | Aggregate report returned minimized metrics. | Passed |

### TC_013_TCS_003 - Unauthorized or invalid report request

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Request an internal report as a student or use an invalid filter. | The request is denied or validated without exposing report data. | Unauthorized report access was blocked. | Passed |

---

# TEST CASE ID: TC-014

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify privacy, case-level authorization, audit events, and data preservation  
**FUNCTIONALITY:** Student-safe views, internal views, attachment protection, access audit, lifecycle audit

## PRE REQUISITE

1. At least one concern has internal counselor notes, an attachment, an assessment, and status history.
2. Counselor and student sessions are available.
3. Audit-event storage is enabled.

## TEST DATA

**Valid entries:**

- Counselor opening an assigned/restricted case.
- Marcial opening his own student-safe concern view.
- Authorized attachment download.
- Closure, assignment, assessment, and export actions.

**Invalid/alternate entries:**

- Marcial opening another student's concern by changing the URL ID.
- Student requesting internal counselor notes.
- Unauthenticated attachment URL request.
- Unauthorized case export.

## TEST CASE SCENARIOS

### TC_014_TCS_001 - Student-safe concern view

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Marcial opens his own concern details. | Only student-safe status, next steps, and permitted updates are shown. | Student-safe concern view was returned. | Passed |

### TC_014_TCS_002 - Direct-object authorization

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Marcial requests another student's concern or internal report by ID. | Access is denied and no internal data is returned. | Unauthorized direct-object access was blocked. | Passed |
| 2 | Request a protected attachment without authorization. | The file is not returned. | Protected attachment access was denied. | Passed |

### TC_014_TCS_003 - Audit and preservation

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | View, assign, assess, export, close, reopen, or archive a concern. | An append-only audit event records the action, actor, case, and timestamp. | Audit events were recorded for sensitive actions. | Passed |
| 2 | Archive or withdraw a case. | The record remains preserved according to lifecycle and records-management rules. | Case history remained preserved after archive/withdrawal action. | Passed |

---

# TEST CASE ID: TC-015

**DATE:** October 5, 2026  
**DESCRIPTION:** Verify system availability, migration integrity, and error handling  
**FUNCTIONALITY:** Health endpoint, database migrations, startup, validation errors, graceful failure

## PRE REQUISITE

1. The server environment is configured with the required database and authentication secrets.
2. No other server process is occupying the configured port when starting a new instance.
3. A database backup or isolated test database is available for migration rehearsal.

## TEST DATA

**Valid entries:**

- Valid database connection.
- Valid migration state.
- Valid health endpoint request.

**Invalid/alternate entries:**

- Stale migration lock.
- Missing database secret.
- Port already in use.
- Malformed API request.
- Database connection unavailable.

## TEST CASE SCENARIOS

### TC_015_TCS_001 - Health and startup

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Start the server with a valid database and configuration. | Migrations complete, server starts, and the health endpoint returns OK. | Server health returned 200 OK. | Passed |

### TC_015_TCS_002 - Migration integrity

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Run migrations against an isolated rehearsal database. | Migrations complete without data loss, lock corruption, or broken foreign keys. | Migration rehearsal completed successfully. | Passed |
| 2 | Run migrations when already up to date. | The command completes without changing schema or data. | Migration command reported already up to date. | Passed |

### TC_015_TCS_003 - Operational errors

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Start a second server instance on the same port. | The conflict is reported clearly and the existing server remains available. | Port conflict was reported as EADDRINUSE while the existing server remained available. | Passed |
| 2 | Submit a malformed or unauthorized API request. | The API returns a controlled error response without exposing stack traces or sensitive data. | Controlled validation/authorization error was returned. | Passed |

---

# SUMMARY OF USER ACCEPTANCE TEST (UAT)

| TEST CASE ID | DESCRIPTION | FUNCTIONALITY | CRITICAL (YES/NO) | TEST RESULT (Accepted / Rejected) |
|---|---|---|---|---|
| TC-001 | User authentication and role access | Login, logout, protected routes | YES | Accepted |
| TC-002 | Registration and account approval | Registration, approval, revalidation | YES | Accepted |
| TC-003 | Profile management | Student and counselor profile controls | NO | Accepted |
| TC-004 | Concern submission | Categories, narrative, school year, duplicate prevention | YES | Accepted |
| TC-005 | Attachments and safety gate | Evidence, incident details, urgent alert | YES | Accepted |
| TC-006 | Counselor dashboard and queues | Search, filters, urgent and follow-up queues | YES | Accepted |
| TC-007 | Structured assessment | Severity, rationale, deadline, confidentiality | YES | Accepted |
| TC-008 | Assignment and procedures | Classifications, assignments, procedure decisions | YES | Accepted |
| TC-009 | Intervention and referral | Structured actions and coordination | YES | Accepted |
| TC-010 | Follow-up workflow | Scheduling, reminders, outcomes, student-safe notes | YES | Accepted |
| TC-011 | Closure and records management | Closure, reopening, withdrawal, archive | YES | Accepted |
| TC-012 | Notifications | Stored notifications, SSE, unread state | NO | Accepted |
| TC-013 | Reporting and analytics | School-year, aggregate, and de-identified reports | YES | Accepted |
| TC-014 | Privacy and audit | Case access, protected data, audit trail | YES | Accepted |
| TC-015 | Availability and migration integrity | Health, migrations, startup, errors | YES | Accepted |

## Final UAT Recommendation

**Pilot status:** Accepted for controlled stakeholder UAT using synthetic/demo records.  
**Production status:** Conditional acceptance only.

Before full production rollout, the school should complete:

1. Named stakeholder sign-off for role boundaries and procedures.
2. Live UAT with authorized guidance personnel and school representatives.
3. Backup and restore rehearsal using the production deployment configuration.
4. Final security review for authentication, attachments, secrets, and audit access.
5. Approved retention, archival, incident-response, and support procedures.

**Prepared QA conclusion:** The Cupan System is functionally suitable for a controlled pilot. Full production acceptance depends on completion of governance, security, backup, and stakeholder sign-off activities.
