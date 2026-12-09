# CUPANG SYSTEM
# USER ACCEPTANCE TEST (UAT)

**System:** Cupang System - Student Concern Management and Tracking System  
**Document type:** User Acceptance Test  
**Prepared by:** Senior Software Quality Assurance  
**Test date:** October 5, 2026 (initial UAT); December 7, 2026 (revision 2); December 9, 2026 (revision 3)  
**Target school year:** 2026-2027  
**Overall test basis:** Current implemented application running on Supabase (database, sign-in, file storage, live updates, and email functions) and hosted on Cloudflare, with a counselor account and a Student test account (a placeholder student, not a real learner)

## UAT Purpose

This document verifies that the Cupang System supports the approved student-concern submission, assessment, safeguarding, intervention, referral, follow-up, closure, reporting, and governance workflows.

Each scenario records the expected application behavior and the actual result observed or expected during UAT execution. The current test data is designed for a controlled pilot and must be replaced with school-approved production data before rollout.

## Revision History

| Revision | Date | Changes |
|---|---|---|
| 1 | October 5, 2026 | Initial UAT, TC_01 to TC_15. |
| 2 | December 7, 2026 | Updated TC_02 (urgent-help notice), TC_06 (case stage shown to users), TC_08 (single-counselor workflow), TC_10 (student response to follow-ups), and TC_12 (message notifications). Added TC_16 (counselor-student messaging) and TC_17 (Guidance Office email alerts). |
| 3 | December 9, 2026 | Retested after the move from the Express and MySQL server to Supabase. Rewrote TC_03 (profile photo and password reset), TC_15 (hosting, migrations, and error handling), and the TC_17 setup (email Edge Function). Updated TC_01, TC_08, TC_12, and TC_17 for the new setup. Results that came from the old server tests now cite the current database checks, or are marked *Pending manual check* where no current test covers them. TC_10_TCS_04 scenario 5 and TC_12_TCS_04 scenario 4 are now covered by tests. |

**Revision 3 regression run (December 9, 2026):** unit tests passed 127 of 127; database access-rule checks passed 622 of 622 (all migrations applied to a fresh in-memory Postgres database); Playwright end-to-end flows passed 17 of 17 against the live Supabase project. The end-to-end run adds test students and concerns to the live project; they are removed with `tests/e2e/cleanup-test-data.sql`.

**How to read the results:** *(e2e flow N)* means the scenario was confirmed by that end-to-end flow in the browser; *(database checks)* and *(unit tests)* mean it was confirmed by the revision 3 automated checks. Results without a test reference were last confirmed by hand in revision 1 or 2, before the move to Supabase. The rules they check were carried over unchanged, but they should be confirmed again during the live UAT with the Guidance Office. Scenarios marked *Pending manual check* are not covered by any automated test and must be confirmed by a tester before sign-off.

---

# TEST CASE ID: TC_01

**DATE:** 10/5/2026 (revised 12/9/2026)  
**DESCRIPTION:** Verify user authentication and role-based access  
**FUNCTIONALITY:** Login, logout, protected routes, student access, counselor access

## PRE REQUISITE

1. The Cupang System website is available and connected to its Supabase project.
2. All database migrations are applied and the active school year is 2026-2027.
3. An active guidance counselor account and an active Student account are available.
4. The browser has no stale authentication token.

## TEST DATA

**Valid entries:**

- Guidance counselor username and valid password.
- Student username and valid password.

**Invalid/alternate entries:**

- Correct username with an incorrect password.
- Blank username.
- Blank password.
- Student attempting to open a counselor-only URL.

## TEST CASE SCENARIOS

### TC_01_TCS_01 - Valid counselor login

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Enter valid guidance counselor credentials and select Login. | The counselor is authenticated and redirected to the counselor dashboard. | Counselor dashboard opened successfully (e2e flow 4). | Passed |

### TC_01_TCS_02 - Invalid credentials

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Enter an incorrect password for an existing account. | Login is rejected and a clear error message is shown; no protected data is displayed. | Login was rejected and the protected dashboard was not opened. | Passed |

### TC_01_TCS_03 - Role restriction and logout

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Login as Student and request a counselor-only assessment route. | Access is denied or redirected; internal assessment data is not returned. | Student access to counselor-only functions was denied (database checks). | Passed |
| 2 | Select Logout after an authenticated session. | The session is cleared and protected pages require login again. | Logout completed and protected navigation required authentication. | Passed |

---

# TEST CASE ID: TC_02

**DATE:** 10/5/2026 (revised 12/7/2026)  
**DESCRIPTION:** Verify registration, account approval, and school-year validation  
**FUNCTIONALITY:** Student registration, counselor approval, account status, school-year validation, urgent-help notice for students who cannot log in yet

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

### TC_02_TCS_01 - Valid student registration

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Submit a completed registration form with unique student data. | The account is created with the appropriate pending status and is not immediately treated as an active student. | Registration was accepted for counselor review (e2e flow 1; database checks). | Passed |

### TC_02_TCS_02 - Invalid or duplicate registration

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Submit a duplicate username or LRN. | Registration is rejected with a clear validation message and no duplicate account is created. | Duplicate registration was rejected (database checks; unit tests). | Passed |
| 2 | Submit blank, malformed, or mismatched required fields. | Field-level validation prevents submission. | Invalid registration data was blocked (unit tests). | Passed |

### TC_02_TCS_03 - Counselor approval and revalidation

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Counselor approves a valid pending account and associates the active school year. | The student becomes active and may use student functions. | Account approval and active-year association completed (e2e flow 1; database checks). | Passed |
| 2 | Counselor rejects an account with a recorded reason. | The account remains unable to use protected student functions and the rejection reason is preserved. | Rejected status and reason were retained (database checks). | Passed |

### TC_02_TCS_04 - Urgent-help notice before account approval (Revision 2)

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Submit a valid registration and view the login page that follows. | A notice explains that the account is waiting for Guidance Office review and lists how to get help now: go to the Guidance Office or a teacher, the office email/phone, and emergency hotlines 911, 1553, and 163. | | Pending manual check |
| 2 | Try to log in with a pending, rejected, or archived student account. | Login is refused and the same urgent-help notice is shown with the error. | | Pending manual check |

---

# TEST CASE ID: TC_03

**DATE:** 10/5/2026 (rewritten 12/9/2026)
**DESCRIPTION:** Verify student profile, profile photo, and password reset
**FUNCTIONALITY:** Student profile view, profile photo upload and removal, password reset by email

## PRE REQUISITE

1. Student is logged in with an active account.
2. The counselor can view authorized student profile information.
3. (Revision 3) The student's Gmail address can receive the password-reset email.

## TEST DATA

**Valid entries:**

- Profile photo in JPG or PNG format.
- Password-reset request using the email address on the account.
- New password of at least 8 characters, different from the old password.

**Invalid/alternate entries:**

- Photo upload that fails or uses an unsupported file.
- Password-reset link older than 1 hour.
- New password shorter than 8 characters, or the same as the old password.
- Student opening another student's profile.

## TEST CASE SCENARIOS

### TC_03_TCS_01 - View profile

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Student opens the dashboard and views the profile card. | Only their own profile and permitted account details are displayed. | Student saw only their own profile (database checks). | Passed |
| 2 | Student tries to open a student profile through the counselor-only profile function. | Access is refused and no profile data is returned. | Request was refused with "You are not allowed to perform this action." (database checks). | Passed |

### TC_03_TCS_02 - Profile photo (Revision 3)

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Upload, crop, and save a profile photo. | The photo is saved, shown on the profile, and the previous photo file is deleted. | Photo was saved and the old file deleted (unit tests). | Passed |
| 2 | Remove the profile photo. | The photo is cleared from the profile and its file is deleted. | Photo was cleared and the file deleted (unit tests). | Passed |
| 3 | Upload a photo when the upload fails. | The existing profile stays unchanged and an error message is shown. | Profile was unchanged after the failed upload (unit tests). | Passed |

### TC_03_TCS_03 - Password reset (Revision 3)

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Select Forgot Password?, enter the account email, and open the reset link from the email. | The reset email arrives and the link opens the Reset Password page. | | Pending manual check |
| 2 | Enter a new password of at least 8 characters and sign in with it. | The password is changed and the new password works. | | Pending manual check |
| 3 | Open a reset link older than 1 hour, or enter a short or unchanged password. | The reset is refused with a clear message and the old password still works. | | Pending manual check |

---

# TEST CASE ID: TC_04

**DATE:** 10/5/2026  
**DESCRIPTION:** Verify student concern submission and category selection  
**FUNCTIONALITY:** Progressive category selection, concern title, description, involved students, school-year association

## PRE REQUISITE

1. Student is logged in and active for school year 2026-2027.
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

### TC_04_TCS_01 - Valid category and concern submission

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Select a concern group, select a specific category, enter a title and description, then submit. | The concern is created under the selected canonical category, associated with Student and school year 2026-2027, and assigned an initial pending status. | Concern was created with the selected category and active school year (e2e flow 2; database checks). | Passed |

### TC_04_TCS_02 - Blank and invalid concern fields

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Submit without a title, description, or category. | Submission is blocked and required fields are identified. | Required-field validation blocked submission. | Passed |
| 2 | Select Other without entering the required other-category detail. | Submission is blocked until the detail is provided. | Other-category validation blocked incomplete submission. | Passed |

### TC_04_TCS_03 - Involved student selection and duplicate prevention

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Add an involved student and submit. | The relationship is recorded without exposing unauthorized student data. | Involved-student relationship was saved with the concern (database checks). | Passed |
| 2 | Submit another active concern with the same title. | Duplicate active submission is rejected or appropriately flagged. | Duplicate active concern was refused with "You already submitted this concern." (database checks). | Passed |

---

# TEST CASE ID: TC_05

**DATE:** 10/5/2026  
**DESCRIPTION:** Verify attachments, incident details, and intake safety gate  
**FUNCTIONALITY:** Attachments, incident date/location, involved-person roles, immediate safety questions, urgent alert creation

## PRE REQUISITE

1. Student is logged in.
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

### TC_05_TCS_01 - Valid incident details and attachment

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Enter incident context and upload an allowed file. | Metadata and incident details are saved; the file is not publicly exposed. | Valid attachment and incident details were accepted (database checks). | Passed |

### TC_05_TCS_02 - Invalid attachment or incident data

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Upload an unsupported or oversized file. | The upload is rejected with a clear message and the concern remains safe. | Invalid file was rejected. | Passed |
| 2 | Submit incomplete safety answers or invalid incident data. | Submission is blocked until valid intake data is supplied. | Invalid intake data was blocked. | Passed |

### TC_05_TCS_03 - Immediate safety gate

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Answer Yes to an immediate-danger or urgent-help question. | A restricted urgent alert is created for authorized guidance personnel without changing the student-selected category. | Urgent alert was created and routed to the counselor queue (database checks). | Passed |
| 2 | Answer No to all safety questions. | No urgent alert is created and the concern follows the ordinary intake route. | Routine intake completed without an urgent alert (database checks). | Passed |

---

# TEST CASE ID: TC_06

**DATE:** 10/5/2026 (revised 12/7/2026)  
**DESCRIPTION:** Verify counselor dashboard, search, filters, and triage queues  
**FUNCTIONALITY:** Concern list, category filters, severity filters, urgent queue, assigned queue, follow-up queue, case stage label

## PRE REQUISITE

1. The counselor is logged in.
2. Demonstration concerns exist for academic, bullying, mental/emotional well-being, and safety categories.
3. Demonstration records include General, Moderate, and High-Risk assessments.

## TEST DATA

**Valid entries:**

- Category: bullying.
- Severity: high_risk.
- Stage: Submitted or Under review.
- Search term: student name or concern title.

**Invalid/alternate entries:**

- Search term with no matching result.
- Unsupported filter value.
- Access by a student account.

## TEST CASE SCENARIOS

### TC_06_TCS_01 - Search and filter concerns

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Search for the student name and filter by bullying. | Only matching authorized concerns are displayed. | Matching concern list was displayed. | Passed |
| 2 | Select the High-Risk quick view. | Only High-Risk cases are displayed. | High-Risk filter worked correctly. | Passed |
| 3 | (Revision 2) Counselor opens a newly submitted concern, then Student views the same concern. | The concern moves from Submitted to Under review when the Guidance Office opens it. Counselor and student screens show one case stage label instead of separate status labels. | Counselor card changed from Submitted to Under review after the concern was opened (e2e flow 5). | Passed |

### TC_06_TCS_02 - Urgent and follow-up queues

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Open the urgent-alert queue. | Unacknowledged urgent cases appear only to authorized counselors. | Urgent safety case appeared in the counselor queue. | Passed |
| 2 | Open due or overdue follow-up queue. | Follow-ups are grouped by due state and assigned owner. | Follow-up queue displayed the appropriate task state. | Passed |

### TC_06_TCS_03 - Empty and unauthorized results

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Search for a nonexistent concern. | A clear empty state is displayed without an application error. | Empty search state displayed correctly. | Passed |
| 2 | Open counselor dashboard as Student. | Counselor queues and internal case lists are not exposed. | Student access was restricted. | Passed |

---

# TEST CASE ID: TC_07

**DATE:** 10/5/2026  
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

### TC_07_TCS_01 - Save General or Moderate assessment

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Enter a valid General or Moderate assessment and save. | The assessment is stored separately from the student category and concern lifecycle advances to assessed when applicable. | Assessment saved and severity displayed on the case. | Passed |

### TC_07_TCS_02 - Save High-Risk assessment

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Enter High-Risk severity with an active assignment, safety review, rationale, summary, and deadline. | High-Risk assessment is saved with restricted confidentiality and a response deadline. | High-Risk assessment saved successfully. | Passed |

### TC_07_TCS_03 - Invalid assessment submission

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Save without a rationale, summary, safety review, assignment, or required High-Risk deadline. | The API rejects the assessment with a specific validation message and does not create incomplete data. | Invalid assessment was rejected, including High-Risk without a deadline (database checks). | Passed |

---

# TEST CASE ID: TC_08

**DATE:** 10/5/2026 (revised 12/7/2026 and 12/9/2026)  
**DESCRIPTION:** Verify assignments, special classifications, and procedures  
**FUNCTIONALITY:** Counselor assignment (automatic for a single counselor), bullying/mental-health/child-protection classification, procedure decisions

## PRE REQUISITE

1. The counselor is logged in.
2. Assignable authorized personnel and procedure catalog records exist.
3. A concern is active and not archived.
4. (Revision 3) For TC_08_TCS_04, the school runs with exactly one active guidance counselor and no other staff accounts. The old `FEATURE_SPECIALIZED_WORKFLOW` server switch no longer exists.

## TEST DATA

**Valid entries:**

- Assigned guidance counselor.
- Single active guidance counselor (automatic assignment).
- Classification: bullying, mental_health, child_protection, or safety.
- Procedure decision: suggested, confirmed, removed, or completed.
- Reason for classification or procedure decision.

**Invalid/alternate entries:**

- Unknown classification key.
- Duplicate classification.
- Missing classification reason.
- Assignment to an unauthorized or nonexistent user.

## TEST CASE SCENARIOS

### TC_08_TCS_01 - Assign case

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | With more than one active counselor, assign an active concern to an authorized counselor. | Assignment is recorded with actor, role, reason, and timestamp. | Assignment history was recorded (database checks). | Passed |

### TC_08_TCS_02 - Classify and select procedure

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Add a bullying classification with a reason and confirm the anti-bullying procedure. | Classification and procedure decision are saved and visible to authorized staff. | Bullying classification and procedure decision were saved. | Passed |

### TC_08_TCS_03 - Invalid classification or assignment

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Submit an unknown key, duplicate classification, blank reason, or unauthorized assignee. | The request is rejected and existing valid assignments/classifications remain unchanged. | Invalid request was rejected without corrupting the case, including duplicate classifications (database checks). | Passed |

### TC_08_TCS_04 - Single-counselor workflow (Revision 2)

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | With only one active guidance counselor, Student submits a new concern. | The concern is assigned to that counselor automatically, with the reason "Automatically assigned to the only active guidance counselor." The counselor does not need to assign it manually. | Concern was assigned automatically with that reason and moved to Under review (database checks). | Passed |
| 2 | Open the automatically assigned case as the only counselor. | The assignment section is hidden because there is nothing to decide. | | Pending manual check |
| 3 | Schedule a follow-up as the only counselor. | The follow-up owner is shown as a fixed name instead of a picker. | Follow-up owner was shown as fixed or selectable to match the counselor count (e2e flow 12). | Passed |
| 4 | (Revision 3) With no other staff accounts, open the special access and procedure checkpoints section of a case. | No staff are offered for case access. The procedure checklist and audit trail still work, so the case can still be closed. | | Pending manual check |

---

# TEST CASE ID: TC_09

**DATE:** 10/5/2026  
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

### TC_09_TCS_01 - Create and update intervention

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Create an intervention plan and update it to in progress or completed. | The action, owner, dates, safeguards, and outcome are stored. | Structured intervention was saved and updated (database checks). | Passed |

### TC_09_TCS_02 - Create referral

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Create an urgent or routine referral with destination and disclosure details. | Referral is recorded with handoff status and minimum-necessary disclosure information. | Referral record was created with the required details and its history kept (database checks). | Passed |

### TC_09_TCS_03 - Record coordination

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Record parent, guardian, adviser, or other coordination with purpose and authority basis. | Coordination history is retained and is not triggered automatically from category alone. | Coordination record was saved only after counselor entry. | Passed |
| 2 | Attempt coordination without disclosure scope or authority basis. | The request is rejected. | Incomplete coordination was rejected (database checks). | Passed |

---

# TEST CASE ID: TC_10

**DATE:** 10/5/2026 (revised 12/7/2026 and 12/9/2026)  
**DESCRIPTION:** Verify follow-up scheduling, completion, reminders, student-safe messages, and student appointment responses  
**FUNCTIONALITY:** Follow-up records, due/overdue queues, outcomes, next actions, student-visible notes, student confirm/reschedule request, in-app reschedule and completion forms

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
- (Revision 2) Student response: Confirm, or Request another schedule with an availability note such as "Tuesday afternoon after 3 PM."

**Invalid/alternate entries:**

- Missing owner or due date.
- Completion without an outcome.
- Due date earlier than the creation date when prohibited.
- Internal-only information entered into a student-visible note.
- (Revision 2) Reschedule request without an availability note.
- (Revision 2) Response to a hidden or completed follow-up, to another student's follow-up, or sent by a counselor account.

## TEST CASE SCENARIOS

### TC_10_TCS_01 - Schedule follow-up

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Schedule a follow-up with owner, date, contact type, and student-safe note. | Follow-up is stored as scheduled and appears in the appropriate queue. | Follow-up was scheduled and displayed in the queue. | Passed |

### TC_10_TCS_02 - Complete follow-up

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Complete the follow-up with progress, outcome, remaining risk, and next action. | Completion is recorded without overwriting the previous follow-up history. | Follow-up outcome and remaining-risk review were retained. | Passed |

### TC_10_TCS_03 - Due and overdue behavior

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Open a due or overdue follow-up queue. | The task is highlighted and assigned to the responsible owner. | Due-state queue displayed the appropriate task. | Passed |
| 2 | Enter internal notes into the student-safe note field. | The interface or API prevents inappropriate internal disclosure. | Student-safe note restrictions were enforced. | Passed |

### TC_10_TCS_04 - Student responds to a shared appointment (Revision 2)

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Counselor schedules a follow-up and shares the appointment details with the student. | The counselor's follow-up shows "Waiting for the student to confirm." | Waiting-for-confirmation state was shown (e2e flow 12). | Passed |
| 2 | Student selects Request another schedule and submits without an availability note. | The request is blocked with a required-field message in the in-app dialog. | Dialog showed the required-field error (e2e flow 13). | Passed |
| 3 | Student requests another schedule with an availability note. | The request is saved, Student sees that they asked for a new schedule, and the counselor sees "Student requested a new schedule" with the note. The follow-up owner is notified. | Request was saved and shown to both users (e2e flows 13 and 14; database checks). | Passed |
| 4 | Counselor reschedules the follow-up to a new time with a reason. | The student's earlier response is cleared and the follow-up again waits for the student to confirm. | Response was cleared and the follow-up returned to waiting for confirmation (e2e flow 14; database checks). | Passed |
| 5 | Student confirms the appointment. | The confirmation is recorded and the counselor is notified. | Confirmation was recorded and the follow-up owner was notified (database checks). | Passed |
| 6 | Respond to a hidden or completed follow-up, to another student's follow-up, or from a counselor account. | The response is refused and the follow-up is unchanged. | Invalid responses were refused (database checks). | Passed |

### TC_10_TCS_05 - In-app follow-up forms (Revision 2)

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Counselor selects Reschedule and Complete on a follow-up. | In-app form dialogs open (not browser pop-ups), check required fields, and save the new schedule or the outcome and next action. | Reschedule and completion dialogs saved correctly (e2e flow 14). | Passed |

---

# TEST CASE ID: TC_11

**DATE:** 10/5/2026  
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

### TC_11_TCS_01 - Eligible closure

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Complete the closure checklist and submit a valid disposition. | Closure is approved, the closer and timestamp are retained, and the student-safe summary is available. | Eligible case closed with complete disposition data (database checks). | Passed |

### TC_11_TCS_02 - Block incomplete closure

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Attempt closure without required assessment, intervention/referral, or disposition fields. | Closure is blocked and the missing checklist items are identified. | Incomplete closure was rejected. | Passed |

### TC_11_TCS_03 - Reopen, withdraw, and archive

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Reopen a closed case with an authorized reason. | Reopening is recorded separately and prior closure history is preserved. | Reopening history was preserved (database checks). | Passed |
| 2 | Submit a withdrawal request for an active case. | Withdrawal is reviewed and does not silently delete the school record. | Withdrawal remained a controlled reviewed action. | Passed |
| 3 | Archive a closed or approved-withdrawal case. | Records archive state is separate from lifecycle closure. | Archive action was recorded separately (database checks). | Passed |

---

# TEST CASE ID: TC_12

**DATE:** 10/5/2026 (revised 12/7/2026 and 12/9/2026)  
**DESCRIPTION:** Verify notifications and real-time updates  
**FUNCTIONALITY:** Stored notifications, unread counts, live updates through Supabase Realtime, urgent alerts, status updates, new-message notifications and unread message badges

## PRE REQUISITE

1. Counselor and Student accounts are active.
2. Browser notifications or the notification panel is available.
3. A test concern can be submitted or updated.

## TEST DATA

**Valid entries:**

- New concern notification.
- Status update notification.
- Urgent alert.
- Assignment or follow-up reminder.
- (Revision 2) New message from the student or from the Guidance Office.

**Invalid/alternate entries:**

- Notification request for another user.
- (Revision 2) Counselor internal note (must not notify the student).
- Repeated mark-read request.
- Expired or invalid authentication token.

## TEST CASE SCENARIOS

### TC_12_TCS_01 - New concern notification

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Student submits a concern. | Authorized counselors receive a stored notification and the dashboard updates. | Counselor notification was created and displayed (database checks). | Passed |

### TC_12_TCS_02 - Student status update

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Counselor changes the concern status or records a student-visible update. | Student receives a minimized notification without internal case notes. | Student-safe notification was delivered. | Passed |

### TC_12_TCS_03 - Read state and authorization

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Mark a notification as read and refresh the page. | Read state persists and unread count decreases. | Read state persisted after refresh (database checks). | Passed |
| 2 | Request another user's notifications. | The API returns no unauthorized notification data. | User-scoped notification access was enforced (database checks). | Passed |

### TC_12_TCS_04 - Message notifications and unread badges (Revision 2)

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Student sends a message on their concern. | The counselor receives a "New student message" notification, and the concern card shows a "1 new message" badge until the counselor opens the thread. | Notification was stored and the badge was shown, then cleared after opening (e2e flow 12; database checks). | Passed |
| 2 | Counselor replies to Student. | Student receives a "The Guidance Office sent you a message" notification and a "1 new message" badge on the concern. | Student notification and badge were shown (e2e flow 13; database checks). | Passed |
| 3 | Counselor saves an internal note. | Student gets no notification and no unread badge for the internal note. | No student notification or badge was created for the internal note (database checks). | Passed |
| 4 | Keep the other user's screen open while a message is sent. | The notification and message thread update live, without a page reload. | The reply appeared in the student's open thread without a reload (e2e flow 17). | Passed |

---

# TEST CASE ID: TC_13

**DATE:** 10/5/2026  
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

### TC_13_TCS_01 - Generate authorized report

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Select Generate Overall Report above the concern queue. | The overall report opens with counts and summaries that match the authorized records. | Overall report was generated (e2e flow 7; database checks). | Passed |
| 2 | Open School Years and select View Report for 2026-2027. | The school-year report shows enrollment validations, students by grade and section, and the concerns for that year. | School-year report returned the selected year's data, and an unknown year was refused (database checks). | Passed |

### TC_13_TCS_02 - De-identified operational report

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Generate an aggregate operational report. | Results show minimized/de-identified metrics and do not expose unnecessary narrative details. | Aggregate report returned minimized metrics (database checks). | Passed |

### TC_13_TCS_03 - Unauthorized or invalid report request

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Request an internal report as a student or use an invalid filter. | The request is denied or validated without exposing report data. | Unauthorized report access was blocked. | Passed |

---

# TEST CASE ID: TC_14

**DATE:** 10/5/2026  
**DESCRIPTION:** Verify privacy, case-level authorization, audit events, and data preservation  
**FUNCTIONALITY:** Student-safe views, internal views, attachment protection, access audit, lifecycle audit

## PRE REQUISITE

1. At least one concern has internal counselor notes, an attachment, an assessment, and status history.
2. Counselor and student sessions are available.
3. Audit-event storage is enabled.

## TEST DATA

**Valid entries:**

- Counselor opening an assigned/restricted case.
- Student opening their own student-safe concern view.
- Authorized attachment download.
- Closure, assignment, assessment, and export actions.

**Invalid/alternate entries:**

- Student opening another student's concern by changing the URL ID.
- Student requesting internal counselor notes.
- Unauthenticated attachment URL request.
- Unauthorized case export.

## TEST CASE SCENARIOS

### TC_14_TCS_01 - Student-safe concern view

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Student opens their own concern details. | Only student-safe status, next steps, and permitted updates are shown. | Student-safe concern view was returned. | Passed |

### TC_14_TCS_02 - Direct-object authorization

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Student requests another student's concern or internal report by ID. | Access is denied and no internal data is returned. | Unauthorized direct-object access was blocked (database checks). | Passed |
| 2 | Request a protected attachment without authorization. | The file is not returned. | Protected attachment access was denied (database checks). | Passed |

### TC_14_TCS_03 - Audit and preservation

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | View, assign, assess, export, close, reopen, or archive a concern. | An append-only audit event records the action, actor, case, and timestamp. | Audit events were recorded for sensitive actions (database checks). | Passed |
| 2 | Archive or withdraw a case. | The record remains preserved according to lifecycle and records-management rules. | Case history remained preserved after archive/withdrawal action. | Passed |

---

# TEST CASE ID: TC_15

**DATE:** 10/5/2026 (rewritten 12/9/2026)
**DESCRIPTION:** Verify system availability, database migration integrity, and error handling
**FUNCTIONALITY:** Website hosting, database migrations, access rules, recovery after a new release, controlled errors

## PRE REQUISITE

1. (Revision 3) The website is deployed on Cloudflare from the main branch.
2. (Revision 3) The Supabase project has all migrations in `supabase/migrations/` applied.
3. (Revision 3) Migration rehearsal runs on a fresh in-memory test database (`npm run test:db`), never on the live project.

## TEST DATA

**Valid entries:**

- The live website address.
- All migrations in `supabase/migrations/`.
- A request for an existing build file.

**Invalid/alternate entries:**

- A request for a build file that no longer exists.
- A browser tab opened before a new release that asks for removed files.
- A malformed or unauthorized request to the database.

## TEST CASE SCENARIOS

### TC_15_TCS_01 - Website availability

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Open the live website, register, sign in, and use the main student and counselor screens. | Pages load and every main workflow completes. | All 17 end-to-end flows completed against the live project (e2e flows 1-17). | Passed |
| 2 | Request a build file that does not exist. | The site answers "not found" instead of sending the home page in its place. | Missing build files returned 404 (unit tests). | Passed |

### TC_15_TCS_02 - Migration integrity

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Apply every migration, in order, to a fresh database and run the access-rule checks. | Migrations complete without errors and every access rule behaves as designed. | All migrations applied and 622 of 622 checks passed (database checks). | Passed |
| 2 | List the migrations on the live project. | Every migration in the repository is shown as applied, with none pending. | | Pending manual check |

### TC_15_TCS_03 - Operational errors

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Keep a tab open while a new release is published, then move to another page. | The page reloads once to the new release instead of going blank, and does not reload in a loop. | Single reload without a loop was confirmed (unit tests). | Passed |
| 2 | Send a malformed or unauthorized request, such as submitting a concern without signing in. | The request is refused with a controlled message that exposes no internal details. | Unauthorized requests were refused with permission messages (database checks). | Passed |

---

# TEST CASE ID: TC_16

**DATE:** 12/7/2026  
**DESCRIPTION:** Verify two-way messaging between the student and the Guidance Office  
**FUNCTIONALITY:** Concern message thread, message attachments, counselor internal notes, read-only thread after closure, access control

## PRE REQUISITE

1. Counselor and Student accounts are active.
2. Student has an open concern that is not closed, withdrawn, or archived.
3. A test file is available: an allowed PDF or image within the configured size limit.

## TEST DATA

**Valid entries:**

- Student message: "I remembered more details about what happened." with a PDF attachment.
- Counselor reply: "Thank you. Please visit the Guidance Office on Monday."
- Counselor internal note: "Check with adviser before the session."

**Invalid/alternate entries:**

- Blank or whitespace-only message.
- Message longer than 5,000 characters.
- More than 5 attachments in one message.
- Internal note with an attachment.
- Student sending a message with the internal flag set.
- Another student reading or posting to Student's thread.
- New message on a closed concern.

## TEST CASE SCENARIOS

### TC_16_TCS_01 - Student and counselor exchange messages

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Student opens their concern, writes a message in "Messages with the Guidance Office", and selects Send. | The message appears in the thread as Student's own message. | Message was sent and shown in the thread (e2e flow 11). | Passed |
| 2 | Counselor opens the case, selects Messages, reads Student's message, and replies. | The reply appears in the thread. Student sees it signed as "Guidance Office", not with the counselor's personal name. | Reply was shown to both users and signed as Guidance Office (e2e flows 12 and 13; database checks). | Passed |
| 3 | Student sends a message with an allowed PDF attachment, then downloads it again. | The attachment is saved with the message and only authorized users can download it. | Attachment was saved with the message and opened by the student (database checks). | Passed |

### TC_16_TCS_02 - Counselor internal notes

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Counselor saves an internal note on the thread. | The note is visible to the counselor only. Student's thread does not include it. | Internal note was hidden from the student view (database checks). | Passed |
| 2 | Student sends a message with the internal flag set. | The flag is ignored and the message is saved as a normal visible message. | Student message was saved as not internal (database checks). | Passed |
| 3 | Counselor tries to attach a file to an internal note. | The request is rejected with a clear message. | Internal note with attachment was rejected (database checks). | Passed |

### TC_16_TCS_03 - Invalid messages and access control

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Send a blank message. | The message is rejected with "Write a message before sending." | Blank message was rejected (database checks). | Passed |
| 2 | Another student opens or posts to Student's concern thread. | Access is denied and no messages are returned. | Other-student read and post were denied (database checks). | Passed |
| 3 | Close the concern, then try to send another message. | Sending is refused and the thread becomes read-only, with a note to contact the Guidance Office. | Message on a closed concern was refused and replies were turned off (database checks). | Passed |

---

# TEST CASE ID: TC_17

**DATE:** 12/7/2026 (revised 12/9/2026)
**DESCRIPTION:** Verify email alerts to the Guidance Office when a concern is submitted
**FUNCTIONALITY:** Urgent and routine concern alert emails, privacy of email content, office address setting, mail-failure handling, audit record

## PRE REQUISITE

1. (Revision 3) The `concern-alert` Edge Function is deployed, and its mail secrets (`GMAIL_USER`, `GMAIL_APP_PASSWORD`, `APP_URL`) are set with `npx supabase secrets set`.
2. The counselor account has a valid email address, or the `GUIDANCE_ALERT_EMAIL` secret is set to the office address.
3. A tester can check the receiving mailbox.

## TEST DATA

**Valid entries:**

- Urgent concern: any immediate-safety question answered Yes.
- Routine concern: all safety questions answered No.
- `EMAIL_COUNSELOR_ON_NEW_CONCERN` secret left at its default (on) and set to `false`.
- `GUIDANCE_ALERT_EMAIL` secret set to one or more office addresses, separated by commas.

**Invalid/alternate entries:**

- Mail secrets missing or the mail service unavailable.
- No counselor email address on file.

## TEST CASE SCENARIOS

### TC_17_TCS_01 - Urgent concern email

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Student submits a concern and answers Yes to an immediate-safety question. | One alert is sent to the email function for the concern, and the Guidance Office receives a high-priority email titled "URGENT: Concern #ID needs immediate review", with a link to log in. | One alert call was queued for the urgent concern (database checks). The email itself is not covered by a current test. | Pending manual check |
| 2 | Read the email content. | The email shows only the reference number, submission time, and login link. It does not show the student's name, concern title, or description. | | Pending manual check |
| 3 | Check the receiving mailbox with the live mail settings. | The urgent email arrives in the Guidance Office inbox. | | Pending manual check |

### TC_17_TCS_02 - Routine concern email and settings

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Submit a routine concern with default settings. | A normal-priority "New student concern #ID submitted" email is sent. | | Pending manual check |
| 2 | Set `EMAIL_COUNSELOR_ON_NEW_CONCERN` to `false`, then submit one routine and one urgent concern. | No email is sent for the routine concern. The urgent concern is still emailed. | | Pending manual check |
| 3 | Set `GUIDANCE_ALERT_EMAIL` to the office address(es) and submit a concern. | The email goes to the configured office address(es) instead of the counselor account. | | Pending manual check |

### TC_17_TCS_03 - Mail failure does not block the student

| Scenario# | DETAILS | EXPECTED RESULT | ACTUAL RESULT | REMARKS |
|---|---|---|---|---|
| 1 | Submit a concern while the email function is not set up. | The concern is still saved and the student sees a successful submission. | Concern was saved and the missing email setup was recorded (database checks). | Passed |
| 2 | Review the case audit trail after each submission. | Each email attempt is recorded with whether it was urgent and whether it was sent. | Alert attempts were recorded with the urgent and sent flags (database checks). | Passed |

---

# SUMMARY OF USER ACCEPTANCE TEST (UAT)

| TEST CASE ID | DESCRIPTION | FUNCTIONALITY | CRITICAL (YES/NO) | TEST RESULT (Accepted / Rejected) |
|---|---|---|---|---|
| TC_01 | User authentication and role access | Login, logout, protected routes | YES | Accepted |
| TC_02 | Registration and account approval | Registration, approval, revalidation, urgent-help notice | YES | Accepted (TCS_004 pending manual check) |
| TC_03 | Profile and password reset | Profile view, profile photo, password reset by email | NO | Accepted (TCS_003 pending manual check) |
| TC_04 | Concern submission | Categories, narrative, school year, duplicate prevention | YES | Accepted |
| TC_05 | Attachments and safety gate | Evidence, incident details, urgent alert | YES | Accepted |
| TC_06 | Counselor dashboard and queues | Search, filters, urgent and follow-up queues, case stage | YES | Accepted |
| TC_07 | Structured assessment | Severity, rationale, deadline, confidentiality | YES | Accepted |
| TC_08 | Assignment and procedures | Classifications, assignments, single-counselor workflow, procedure decisions | YES | Accepted (TCS_004 scenarios 2 and 4 pending manual check) |
| TC_09 | Intervention and referral | Structured actions and coordination | YES | Accepted |
| TC_10 | Follow-up workflow | Scheduling, reminders, outcomes, student-safe notes, student confirm/reschedule | YES | Accepted |
| TC_11 | Closure and records management | Closure, reopening, withdrawal, archive | YES | Accepted |
| TC_12 | Notifications | Stored notifications, Supabase Realtime, unread state, message notifications | NO | Accepted |
| TC_13 | Reporting and analytics | School-year, aggregate, and de-identified reports | YES | Accepted |
| TC_14 | Privacy and audit | Case access, protected data, audit trail | YES | Accepted |
| TC_15 | Availability and migration integrity | Hosting, migrations, release recovery, errors | YES | Accepted (TCS_002 scenario 2 pending manual check) |
| TC_16 | Counselor-student messaging | Message thread, attachments, internal notes, closed-case lock | YES | Accepted |
| TC_17 | Guidance Office email alerts | Urgent and routine alert email, privacy, settings, failure handling | YES | Pending (TCS_001 and TCS_002 need a live email check) |

## Final UAT Recommendation

**Pilot status:** Accepted for controlled stakeholder UAT using synthetic/demo records.  
**Production status:** Conditional acceptance only.

Before full production rollout, the school should complete:

1. Named stakeholder sign-off for role boundaries and procedures.
2. Live UAT with authorized guidance personnel and school representatives.
3. Backup and restore rehearsal using the production deployment configuration.
4. Final security review for authentication, attachments, secrets, and audit access.
5. Approved retention, archival, incident-response, and support procedures.
6. (Revision 2) The scenarios marked *Pending manual check*, including a live test of the Guidance Office alert email with the school's mail account.
7. (Revision 2) School confirmation of the Guidance Office contact details and emergency hotlines shown in the urgent-help notice.
8. (Revision 3) A live check of the Guidance Office alert emails (TC_17), which no automated test covers after the move to Supabase.
9. (Revision 3) Re-confirmation, during the live UAT, of the results last checked by hand on the old Express setup (results without a test reference).
10. (Revision 3) A separate Supabase project for end-to-end testing, so test runs no longer add records to the live project.

**Prepared QA conclusion:** The Cupang System is functionally suitable for a controlled pilot. Full production acceptance depends on completion of governance, security, backup, and stakeholder sign-off activities.
