# Cupang NHS Student Concern Lifecycle Audit

**Audit date:** October 4, 2026  
**Audit type:** Static review of the checked-in codebase  
**Implementation status:** Historical pre-implementation audit; Sprints 1–10 engineering work was subsequently implemented and automated verification passed; stakeholder UAT and production rollout remain pending

> **Current-state note:** This document records the system state at the time of the original audit. It is intentionally retained as the baseline gap analysis. For delivered changes, see `SPRINT_1_IMPLEMENTATION_REPORT.md` through `SPRINT_10_IMPLEMENTATION_REPORT.md`. Findings below that say “Not Implemented” may now be addressed by those completed sprints. Sprint 10 completed migration rehearsal, automated regression/security validation, feature controls, and operational/UAT handoff artifacts; school stakeholder UAT approval and production deployment have not been performed by this implementation work.

## Executive conclusion

The requested Student Concern handling process is **partially implemented**.

The current application is a useful concern-submission and basic counselor-tracking portal. It already provides authenticated student submissions, a counselor dashboard, status tracking, counselor reports, notifications, parent email, attachments, involved-student records, school-year reporting, and reversible archiving.

It does **not** currently provide the structured risk assessment, severity classification, special-case routing, intervention/referral records, follow-up history, controlled case closure, case-level confidentiality, and specialized roles needed for a complete general/moderate/high-risk Student Concern lifecycle.

Only **4 of the 14 requested categories** are directly represented: academic, behavioral, safety, and other. The application also has a generic `general` category.

The recommended work is a **substantial feature extension**, but it does not require a full redesign or rebuild. The existing `concerns` record, dashboard, notifications, school-year handling, student profiles, involved-student links, report fields, and status history can be preserved and extended incrementally.

---

## Audit scope and sources

The review covered the active:

- React routes, pages, forms, dashboard, filters, case cards, detail panels, reports, notifications, and profiles
- Express application, routes, controllers, authentication middleware, mail service, and Server-Sent Events service
- Knex migrations and active MySQL database configuration
- Concern-related backend integration tests and Playwright workflow test
- Registration, account approval, revalidation, school-year, student-history, and reporting modules where they affect concern handling or access

Files under `server/archive/` and static HTML under `arc/` were treated as non-authoritative because they are not connected to the active Express application or React router.

The checked-in application uses **MySQL through Knex**, despite repository guidance that describes SQLite:

- `server/knexfile.js`
- `server/db/knex.js`
- `server/config/db.js`

---

# 1. What currently exists

## 1.1 Existing concern categories

The active database enum, submission form, filters, student profiles, and reports use the following five categories:

- `academic`
- `behavioral`
- `general`
- `safety`
- `other`

Evidence:

- `server/migrations/003_create_concerns.js:8`
- `src/components/concerns/ConcernForm.jsx:114-125`
- `src/components/concerns/ConcernFilters.jsx:42-54`
- `src/pages/StudentProfile.jsx`
- `src/components/concerns/ConcernReport.jsx`

### Required-category coverage

| Required category | Status | Current implementation |
| --- | --- | --- |
| Academic concern | Existing | Exact `academic` category |
| Career/college concern | **Not Implemented** | No distinct category or process |
| Attendance concern | **Not Implemented** | No distinct category or process |
| Financial/social concern | **Not Implemented** | No distinct category or process |
| Family concern | **Not Implemented** | No distinct category or process |
| Peer relationship | **Not Implemented** | No distinct category or process |
| Bullying | **Not Implemented** | Mentioned on the public Concerns page, but absent from the form, database classification, and workflow |
| Harassment | **Not Implemented** | Mentioned on the public Concerns page, but absent from the form, database classification, and workflow |
| Discrimination | **Not Implemented** | No distinct category or process |
| Behavioral concern | Existing | Exact `behavioral` category |
| Mental/emotional well-being | **Not Implemented** | No distinct category, assessment, or mental-health workflow |
| Child protection | **Not Implemented** | No distinct category, CPC routing, or protection workflow |
| Safety concern | Existing | Exact `safety` category, but no risk or emergency procedure |
| Other | Existing | Exact `other` category |

The public page states that students may report bullying, harassment, or safety concerns in `src/pages/Concerns.jsx:212`. The underlying concern form and database do not provide matching bullying or harassment classifications.

## 1.2 Existing submission features

An active student can submit:

- A required title
- One of the five existing categories
- A required description
- Optional involved students selected through student search
- Optional image, PDF, Word, or other selected files

The backend:

- Checks the reporting user’s account status
- Prevents duplicate active concerns with the same title for that user
- Associates the active school year when one exists
- Creates a `pending` concern
- Creates the initial status-history entry
- Saves involved-student relationships
- Stores attachment metadata and files
- Creates notifications for guidance counselors
- Broadcasts a real-time concern event

Evidence:

- `src/components/concerns/ConcernForm.jsx`
- `server/routes/concernRoutes.js:48-53`
- `server/controllers/concernController.js:52-222`
- `server/migrations/004_create_concern_attachments.js`
- `server/migrations/010_create_concern_involved_students.js`
- `server/migrations/024_add_school_year_to_concerns.js`

## 1.3 Existing workflow and statuses

The active workflow values are:

1. `pending`
2. `read`
3. `in_review`
4. `resolved`

The UI labels `in_review` as **In Progress**.

A fifth value, `deleted`, is used as a reversible archive state.

Evidence:

- `server/controllers/concernController.js:8-9`
- `server/migrations/003_create_concerns.js:9`
- `server/migrations/014_add_deleted_concern_status.js:2`
- `src/components/concerns/ConcernCard.jsx:4-20`

Every submission and status change is recorded in `concern_status_history`, including the actor and timestamp.

The UI normally offers forward-moving status buttons. The API itself only checks whether the requested value belongs to the allowed status list; it does not enforce a transition matrix. A direct API request could therefore move a concern backward or change `resolved` to another status without a reopening process.

## 1.4 Existing assessment process

The counselor review panel provides one editable report per concern with:

- Counselor/administrative notes
- Summary of findings
- Recommendations/actions
- Closing remarks
- Follow-up-required checkbox

Evidence:

- `server/migrations/007_create_concern_reports.js`
- `server/controllers/reportController.js`
- `src/components/concerns/CounselorReviewPanel.jsx:275-333`

This is an unstructured narrative review. It does not capture:

- Assessment type or version
- Assessment date separate from report update time
- Assessor role
- Severity/risk level
- Immediate danger indicators
- Risk rationale
- Protective factors
- Special-case classification
- Required response time
- Assessment approval or review

## 1.5 Existing intervention and referral features

The `recommendations` field can contain a narrative description of recommendations or actions. There is no structured intervention or referral record.

**Not Implemented:**

- Intervention type
- Intervention plan and target outcome
- Responsible personnel
- Start/end dates
- Session or action history
- Referral destination
- Referral urgency
- Handoff and acceptance
- Consent or other documented authority
- Referral status and outcome
- External agency coordination

## 1.6 Existing parent/guardian coordination

A counselor can manually email the reporting student’s parent/guardian and parents of involved students when parent email addresses and Gmail OAuth configuration are available.

The email includes:

- Student name
- Concern title
- Concern category
- Counselor name
- Guidance Office contact instructions

Evidence:

- `server/routes/concernRoutes.js:63`
- `server/controllers/concernController.js:697-796`
- `server/services/mailService.js`
- `src/components/concerns/CounselorReviewPanel.jsx:85-103`

A student notification is stored stating that the parent was notified. The system does not keep a dedicated coordination record showing:

- Why coordination was appropriate
- Who authorized it
- Information disclosed
- Delivery status per recipient
- Date and time of actual contact
- Discussion outcome
- Agreed action
- Adviser involvement
- Cases where parent notification should be delayed or handled under a protective procedure

## 1.7 Existing follow-up and closure

Follow-up support consists of one boolean column: `follow_up_required`.

There is no:

- Follow-up due date
- Assigned follow-up owner
- Appointment record
- Follow-up encounter history
- Outcome record
- Reminder or overdue escalation
- Next follow-up date
- Completion reason

Closure is represented by the `resolved` status and optional closing remarks.

There is no closure reason, disposition, outcome, residual-risk review, closure date separate from general update time, authorized closer, closure checklist, student-safe closure summary, or formal reopening record.

## 1.8 Existing roles

The database supports only:

- `student`
- `guidance_counselor`

Evidence: `server/migrations/002_create_users.js:10`.

The guidance counselor role also performs system-administration functions such as:

- Registration approval/rejection
- Student account-status management
- Enrollment revalidation review
- School-year management
- Access to all concerns and student profiles
- Concern reports and parent notifications

There is no separate:

- Administrator
- Adviser
- Child Protection Committee member
- School head/protection lead
- Mental-health/Care Center personnel
- Referral coordinator
- Read-only auditor

## 1.9 Existing notifications and reporting

The system provides:

- Stored user notifications
- Unread counts
- Mark-read and mark-all-read actions
- Server-Sent Events for concern and notification updates
- Student status-change notifications
- Involved-student status notifications
- Counselor notification on new concern
- Overall concern report
- School-year report
- Status/category summaries
- Frequency-based student activity view

Evidence:

- `server/controllers/notificationController.js`
- `server/services/sseManager.js`
- `src/components/NotificationFab.jsx`
- `server/controllers/concernController.js:524-695`
- `server/controllers/schoolYearController.js`

The “flagged students” feature identifies students appearing in at least two concerns. It should be treated as an activity-frequency indicator, not a clinical, safety, behavioral, or disciplinary risk classification.

## 1.10 Existing privacy and security controls

Positive controls include:

- bcrypt password hashing
- Signed and expiring JWT authentication
- Counselor role checks on most sensitive mutation routes
- Student concern lists scoped to the reporting student
- User-scoped notification queries
- CORS configured for a client origin
- Soft archive rather than immediate physical deletion
- Registration notice mentioning RA 10173
- Password reset expiry and single-use marking

Evidence:

- `server/controllers/authController.js`
- `server/middleware/authMiddleware.js`
- `server/controllers/notificationController.js`
- `src/pages/Register.jsx:77`

These controls are not sufficient for sensitive high-risk case management because of the gaps described below.

---

# 2. What is partially implemented

| Area | Partial implementation | Limitation |
| --- | --- | --- |
| Initial assessment | Counselor notes and findings | No structured assessment, risk level, assessor, or triage completion |
| Intervention | Recommendations/actions text | No action records, owners, dates, progress, or outcome |
| Parent coordination | Manual parent email | No appropriateness decision, disclosure scope, or coordination history |
| Follow-up | `follow_up_required` boolean | No follow-up schedule or records |
| Closure | `resolved` plus closing remarks | No controlled closure process |
| Assignment | Report stores one counselor ID | No current owner or assignment history |
| Audit history | Status changes are recorded | No view, export, report-edit, email, classification, referral, or assignment audit |
| Confidentiality | Authentication and some role checks | No case-level access and serious report/file exposure exists |
| Safety | Safety category | No immediate-danger or emergency workflow |
| Reporting | Status/category summaries | No severity, procedure, intervention, referral, outcome, or follow-up reporting |

---

# 3. What is missing

The following are **Not Implemented**:

- General, moderate, and high-risk severity classification
- Risk rationale and structured assessment
- Immediate danger, self-harm, suicide, violence, abuse, or emergency screening
- Bullying procedure
- Child-protection procedure and CPC routing
- Mental-health referral and aftercare workflow
- CAR/CICL classification and management
- Harassment and discrimination procedures
- Victim, alleged aggressor/respondent, witness, and other party roles
- Anti-retaliation/safety-plan records
- Named case owner and assignment history
- Adviser coordination
- Structured interventions
- Structured internal and external referrals
- Repeatable follow-up records
- Closure validation and closure reasons
- Authorized reopening with reason
- Case-level confidentiality controls
- Restricted internal versus student-visible notes
- Audit logging for access and disclosure
- Data-retention and disposal controls
- Controlled attachment download
- Anonymous or emergency reporting channel
- Server-enforced lifecycle transitions
- Escalation deadlines or service-level timers

---

# 4. What needs improvement

## 4.1 Critical privacy and security findings

### Concern-report authorization

`GET /api/concerns/:id/report` is authenticated but does not verify that a student owns or is otherwise authorized to access the requested concern.

The controller loads the concern solely by ID and returns:

- Concern description
- Reporting student identity and LRN
- Involved students and LRNs
- Status history and actors
- Attachment URLs
- Counselor notes
- Findings
- Recommendations
- Closing remarks

Evidence:

- `server/routes/concernRoutes.js:59-61`
- `server/controllers/reportController.js:79-171`
- `server/tests/integration/reports.test.js:153`

This is a direct-object authorization gap. The API should enforce:

- Counselor/CPC/authorized case access; or
- Reporting-student ownership for a separate student-safe response

Internal findings and administrative notes should not be returned to students by default.

### Public file exposure

The entire `server/uploads` directory is served through unauthenticated static URLs in `server/app.js:27`.

That directory holds concern attachments, school-ID/enrollment proofs, and profile photos. Sensitive documents should instead be returned through authenticated, authorized download endpoints.

### Student-controlled active-case archive

Students can archive their own concern regardless of current state. This can remove an unresolved or high-risk case from the normal counselor list.

Students should be able to request withdrawal or correction. They should not be able to erase or hide the school’s active case record after submission, particularly once assessment or safeguarding work has started.

### Unsafe authentication defaults

- `server/middleware/authMiddleware.js:3` uses `change-me` as a fallback JWT secret.
- `server/server.js:11` contains a default guidance counselor password.
- `server/server.js:45` prints that password to logs.
- JWTs are stored in `localStorage`.
- SSE connections place JWTs in URL query strings.

Production startup should fail if required secrets are absent. Credentials should never be logged.

### Attachment validation

The concern route sets size/count limits but does not apply a backend MIME/extension allowlist or malware scanning. The browser’s `accept` attribute is not a security control.

### Printable report injection

`src/components/concerns/ConcernReport.jsx` inserts stored user and counselor text directly into an HTML string passed to `document.write`. All dynamic values should be safely escaped or rendered through React before printing.

## 4.2 Process integrity

- Enforce allowed lifecycle transitions server-side.
- Do not allow direct resolution without the required assessment and disposition.
- Separate closure, withdrawal, and records archive.
- Preserve previous report versions or audit every material edit.
- Require a closure reason and residual-risk review.
- Rename the frequency-based “flagged” feature to avoid implying an assessment.
- Do not block urgent safety reporting solely because an account is awaiting enrollment revalidation; provide an appropriate emergency/reporting alternative.

---

# 5. Actual current system flow

1. An authenticated student with an active account opens the dashboard form.
2. The student submits a title, one of five categories, description, optional involved students, and optional attachments.
3. The API creates a `pending` concern and initial status-history entry.
4. The API saves involved-student links and attachments.
5. Guidance counselors receive a stored and real-time notification.
6. A counselor views the shared list, searches/filters cases, and may view student activity counts.
7. The counselor can change the concern to `read`, `in_review`, or `resolved`.
8. Status changes create history entries and notifications for the reporting and involved students.
9. The counselor may save notes, findings, recommendations, closing remarks, and a follow-up-required checkbox.
10. The counselor may manually email parents/guardians.
11. `resolved` acts as case closure without closure validation.
12. A student or counselor may archive a case as `deleted`.
13. A counselor may restore an archived case to its previous status.

There is no workflow branch based on severity, bullying, child protection, mental health, safety, harassment, discrimination, or CAR/CICL classification.

---

# 6. Recommended improved workflow

The following workflow preserves the existing application structure while filling the lifecycle gaps.

## Stage 1: Concern submission

Capture:

- Canonical concern category
- Student narrative
- Incident date/time and location when applicable
- Involved persons and their roles
- Supporting evidence
- “Other” category detail
- Immediate-danger screening
- Clear privacy and emergency-use notice

Create an immutable submission event and notify the authorized triage queue.

## Stage 2: Immediate safety gate

If the intake indicates immediate danger, self-harm, suicide risk, violence, suspected abuse, or another urgent safety threat:

- Mark the concern as requiring immediate action
- Alert only the authorized responders
- Record who acknowledged the alert and when
- Preserve the ordinary case record for later assessment
- Present the student with school-approved emergency instructions

The system should support the school procedure; it should not attempt to replace professional judgment or emergency services.

## Stage 3: Initial assessment and assignment

An authorized guidance professional should:

- Confirm the intake information
- Record an initial assessment
- Assign the case owner/team
- Set severity as General, Moderate, or High-Risk
- Record severity rationale
- Set confidentiality level
- Set a response/follow-up deadline

## Stage 4: Special-case classification

Allow one or more classifications:

- Bullying
- Child protection
- Mental-health concern
- Safety concern
- CAR/CICL
- Harassment
- Discrimination

Special classification should open the applicable procedure checklist and restrict access to the appropriate personnel.

## Stage 5: Appropriate school procedure

- **General:** Guidance intervention
- **Moderate:** Guidance intervention plus parent/guardian/adviser coordination when appropriate
- **High-Risk:** Immediate intervention and authorized referral
- **Bullying:** Anti-Bullying procedure
- **Child protection:** CPC/proper child-protection referral procedure
- **Mental health/safety:** Care Center, mental-health, safety, or emergency referral as appropriate
- **CAR/CICL:** Applicable assessment, intervention, coordination, and referral process

## Stage 6: Intervention and referral

Create structured records for:

- Intervention plan
- Responsible personnel
- Action dates
- Student safeguards
- Parent/adviser coordination decision
- Referral destination and urgency
- Controlled information disclosure
- Handoff and acceptance
- Outcome and next action

## Stage 7: Follow-up

Each follow-up should include:

- Owner
- Due date
- Completion date
- Contact/session type
- Progress/outcome
- Remaining risk
- Next action
- Next follow-up date

The dashboard should show due and overdue follow-ups.

## Stage 8: Closure review

Closure should require:

- Risk and safety disposition
- Completed or transferred interventions/referrals
- Follow-up disposition
- Closure reason
- Outcome
- Residual-risk assessment
- Student-safe closing summary
- Authorized closer and closure timestamp

## Stage 9: Aftercare, reopening, and archive

- Schedule aftercare when appropriate.
- Allow authorized reopening with a reason.
- Keep closed cases separate from records archive.
- Archive only according to the approved retention policy.

Recommended final flow:

**Concern submission → Immediate safety gate → Initial assessment and assignment → Severity classification → Special-case classification → Appropriate school procedure → Intervention/referral → Coordination → Follow-up → Closure review → Aftercare/reopening → Records archive**

---

# 7. Database impact

## Preserve

Keep `concerns` as the case root so existing IDs, reporter relationships, school-year links, descriptions, notifications, lists, and reports remain usable.

## Recommended changes

| Action | Field/table | Purpose |
| --- | --- | --- |
| Change | `concern_categories` plus `concerns.category_id` | Store all 14 canonical categories without repeatedly altering a MySQL enum |
| Add | `concern_assessments` | Structured assessment, severity, rationale, immediate-risk indicators, assessor, and date |
| Add | `concern_classifications` | Multiple special classifications per concern |
| Add | `concern_assignments` | Current and historical case/team ownership |
| Add | `concern_interventions` | Intervention plan, action, provider, dates, and outcome |
| Add | `concern_referrals` | Destination, urgency, handoff, acceptance, status, and outcome |
| Add | `concern_coordination` | Parent/adviser/other coordination decision and history |
| Add | `concern_follow_ups` | Repeatable follow-up records and deadlines |
| Add | `concern_closures` or closure fields | Closure reason, outcome, residual risk, closer, date, and reopening information |
| Add | `case_access` | Case-level access grants for restricted personnel/teams |
| Add | `audit_events` | Append-only view, export, update, assignment, referral, notification, and closure audit |
| Add | Attachment security fields | Sensitivity, uploader, hash, scan status, and safe disposition |
| Separate | Lifecycle and archive fields | Do not use `deleted` as both business status and records-management state |

Existing data should be migrated rather than discarded:

- `academic` → Academic concern
- `behavioral` → Behavioral concern
- `safety` → Safety concern
- `other` → Other
- `general` → General/Other pending a migration rule approved by the school
- Existing `pending/read/in_review/resolved` statuses → mapped into the new lifecycle
- Existing report narrative → retained as legacy counselor narrative
- Existing follow-up boolean → retained and converted into a follow-up requirement during migration

---

# 8. UI/UX changes

| Existing page/component | Recommended update |
| --- | --- |
| `src/components/concerns/ConcernForm.jsx` | Add 14 categories, Other detail, incident context, party roles, immediate-danger questions, privacy notice, emergency guidance, and attachment rules |
| `src/pages/Dashboard.jsx` | Add triage, urgent, assigned-to-me, special-procedure, follow-up-due, and closure-review queues while preserving account modules |
| `src/components/concerns/ConcernList.jsx` | Display severity, special classifications, owner, next due date, and lifecycle stage |
| `src/components/concerns/ConcernCard.jsx` | Add risk/procedure badges and replace archive behavior with policy-aware actions |
| `src/components/concerns/ConcernFilters.jsx` | Add all categories, severity, classification, assignee, due status, school year, closed, and archived filters |
| `src/components/concerns/CounselorReviewPanel.jsx` | Add structured assessment, classification, assignment, intervention, referral, coordination, follow-up, and closure sections |
| `src/components/concerns/StudentConcernDetail.jsx` | Return and display a student-safe view only; do not expose internal findings by default |
| `src/pages/StudentProfile.jsx` | Retain counselor-only access, add authorized timeline links, and avoid equating concern count with risk |
| `src/components/NotificationFab.jsx` | Add deep links and assignment, urgent, referral, and follow-up notifications while minimizing sensitive content |
| `src/components/concerns/ConcernReport.jsx` | Escape dynamic data, split internal/student reports, minimize overall exports, classify documents, and audit exports |
| `src/pages/Register.jsx` | Link a complete privacy notice and explain purpose, sharing, retention, rights, and contact information |
| `src/pages/Concerns.jsx` | Make confidentiality statements match actual safeguards and add emergency reporting guidance |

---

# 9. Role-based process

## Student

Should be able to:

- Submit a concern
- Track their own concern
- See student-safe updates and next steps
- Provide requested additional information
- Receive appointments and follow-up reminders
- Request correction or withdrawal

Should not be able to:

- See internal counselor findings
- Access another student’s case by ID
- Archive or hide an active school case
- Change severity, classification, assignment, or procedure

## Guidance Counselor

Should be able to:

- Triage and assess concerns
- Classify severity and special procedures
- Assign cases
- Record interventions
- Coordinate with appropriate parties
- Make and monitor referrals
- Schedule and complete follow-ups
- Close or recommend closure under school policy

## Adviser

Should receive only assigned coordination tasks and the minimum necessary case information. Advisers should not automatically see counselor findings, mental-health details, or every concern involving their class.

## Administrator

Should manage:

- Accounts and roles
- Reference categories
- School years
- Permission configuration
- Retention configuration
- De-identified operational reports

System-administrator status should not automatically grant access to all sensitive narratives.

## Child Protection Committee

Authorized CPC members should access only assigned child-protection or bullying cases and record:

- Protective measures
- Committee actions
- Required coordination
- Authorized referrals
- Monitoring and outcome

## School head/protection lead

Should receive designated high-risk escalations and approve or acknowledge actions where the school’s procedure requires it.

## Mental-health/Care Center personnel

Should access assigned mental-health cases and document referral acceptance, service status, minimum necessary outcome, and aftercare.

## External providers or agencies

Normally, external parties should receive a controlled referral/handoff rather than direct portal access. If direct access is ever allowed, it requires formal authorization, narrow permissions, and full auditing.

---

# 10. Compliance/process mapping

This section maps system functionality to school-process support. It does **not** state that software alone guarantees legal compliance.

## RA 10173 — Data Privacy Act of 2012

Current supporting features:

- Authentication
- Password hashing
- Some role authorization
- User-scoped notifications and concern lists
- Registration privacy statement

Needed functionality:

- Complete privacy notice and processing-purpose documentation
- Data minimization
- Case-level least-privilege access
- Authenticated attachment delivery
- Internal versus student-visible information
- Access/disclosure/export audit logs
- Retention and disposal rules
- Data-subject request workflow
- Security incident and breach-response support
- Removal of unsafe default credentials and secret values

Primary sources:

- <https://privacy.gov.ph/data-privacy-act/>
- <https://privacy.gov.ph/implementing-rules-regulations-data-privacy-act-2012/>

## RA 10627 and DepEd Order No. 55, s. 2013 — Anti-Bullying

Current partial foundations:

- Involved-student relationships
- Counselor notes
- Parent email
- Status history

Needed functionality:

- Bullying classification
- Victim, alleged aggressor/respondent, witness, and reporter roles
- Incident context and repetition/cyberbullying information
- Investigation chronology
- Protective and anti-retaliation actions
- Intervention records
- Parent handling under the correct procedure
- Confidentiality controls
- Referral and outcome records

Primary source:

- <https://www.deped.gov.ph/wp-content/uploads/2013/12/DO_s2013_55.pdf>

DepEd issued a revised Anti-Bullying IRR in 2025, so final implementation should be checked against the latest applicable rules:

- <https://www.deped.gov.ph/wp-content/uploads/IRR-OF-RA-10627_ANTI-BULLYING-ACT-OF-2013.pdf>

## DepEd Order No. 40, s. 2012 — Child Protection Policy

Current support is limited to generic guidance review.

Needed functionality:

- Child-protection classification
- CPC assignment and restricted access
- Prompt assessment
- Protective measures
- Proper referral
- Case monitoring
- Confidential records and controlled disclosure

Primary source:

- <https://www.deped.gov.ph/wp-content/uploads/2012/05/DO_s2012_40.pdf>

## DepEd Order No. 18, s. 2015 — CAR/CICL

**Not Implemented** as a dedicated workflow.

Needed functionality:

- CAR/CICL classification
- Individualized management and intervention
- Appropriate family/school coordination
- Referral and handoff records
- Progress monitoring
- Restricted access and confidentiality

Primary source:

- <https://www.deped.gov.ph/2015/05/18/do-18-s-2015-deped-guidelines-and-procedures-on-the-management-of-children-at-risk-car-and-children-in-conflict-with-the-law-cicl/>

## RA 11036 — Mental Health Act

The guidance counselor role and generic recommendations field are partial foundations only.

Needed functionality:

- Mental-health classification
- Rights-aware and non-stigmatizing handling
- Confidentiality and minimum necessary disclosure
- Appropriate consent or documented authority
- Qualified referral
- Crisis/safety response
- Service continuity and follow-up

Primary source:

- <https://lawphil.net/statutes/repacts/ra2018/ra_11036_2018.html>

## RA 12080 — Basic Education Mental Health and Well-Being Promotion Act

The code has no Care Center or dedicated school-based mental-health workflow.

Needed functionality:

- Care Center and qualified-role representation
- School-based mental-health services workflow
- Suicide-prevention and urgent-safety routing
- Referral records
- Follow-up and aftercare
- Parent/caregiver coordination when appropriate
- Privacy and anti-stigma controls

Primary source:

- <https://www.deped.gov.ph/wp-content/uploads/IRR_R.A.-12080_MENTAL-HEALTH-ACT-1.pdf>

The school should also validate the final design against newer DepEd learner-protection guidance and applicable Schools Division procedures.

---

# 11. Gap analysis

| Requirement / Process | Existing | Partial | Missing | Recommended Improvement |
| --- | --- | --- | --- | --- |
| Fourteen required categories | Academic, behavioral, safety, other | Generic `general` category | Ten required named categories | Add a canonical category lookup and migrate old values without deleting history |
| Initial assessment | Counselor narrative report | Findings and notes can hold free text | Structured assessment, assessor, date, triage completion | Add assessment records and a required triage checklist |
| General/moderate/high-risk | None | None | Severity and routing | Add counselor-confirmed severity, rationale, due time, and escalation |
| Bullying procedure | Involved students and parent email | Generic notes may describe actions | Classification, party roles, investigation, safeguards, anti-retaliation, intervention | Add a bullying procedure workspace and controlled access |
| Child-protection procedure | None | Generic counselor notes | CPC role, routing, safeguards, and proper referral | Add CPC-restricted queue, assignments, actions, and referrals |
| Mental-health/safety response | Safety category | Recommendations text | Screening, urgent path, qualified referral, aftercare | Add safety gate and mental-health/safety referral workflow |
| CAR/CICL management | None | None | Classification, intervention, coordination, referral, monitoring | Add a special-case classification and procedure |
| Intervention | Recommendations field | Actions may be documented informally | Structured plan, owners, dates, progress, outcomes | Add intervention records while retaining narrative notes |
| Referral | None | Recommendations may mention a referral | Destination, urgency, handoff, acceptance, outcome | Add structured referral records |
| Parent/adviser coordination | Parent email | Student notification records that email was attempted/sent | Adviser role and durable coordination history | Add appropriateness decision and coordination log |
| Follow-up | Boolean field | Closing remarks may contain a plan | Due date, owner, encounters, reminders, completion | Add repeatable follow-up records and queues |
| Case closure | `resolved` status | Closing remarks | Closure reason, review, outcome, closer, residual risk | Add controlled closure and reopening |
| Assignment | Counselor ID on report | Indicates original report writer | Active owner, assignment history, teams | Add assignment records |
| Roles | Student and counselor | Counselor also acts as administrator | Adviser, administrator, CPC, school head, mental-health roles | Add scoped roles and case-level permissions |
| Notifications | Stored notifications, SSE, parent email | Status updates reach students | Urgent escalation, task reminders, delivery log | Add event templates, urgency, delivery status, and deep links |
| Audit trail | Status history | General timestamps | Reads, exports, edits, emails, assignments, referrals | Add append-only audit events |
| Confidentiality | JWT, bcrypt, role checks, CORS | Privacy notice and report watermark | Secure report ownership, protected files, case-level access | Fix authorization first and add restricted information views |
| Record preservation | Soft archive and restore | Archived records remain in reports/activity totals | Separation of withdrawal, closure, and archive | Use policy-controlled archival fields |
| Reporting | Overall/school-year reports | Category and status counts | Severity, special procedure, referral, outcome, follow-up metrics | Add minimized authorized reports and de-identified analytics |

---

# 12. Implementation priority

## Critical

1. Fix concern-detail/report authorization.
2. Protect attachments and school-ID documents behind authorized endpoints.
3. Remove fallback JWT secret, default production password behavior, and password logging.
4. Replace query-string JWT handling for SSE.
5. Prevent students from hiding active concerns through archive.
6. Separate active lifecycle, closure, withdrawal, and records archive.
7. Add immediate-risk screening and urgent escalation.
8. Add severity and bullying/child-protection/mental-health/safety classifications.
9. Enforce valid lifecycle transitions on the backend.

## High

1. Add all 14 categories consistently across database, API, UI, filters, and reports.
2. Add structured assessments.
3. Add case assignments and assignment history.
4. Add intervention, referral, coordination, follow-up, and closure records.
5. Add CPC, adviser, administrator, school-head, and mental-health permissions.
6. Add case-level access controls and append-only audit events.
7. Split internal counselor data from student-visible data.
8. Add attachment validation and security scanning support.

## Medium

1. Add triage, urgent, assigned, due, and overdue dashboard queues.
2. Improve notifications and deep links.
3. Add minimized reporting and de-identified analytics.
4. Add full privacy notice and retention configuration.
5. Rename frequency “flagging” to a neutral activity indicator.
6. Improve student-safe status and closure communication.

## Optional

1. Configurable response-time/SLA rules.
2. Procedure templates and printable case packets.
3. Workload and service-quality dashboards.
4. De-identified trends by category, grade, school year, and outcome.
5. Advanced reminder and calendar integration.

---

# Estimated revision scope

## Is this a large add-on?

**Yes, the complete target process is a substantial add-on.** It affects the database, backend APIs, authorization, dashboard, forms, notifications, reports, and tests.

However, it is **not an entire-system rebuild**. A practical estimate is:

- **Small-to-medium revision:** Category expansion, form/filter updates, basic severity fields, and improved labels.
- **Medium revision:** Structured assessment, assignment, closure controls, protected student/internal views, and dashboard queues.
- **Large revision:** Complete bullying/CPC/mental-health/safety procedures, referrals, recurring follow-ups, case-level permissions, audit logging, and privacy hardening.

## Recommended phased implementation

### Phase 1 — Critical safety and privacy foundation

- Fix authorization and secure file delivery
- Remove unsafe authentication defaults
- Protect active-case integrity
- Add categories, severity, immediate-risk questions, and special classifications
- Split internal and student-safe case data

### Phase 2 — Core case lifecycle

- Assessment
- Assignment
- Intervention
- Coordination
- Referral
- Follow-up
- Controlled closure and reopening

### Phase 3 — Specialized roles and procedures

- CPC
- Adviser
- Administrator
- School head/protection lead
- Mental-health/Care Center personnel
- Bullying, child-protection, mental-health/safety, and CAR/CICL procedure templates

### Phase 4 — Governance and reporting

- Comprehensive audit trail
- Retention and records management
- Minimized/de-identified reports
- Due-date escalation and workload analytics
- Procedure validation and user-acceptance testing

This sequencing preserves working modules and reduces the risk of mixing major privacy, workflow, and UI changes into one deployment.

---

# Final recommendation

Do not treat the current `pending → read → in_review → resolved` workflow as sufficient for bullying, child-protection, mental-health, or high-risk safety cases.

Use the current concern record and dashboard as the foundation, then incrementally add:

1. Secure case access and attachments
2. Complete classification and immediate-risk screening
3. Structured assessment and assignment
4. Applicable special procedure
5. Intervention/referral and coordination records
6. Repeatable follow-up
7. Controlled closure, aftercare, reopening, and archive

Implementation should begin only after the school approves the proposed workflow, role boundaries, privacy model, and procedure mappings.
