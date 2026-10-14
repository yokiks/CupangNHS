# Sprint 0 — Student Concern Governance and Workflow Baseline

**Project:** Cupang NHS Student Concern Tracking Management System  
**Sprint:** 0 — Readiness, terminology, governance, and approval  
**Prepared:** October 4, 2026  
**Status:** **Draft for School Approval**  
**Implementation status:** No application code or database schema changes have been made

## 1. Purpose

This document is the Sprint 0 decision baseline for the Student Concern improvement program.

It defines the proposed:

- Canonical category keys and seven student-facing groups
- Student-facing category descriptions
- Policy and school-procedure catalog
- Category-to-procedure suggestions
- Special classifications and procedure suggestions
- Severity definitions
- Immediate-safety questions and alert rules
- Lifecycle stages and transition rules
- Roles, permissions, and case-access boundaries
- Confidentiality levels
- Parent/guardian/adviser coordination rules
- Closure, withdrawal, reopening, and archive concepts
- Existing-data migration rules
- Approval decisions required before feature implementation

This is an operational and software-design proposal. It does not replace official school policy, professional assessment, the Data Protection Officer’s review, legal advice, or applicable DepEd/Schools Division instructions.

---

# 2. Sprint 0 outcome

Sprint 0 is complete only when authorized school stakeholders approve or revise the items marked **For School Approval**.

The implementation team should not finalize database constraints, role permissions, urgent-alert recipients, disclosure behavior, or closure requirements until those decisions are approved.

## Proposed approval owners

| Decision area | Recommended approving/reviewing authority |
| --- | --- |
| Guidance workflow and severity | Guidance Office lead and School Head |
| Bullying procedure | School Head, designated anti-bullying personnel, and CPC/Learner Protection representatives |
| Child-protection procedure | Child Protection Committee and School Head |
| Mental-health workflow | Qualified guidance/mental-health personnel and School Head |
| Emergency instructions | School Head and designated safety/emergency personnel |
| Parent/adviser disclosure | Guidance Office, CPC where applicable, and Data Protection Officer/privacy representative |
| Role/access matrix | School Head, system owner, Guidance Office, and Data Protection Officer |
| Retention/archive | Records officer/system owner and Data Protection Officer, consistent with applicable rules |
| Existing `general` migration | Guidance Office and records owner |
| Final policy mapping | Authorized school/DepEd policy owners; legal review when needed |

---

# 3. Governing design principles

1. The student selects a concern category, not a law, risk level, diagnosis, or professional classification.
2. The original category selected by the student is preserved.
3. Counselor classifications do not overwrite the original student category.
4. One case may have multiple applicable policies/procedures.
5. Automatic mappings are initial suggestions only.
6. Authorized personnel confirm, add, or remove procedures after assessment.
7. Removing or overriding a suggestion requires a recorded reason.
8. High-Risk classification requires authorized professional judgment.
9. Urgent safety indicators trigger immediate routing but do not automatically create a final diagnosis.
10. Access is based on both role permission and case-level authorization.
11. Internal findings and student-safe summaries are separate.
12. Parent/guardian/adviser contact is not automatic for every concern.
13. Closure, withdrawal, reopening, and archive are separate events.
14. Historical records are migrated and preserved, not deleted.
15. Data processing and disclosure should follow transparency, legitimate purpose, proportionality, minimum necessary access, and appropriate security.

---

# 4. Canonical concern category data dictionary

The `key` is the proposed stable machine-readable value. Labels may be updated without changing the key.

| Key | Canonical label | Student-facing group | Proposed student-friendly description | Initial routing intent |
| --- | --- | --- | --- | --- |
| `academic` | Academic concern | Academic & Career | Difficulties with subjects, schoolwork, grades, learning needs, or academic support | Guidance intervention |
| `career_college` | Career/college concern | Academic & Career | Questions or concerns about career choices, senior high pathways, college, training, or future plans | Guidance/career intervention |
| `attendance` | Attendance concern | Attendance & Financial/Social | Absences, tardiness, difficulty attending school, or attendance-related support | Guidance intervention and appropriate attendance coordination |
| `financial_social` | Financial/social concern | Attendance & Financial/Social | Financial difficulty or social circumstances affecting school participation or well-being | Guidance intervention and assessed support/referral |
| `family` | Family concern | Family & Relationships | Family circumstances or relationships affecting the student’s school life or well-being | Guidance intervention; safeguarding assessment when indicated |
| `peer_relationship` | Peer relationship | Family & Relationships | Friendship, conflict, isolation, belonging, or other peer relationship concerns | Guidance intervention; assess for bullying/harassment when indicated |
| `bullying` | Bullying | Bullying, Harassment & Discrimination | Repeated or serious behavior that causes fear, harm, exclusion, humiliation, or an unsafe learning environment, including online behavior | Anti-Bullying intake and protective assessment |
| `harassment` | Harassment | Bullying, Harassment & Discrimination | Unwanted behavior, comments, contact, or conduct that causes distress, fear, humiliation, or an unsafe environment | Safeguarding/Child Protection assessment |
| `discrimination` | Discrimination | Bullying, Harassment & Discrimination | Unfair or harmful treatment related to identity, background, condition, belief, or another protected/personal characteristic | Safeguarding/Child Protection assessment |
| `behavioral` | Behavioral concern | Behavioral & Well-being | Behavior affecting learning, relationships, safety, or school participation | Guidance intervention; assess other procedures when indicated |
| `mental_emotional_wellbeing` | Mental/emotional well-being | Behavioral & Well-being | Emotional distress, stress, anxiety, low mood, coping difficulty, or another well-being concern | Mental-health/well-being assessment and support |
| `child_protection` | Child protection | Child Protection & Safety | Suspected abuse, neglect, exploitation, violence, or another concern requiring child-protection review | Immediate Child Protection/CPC routing as required |
| `safety` | Safety concern | Child Protection & Safety | A threat, dangerous situation, unsafe environment, or concern about immediate or future safety | Safety screening and urgent routing when indicated |
| `other` | Other | Other | A concern that does not clearly fit the listed choices | Guidance triage; student must provide additional detail |

## Category rules

- Exactly one original canonical category is required per submitted concern.
- The original category is immutable after submission except through a controlled correction process that preserves the previous value and reason.
- Counselor special classifications are stored separately and can be multiple.
- `other` requires `other_category_detail`.
- Student-visible group names are organizational only and are not stored as the case category.
- Involved-person role selections made by the student are preliminary and may be professionally confirmed later without deleting the original submission.

## Items for school approval

- Final student-friendly wording in English/Filipino as needed.
- Whether senior-high/college wording matches the school’s actual programs.
- Whether harassment and discrimination require additional category definitions under current local procedures.
- Whether anonymous/non-account reporting is required through this system or handled by another official channel.

---

# 5. Policy and school-procedure catalog

The system should distinguish legal/policy references from operational school procedures. A legal reference explains why a procedure may apply; the procedure defines what authorized personnel do in the case-management system.

## Proposed catalog

| Key | Name | Type | Student visible by default | Purpose in the system |
| --- | --- | --- | --- | --- |
| `guidance_intervention` | Guidance Intervention | School procedure | Yes | Standard guidance assessment, support, and monitored action |
| `career_guidance` | Career and College Guidance | School procedure | Yes | Career/pathway counseling and related support |
| `attendance_coordination` | Attendance Support and Coordination | School procedure | Yes | Guidance/adviser/authorized attendance coordination when appropriate |
| `support_services_referral` | School/Community Support Referral | Referral procedure | Yes, short text | Assessed referral for financial/social or related support |
| `anti_bullying` | Anti-Bullying Procedure | School/DepEd procedure | Yes | Complaint intake, protective action, assessment/investigation, intervention, resolution, and appeal/monitoring as applicable |
| `child_protection` | Child Protection/CPC Procedure | School/DepEd procedure | Yes | Child-protection routing, safeguards, CPC action, and proper referral |
| `safeguarding` | Safeguarding Review | School procedure | Yes | Assessment and protective routing for harassment, discrimination, abuse indicators, or other learner-protection concerns |
| `mental_health_support` | Mental Health and Well-Being Support | School procedure | Yes | School-based assessment/support by authorized qualified personnel |
| `mental_health_referral` | Mental-Health Professional Referral | Referral procedure | Yes, short text | Controlled referral to an appropriate qualified service/provider |
| `safety_response` | School Safety Response | School procedure | Yes | Immediate or planned safety action and safeguards |
| `emergency_referral` | Emergency/Urgent Referral | Referral procedure | Yes, approved emergency text | Immediate escalation under the approved emergency protocol |
| `car_cicl_management` | CAR/CICL Management Procedure | DepEd/school procedure | Limited/appropriate wording | Management of a child-at-risk or child in conflict with the law under the applicable procedure |
| `parent_guardian_coordination` | Parent/Guardian Coordination | Supporting procedure | Conditional | Documented coordination only when appropriate and authorized |
| `adviser_coordination` | Adviser Coordination | Supporting procedure | Conditional | Minimum-necessary task/coordination for an assigned adviser |
| `aftercare` | Follow-Up and Aftercare | School procedure | Yes | Continued monitoring/support after intervention, referral, or closure |

## Legal/policy reference records

| Key | Reference | Proposed link/use |
| --- | --- | --- |
| `ra_10173` | RA 10173 — Data Privacy Act of 2012 | Privacy, security, confidentiality, access, disclosure, and retention governance |
| `ra_10627` | RA 10627 — Anti-Bullying Act of 2013 | Anti-Bullying procedure reference |
| `revised_irr_ra_10627_2025` | Revised IRR of RA 10627 | Current anti-bullying procedure validation reference |
| `do_40_2012` | DepEd Order No. 40, s. 2012 — Child Protection Policy | Child Protection/CPC procedure reference |
| `do_55_2013` | DepEd Order No. 55, s. 2013 | Historical/requested Anti-Bullying implementing reference; apply together with current revisions |
| `do_18_2015` | DepEd Order No. 18, s. 2015 — CAR/CICL | CAR/CICL procedure reference |
| `ra_11036` | RA 11036 — Mental Health Act | Mental-health rights/support/referral reference |
| `ra_12080` | RA 12080 — Basic Education Mental Health and Well-Being Promotion Act | School-based mental-health and well-being services reference |
| `irr_ra_12080` | IRR of RA 12080 | Care Center, referral, services, and aftercare implementation reference |
| `do_006_2026` | DepEd Order No. 006, s. 2026 — ESMLE | Current learner-rights/safe-learning-environment validation reference |

## Student-facing display rule

Students see:

- A short support/protection title
- A plain-language description
- What they can expect next
- Optional “Why is this applicable?” references

Students do not:

- Select a law
- Confirm a legal determination
- Select severity
- Select a professional classification
- View internal procedure checklists

---

# 6. Category-to-procedure suggestion matrix

These are initial software suggestions. They are not final legal conclusions.

| Original category | Suggested procedures | Conditional additional procedures |
| --- | --- | --- |
| Academic concern | Guidance Intervention | Mental Health Support, Adviser Coordination, or Parent/Guardian Coordination after assessment |
| Career/college concern | Career and College Guidance | Guidance Intervention |
| Attendance concern | Guidance Intervention; Attendance Support and Coordination | Parent/Guardian Coordination; Child Protection; Support Services Referral after assessment |
| Financial/social concern | Guidance Intervention; School/Community Support Referral | Child Protection or Safeguarding after assessment |
| Family concern | Guidance Intervention | Child Protection, Safeguarding, Mental Health Support, or Parent/Guardian Coordination when appropriate |
| Peer relationship | Guidance Intervention | Anti-Bullying, Safeguarding, Child Protection, or Safety Response after assessment |
| Bullying | Anti-Bullying Procedure | Child Protection, Safety Response, Mental Health Support, Parent/Guardian Coordination, or Emergency Referral as indicated |
| Harassment | Safeguarding Review; Child Protection assessment | Anti-Bullying, Safety Response, Mental Health Support, or Emergency Referral as indicated |
| Discrimination | Safeguarding Review; Child Protection assessment | Anti-Bullying, Safety Response, or Mental Health Support as indicated |
| Behavioral concern | Guidance Intervention | CAR/CICL, Child Protection, Safety Response, Mental Health Support, or Parent/Guardian Coordination after assessment |
| Mental/emotional well-being | Mental Health and Well-Being Support | Mental-Health Professional Referral, Safety Response, Emergency Referral, or Parent/Guardian Coordination when appropriate |
| Child protection | Child Protection/CPC Procedure | Safety Response, Emergency Referral, Mental Health Support, or proper external referral |
| Safety concern | School Safety Response | Emergency Referral, Child Protection, Anti-Bullying, or Mental Health Support as indicated |
| Other | Guidance triage | Any applicable procedure after assessment |

## Override rules

- Suggested procedures start with `suggested` status.
- An authorized assessor changes them to `confirmed`, `removed`, or leaves them pending during triage.
- A manually added procedure records the selecting user and reason.
- Removing a suggested procedure requires a reason.
- High-Risk classification automatically suggests `safety_response`; it does not automatically prove that every emergency action applies.
- Safety-gate triggers can create an urgent alert before the procedure-confirmation step.

---

# 7. Special classification data dictionary

| Key | Label | Definition for system use | Suggested procedure |
| --- | --- | --- | --- |
| `bullying` | Bullying | Authorized assessment determines that the case should be handled under the applicable Anti-Bullying procedure | Anti-Bullying Procedure |
| `child_protection` | Child Protection | Abuse, neglect, exploitation, violence, or another protection matter requiring CPC/proper protection handling | Child Protection/CPC Procedure |
| `mental_health` | Mental Health | The case requires a mental-health/well-being support or referral pathway | Mental Health Support; referral when necessary |
| `safety_risk` | Safety Risk | The case presents an immediate or ongoing safety threat requiring safeguards or urgent action | Safety Response; emergency referral when necessary |
| `harassment` | Harassment | The assessed facts require harassment/safeguarding handling | Safeguarding/Child Protection procedure |
| `discrimination` | Discrimination | The assessed facts require discrimination/safeguarding handling | Safeguarding/Child Protection procedure |
| `car_cicl` | CAR/CICL | The learner meets the applicable management criteria under the approved CAR/CICL procedure | CAR/CICL Management Procedure |

## Classification rules

- Zero, one, or multiple special classifications may be active.
- Only authorized roles may add, remove, or confirm a classification.
- Every classification records the assessor, date, and reason.
- Removal deactivates the classification and records a reason; it does not erase history.
- The original student category remains unchanged.
- Classification changes generate an audit event.

---

# 8. Severity model

Students do not select severity.

## General Concern

### Proposed operational definition

A concern that can be addressed through routine guidance support and does not currently show indicators requiring urgent protection, emergency action, or a higher level of coordinated response.

### Default response

- Guidance intervention
- Normal response deadline
- Follow-up as assessed

## Moderate Concern

### Proposed operational definition

A concern requiring coordinated or continuing intervention because of its impact, persistence, recurrence, complexity, or need for appropriate parent/guardian/adviser involvement, but which is not currently classified as requiring immediate emergency action.

### Default response

- Guidance intervention
- Assigned case owner
- Documented coordination decision
- Structured follow-up
- Referral when assessed

## High-Risk Concern

### Proposed operational definition

A concern involving immediate or serious risk of harm, suspected abuse, self-harm/suicide risk, violence, serious threat, severe protection concern, or another circumstance requiring immediate intervention, safeguarding, or authorized referral.

### Default response

- Immediate authorized notification/acknowledgment
- Assigned qualified/authorized owner or team
- Safety/protection action
- Appropriate referral
- Short response deadline
- Continuing monitoring and controlled closure

## Severity fields

- Severity
- Severity rationale
- Assessor
- Assessment timestamp
- Immediate-danger indicators
- Response deadline
- Follow-up deadline
- Confidentiality level
- Next review date

## Severity rules

- Severity must be set during structured assessment.
- Safety-gate triggers may temporarily mark `urgent_pending_assessment` before final severity.
- Downgrading High-Risk requires a reason and appropriate authorization.
- Severity history is preserved.
- Severity alone does not replace special classification or procedure confirmation.

## For school approval

- Exact response time for each severity.
- Which roles may assign or downgrade High-Risk.
- Whether Moderate always requires an assigned follow-up date.
- Whether High-Risk requires School Head/CPC acknowledgment in every case or only specified case types.

---

# 9. Immediate safety gate

## Proposed student questions

The final language should be reviewed by qualified school personnel and tested for student comprehension.

1. **Are you or someone else in immediate danger right now?**
2. **Is anyone thinking about self-harm or suicide, or has anyone recently attempted to hurt themselves?**
3. **Has there been violence, a serious threat, or access to something that could cause serious harm?**
4. **Do you suspect that a student is being abused, neglected, exploited, or seriously harmed?**
5. **Does this concern require urgent help before the next school day?**
6. **Is there another urgent safety issue that authorized school personnel need to know immediately?**

Response options:

- Yes
- No
- I am not sure
- Prefer to explain in the description, where appropriate

## Trigger rule

- `Yes` triggers an urgent alert.
- `I am not sure` places the submission in priority triage and may trigger an alert depending on the approved rule.
- Category alone may suggest a priority review but should not substitute for the safety answers and counselor assessment.
- The student cannot dismiss the approved emergency information card after an affirmative immediate-danger answer without seeing it.

## Proposed urgent-alert record

- Concern ID
- Triggering question(s), stored with restricted access
- Alert classification
- Alerted recipients/role
- Alerted timestamp
- Acknowledged by/at
- Initial action
- Escalation timestamp/status

## Proposed student emergency card

> If anyone is in immediate danger, contact the school’s approved emergency contact or local emergency services now. Submitting this form does not guarantee an immediate response. You may continue submitting so authorized school personnel can review the concern.

The exact contacts, hours, and helpline information are **For School Approval**. The system should use centrally configured content so contacts can be updated without editing multiple components.

## Current official context to validate

DepEd announced the strengthened Learners TeleSafe Contact Center Helpline `#33733` in May 2026 with linkage to the National Center for Mental Health crisis hotline. The school must confirm whether and how this should appear in the production emergency card and what local contacts take priority.

---

# 10. Proposed lifecycle and transition matrix

## Lifecycle stages

| Key | Label | Meaning |
| --- | --- | --- |
| `submitted` | Submitted | Concern received and preserved |
| `urgent_pending_ack` | Urgent — Awaiting Acknowledgment | Safety gate triggered and authorized acknowledgment is pending |
| `triage` | Initial Triage | Submission is being screened and routed |
| `assessment` | Initial Assessment | Authorized assessment is in progress |
| `active_intervention` | Intervention in Progress | Guidance/protection/support actions are active |
| `referred` | Referred | A controlled referral is active or awaiting acceptance |
| `follow_up` | Follow-Up | Follow-up/aftercare is active |
| `closure_review` | Closure Review | Required outcomes and risk disposition are being checked |
| `closed` | Closed | Authorized closure completed |

Archive is not a lifecycle stage. It is represented by separate records-management fields.

## Allowed normal transitions

| From | Allowed next stages | Required conditions |
| --- | --- | --- |
| `submitted` | `urgent_pending_ack`, `triage` | Submission saved; urgent route if safety gate triggers |
| `urgent_pending_ack` | `triage`, `assessment` | Authorized acknowledgment and initial action recorded |
| `triage` | `assessment`, `active_intervention` | Owner/authorized assessor assigned; intervention may begin immediately when required |
| `assessment` | `active_intervention`, `referred`, `follow_up`, `closure_review` | Assessment, severity, and applicable procedures recorded |
| `active_intervention` | `referred`, `follow_up`, `closure_review` | Action/status history current; required disposition recorded |
| `referred` | `active_intervention`, `follow_up`, `closure_review` | Referral status/acceptance/outcome recorded as applicable |
| `follow_up` | `active_intervention`, `referred`, `closure_review` | Follow-up outcome and remaining risk recorded |
| `closure_review` | `closed`, previous active stage | Closure requirements satisfied or review returns case for further action |
| `closed` | `assessment`, `active_intervention`, `follow_up` | Authorized reopening record with reason |

## Transition restrictions

- No direct `submitted → closed` transition.
- High-Risk cannot close without urgent-risk disposition.
- A confirmed procedure may add procedure-specific closure requirements.
- Referral does not automatically close the school case.
- Parent email does not count as completed coordination without a coordination outcome record.
- Archive is unavailable while the case is active unless an approved exceptional records procedure exists.
- All transitions are enforced by the API and logged.

## Legacy-status compatibility

| Current status | Proposed initial lifecycle mapping |
| --- | --- |
| `pending` | `submitted` or `triage`, depending on approved migration logic |
| `read` | `triage` |
| `in_review` | `assessment` or `active_intervention`; requires migration review |
| `resolved` | `closed_legacy` review marker or `closed` with `legacy_incomplete_closure = true` |
| `deleted` | Separate archive state preserving previous lifecycle status |

The exact mapping for `in_review` and `resolved` is **For School Approval**. Structured assessment and closure facts should not be invented for historical cases.

---

# 11. Closure, withdrawal, reopening, and archive definitions

## Closure

A professional case decision that the active school case can end after required risk, intervention, referral, follow-up, and procedure items are disposed.

Required proposed fields:

- Closure reason
- Case outcome
- Intervention disposition
- Referral disposition
- Follow-up disposition
- Residual risk
- Student-safe closing summary
- Authorized closer
- Closure timestamp

## Withdrawal request

A request by the reporting student to stop or withdraw their participation/report. It does not erase the record or automatically stop safeguarding obligations.

Required proposed fields:

- Requested by/at
- Reason
- Decision
- Decided by/at
- Decision explanation
- Continuing school action, if applicable

## Reopening

An authorized return of a closed case to an active stage because of new information, recurring concerns, incomplete action, or another approved reason.

Required proposed fields:

- Reason
- Reopened by/at
- Target active stage
- New/linked information

## Archive

A records-management state applied according to approved retention/access policy. Archive does not mean resolved, withdrawn, or deleted.

Required proposed fields:

- Archived by/at
- Archive reason
- Retention/disposition reference
- Prior lifecycle status

## For school approval

- Who may approve withdrawal requests.
- Who may close/reopen each case type.
- Procedure-specific closure requirements.
- Retention durations and final disposition.
- Whether students may see the withdrawal decision rationale in full or a student-safe version.

---

# 12. Proposed confidentiality levels

These levels control default access. They do not replace case-specific judgment or legal requirements.

| Key | Label | Default access intent |
| --- | --- | --- |
| `standard_restricted` | Standard Restricted | Assigned guidance personnel and specifically authorized operational roles |
| `sensitive` | Sensitive | Assigned guidance personnel plus explicitly granted authorized collaborators |
| `highly_restricted` | Highly Restricted | Named authorized protection/mental-health personnel only; access is case-specific |

## Proposed defaults

- General academic/career concerns: `standard_restricted`
- Moderate cases: at least `standard_restricted`, elevated when content requires it
- Bullying/harassment/discrimination: `sensitive`
- Child protection: `highly_restricted`
- Mental-health cases: `sensitive` or `highly_restricted` based on assessment
- High-Risk safety cases: `highly_restricted` until assessed

## Visibility sections

Separate data into:

1. Original student submission
2. Student-safe updates
3. Internal assessment/findings
4. Procedure-specific restricted records
5. Referral and disclosure records
6. Audit metadata

The student should never receive sections 3–5 by default.

---

# 13. Role and access matrix

Role permission defines what a person may do. A case assignment/access grant defines which case they may do it on.

| Capability | Student | Guidance Counselor | Adviser | Administrator | CPC/Protection | School Head/Lead | Mental-Health/Care Center | Auditor/Records |
| --- | --- | --- | --- | --- | --- | --- | --- | --- |
| Submit concern | Own submission | On behalf only if approved | No | No | No | No | No | No |
| View original submission | Own case, student-safe scope | Assigned/authorized cases | Minimum assigned coordination facts | No default narrative access | Assigned protection cases | Assigned/escalated cases | Assigned cases | Metadata/record scope as approved |
| View internal assessment | No | Assigned/authorized | No | No default | Assigned protection scope | Escalated/approved scope | Assigned mental-health scope | Only if specifically authorized |
| Set severity | No | Yes, authorized | No | No | If approved/qualified for assigned cases | Review/acknowledge where approved | If approved/qualified for assigned cases | No |
| Add classification | No | Yes | No | No | Protection classifications in assigned cases | Review where approved | Mental-health/safety classifications in assigned cases | No |
| Confirm procedures | No | Yes | No | No | Assigned protection procedures | Where approval is required | Assigned mental-health procedures | No |
| Assign case/access | No | Limited team assignment if approved | No | Technical grant only under approved process | No unless designated lead | Yes where policy requires | No unless designated lead | No |
| Record intervention | No | Yes | Assigned task only | No | Assigned protection actions | Assigned action/approval | Assigned support actions | No |
| Create referral | No | Yes | No | No | Protection referral as authorized | As authorized | Mental-health referral as authorized | No |
| Record coordination | No | Yes | Assigned adviser task | No | Assigned protection coordination | As authorized | Assigned care coordination | No |
| Complete follow-up | Student response only | Yes | Assigned task only | No | Assigned protection follow-up | As authorized | Assigned aftercare | No |
| Close case | No | Yes under approved rules | No | No | Assigned protection closure/approval | Where required | Assigned closure recommendation | No |
| Reopen case | Request/re-report | Authorized | No | No | Authorized protection cases | Authorized | Authorized assigned cases | No |
| Archive records | No | No by default | No | Records function only | No | Oversight only | No | Yes under approved policy |
| View audit | Own access history if policy provides | Case audit for assigned case | Own actions | Security/admin metadata | Assigned case audit | Oversight scope | Assigned case audit | Approved audit scope |

## Important access rules

- Administrator status does not automatically grant narrative access.
- Adviser access is task-specific and minimum necessary.
- CPC access is case-specific.
- Involved students do not automatically receive full case access.
- External agencies/providers normally do not receive portal accounts; use controlled referral/handoff records.
- Every sensitive view, download, export, disclosure, assignment, and access grant is audited.

## For school approval

- Exact named positions filling each role.
- Whether the Guidance Counselor may grant access or only the School Head/designated lead may do so.
- Who acts when no qualified mental-health personnel are available on site.
- Auditor/records access scope.
- Emergency break-glass access rules, notification, and review.

---

# 14. Parent/guardian/adviser coordination baseline

Coordination is a professional decision, not an automatic category action.

## Required decision record

- Coordination needed: yes/no/deferred
- Coordination type
- Reason
- Approving/authorizing role when required
- Person contacted
- Minimum information disclosed
- Method
- Date/time
- Delivery/contact result
- Outcome
- Agreed action
- Next action

## Proposed safeguards

- The system does not email a parent immediately upon submission.
- The counselor first records why coordination is appropriate.
- Child-protection/safety cases may require a different sequence under the approved procedure.
- Adviser access is limited to the coordination task.
- Email templates minimize sensitive content and may request an in-person/secure discussion instead of including full case details.
- Email failure is recorded as failed delivery, not successful coordination.

## For school approval

- Cases where parent/guardian contact is mandatory, discretionary, delayed, or restricted.
- Approved content for email/SMS/phone/in-person contact.
- Whether the current email template discloses too much by including the concern title/category.
- Adviser notification rules.

---

# 15. Existing-data migration baseline

## Category migration

| Legacy value | Proposed canonical mapping | Decision status |
| --- | --- | --- |
| `academic` | `academic` | Recommended |
| `behavioral` | `behavioral` | Recommended |
| `safety` | `safety` | Recommended |
| `other` | `other` | Recommended |
| `general` | Preserve as legacy pending review | **For School Approval** |

## `general` options for approval

### Option A — Preserve as a legacy category

- Create inactive/read-only `general_legacy` category.
- Existing cases keep that value.
- New cases cannot select it.
- Counselors may formally correct individual cases with a recorded reason.

### Option B — Map to Other

- Map every historical `general` case to `other`.
- Preserve the old value in migration/audit metadata.
- This is simpler but may misrepresent historical student intent.

### Recommended option

**Option A** is safer because it avoids silent recategorization.

## Status migration

- Preserve every `concern_status_history` record.
- Add new lifecycle status separately before retiring the old enum.
- Record migration source and timestamp.
- Do not fabricate structured assessments, severity, classifications, or closure facts for historical cases.
- Mark historical resolved cases as requiring legacy closure review if they become active again.

## Report migration

- Preserve existing notes, findings, recommendations, and closing remarks.
- Treat them as legacy narrative documentation.
- Preserve the original counselor ID and timestamps.
- Do not parse free text into structured assessment fields automatically.

## Follow-up migration

- Preserve `follow_up_required`.
- Create an “unscheduled legacy follow-up requirement” queue for `true` records.
- Do not invent due dates or outcomes.

## Archive migration

- Convert legacy `deleted` to separate archive fields.
- Restore/preserve the last non-deleted lifecycle status from status history.
- Preserve who performed the legacy archive through history.

## Migration verification

- Before/after counts by category and status
- All concern IDs preserved
- All attachment and involved-student relationships preserved
- All report and status-history relationships preserved
- Exception list for every ambiguous record
- Backup and rollback/forward-fix documentation

---

# 16. Notification and escalation baseline

## Proposed notification classes

| Event | Default recipient | Sensitivity rule |
| --- | --- | --- |
| New routine concern | Authorized triage group | Do not broadcast narrative |
| Urgent safety alert | Approved urgent responders | Restricted; minimum necessary content |
| Urgent acknowledgment overdue | Escalation role | No student narrative in generic notification |
| Assignment | Assigned personnel | Case link and task only |
| Procedure task | Assigned role/team | Only procedure/task scope |
| Referral update | Referrer/assigned owner | Minimal details |
| Coordination result | Assigned owner | Minimal details |
| Follow-up due/overdue | Assigned owner; escalation role when overdue | No sensitive narrative |
| Student status update | Reporting student | Student-safe language only |
| Closure/reopening | Reporting student and authorized team as approved | Student-safe closure summary |

## Proposed escalation controls

- Each urgent alert has an acknowledgment deadline.
- Each severity has an approved response deadline.
- Each follow-up has an owner and due date.
- Escalations are role/user scoped rather than system-wide broadcasts.
- Every notification delivery attempt and acknowledgment is auditable.

## For school approval

- Urgent acknowledgment time.
- Escalation recipient order.
- After-hours behavior.
- Whether SMS/phone integration is required or the first release remains in-app/email.

---

# 17. Proposed student-facing policy cards

These drafts are short operational descriptions, not legal text.

## Guidance Intervention

> Your concern will be reviewed by authorized school personnel who can provide guidance, support, and appropriate next steps.

## Anti-Bullying Support

> Your report will be reviewed under the school’s learner-protection and anti-bullying procedures. Authorized personnel may assess safety, gather necessary information, and provide appropriate intervention.

Optional references: RA 10627 and applicable DepEd Anti-Bullying rules.

## Child Protection Support

> This concern may require child-protection review. Access will be limited to authorized personnel, and appropriate protective or referral steps may be taken.

Optional reference: DepEd Child Protection Policy.

## Mental Health and Well-Being Support

> Your concern will be handled carefully by authorized school personnel. Appropriate mental-health or well-being support and referral may be arranged when necessary.

Optional references: RA 11036 and RA 12080.

## Safety Support

> Authorized school personnel will review the safety concern and determine whether immediate protection, school action, or referral is needed.

## Safeguarding Review

> Authorized personnel will assess the concern and determine the appropriate protection, guidance, or referral procedure.

## Privacy qualification

Avoid absolute claims such as “completely confidential.” Recommended wording:

> Information will be handled by authorized personnel and shared only as needed for appropriate support, protection, referral, or other lawful school responsibilities.

---

# 18. Proposed database/reference keys summary

## Category groups

- `academic_career`
- `attendance_financial_social`
- `family_relationships`
- `bullying_harassment_discrimination`
- `behavioral_wellbeing`
- `child_protection_safety`
- `other`

## Severity

- `general`
- `moderate`
- `high_risk`

## Temporary urgent state

- `urgent_pending_assessment`

## Special classifications

- `bullying`
- `child_protection`
- `mental_health`
- `safety_risk`
- `harassment`
- `discrimination`
- `car_cicl`

## Lifecycle

- `submitted`
- `urgent_pending_ack`
- `triage`
- `assessment`
- `active_intervention`
- `referred`
- `follow_up`
- `closure_review`
- `closed`

## Procedure decision

- `suggested`
- `confirmed`
- `removed`
- `completed`

## Confidentiality

- `standard_restricted`
- `sensitive`
- `highly_restricted`

---

# 19. Conflicts with the current implementation

| Current behavior | Sprint 0 decision direction |
| --- | --- |
| Five-category MySQL enum | Move to canonical category reference records with 14 active categories |
| `general` is selectable | Remove from new student choices; preserve historical cases pending approved migration |
| Student can archive own concern | Replace with withdrawal request; archive becomes records-only action |
| `resolved` is enough to end case | Require closure review and structured closure record |
| `deleted` is stored as a status | Separate archive metadata from lifecycle |
| One counselor report contains all review data | Preserve narrative but add structured domain records |
| Follow-up is a boolean | Add repeatable follow-up records |
| Any authenticated user can read report by ID | Enforce ownership/case access and separate student-safe/internal views |
| Uploads are publicly served | Require authenticated, case-authorized download |
| Two application roles | Add permission sets and case-level access grants |
| Frequency count is called flagged-student activity | Rename/clarify as an activity indicator, never a risk determination |
| Parent email is a direct action | Require structured coordination decision and delivery/outcome record |
| Status notifications may include case titles | Minimize sensitive notification content based on recipient |

---

# 20. Sprint 0 approval checklist

Each item should be marked Approved, Approved with Changes, or Deferred by the appropriate authority.

## Categories and student experience

- [ ] Approve the seven group names.
- [ ] Approve all 14 canonical category labels and keys.
- [ ] Approve student-facing descriptions.
- [ ] Approve the required Other detail.
- [ ] Approve whether another-language version is required.

## Policy/procedure mapping

- [ ] Approve the procedure catalog.
- [ ] Approve category-to-procedure suggestions.
- [ ] Approve classification-to-procedure suggestions.
- [ ] Approve student policy-card text.
- [ ] Confirm the current DepEd/Division sources that must govern each procedure.

## Assessment and severity

- [ ] Approve General, Moderate, and High-Risk definitions.
- [ ] Approve who may set/downgrade severity.
- [ ] Approve response and acknowledgment deadlines.
- [ ] Approve confidentiality defaults.

## Safety gate

- [ ] Approve student safety questions.
- [ ] Approve urgent-alert recipients.
- [ ] Approve emergency instructions and contact information.
- [ ] Approve after-hours behavior.
- [ ] Approve handling of “I am not sure.”

## Roles/access

- [ ] Approve named role owners.
- [ ] Approve the permission matrix.
- [ ] Approve case-access grant authority.
- [ ] Approve CPC/adviser/administrator/mental-health boundaries.
- [ ] Approve emergency break-glass access, if any.

## Coordination

- [ ] Approve when parent/guardian contact is required, optional, delayed, or restricted.
- [ ] Approve adviser coordination rules.
- [ ] Approve minimum email/SMS/phone/in-person disclosure templates.

## Lifecycle and records

- [ ] Approve lifecycle stages and transition matrix.
- [ ] Approve closure requirements.
- [ ] Approve withdrawal and reopening rules.
- [ ] Approve archive/retention responsibilities.

## Migration

- [ ] Approve preservation of `general` as `general_legacy`.
- [ ] Approve legacy status mappings.
- [ ] Approve treatment of historical resolved cases.
- [ ] Approve unscheduled legacy follow-up review.

---

# 21. Recommended decisions

Unless school authorities direct otherwise, the implementation plan recommends:

1. Preserve old `general` concerns as an inactive `general_legacy` category.
2. Do not allow students to archive active cases.
3. Make withdrawal a request requiring review.
4. Separate internal assessment from student-visible updates.
5. Use role permission plus case assignment/access grant.
6. Do not grant administrators default access to narratives.
7. Use `highly_restricted` by default for child-protection and urgent safety cases.
8. Require a recorded reason to remove automatic procedure suggestions.
9. Require a structured coordination decision before parent/adviser contact.
10. Treat historical `resolved` cases as legacy closures without inventing missing assessment/closure data.
11. Require case reassessment when a legacy closed case is reopened.
12. Implement critical authorization and protected-file work before exposing the expanded student intake.

---

# 22. Official sources reviewed for this baseline

- National Privacy Commission — Data Privacy Act: <https://privacy.gov.ph/data-privacy-act/>
- National Privacy Commission — IRR of the Data Privacy Act: <https://privacy.gov.ph/implementing-rules-regulations-data-privacy-act-2012/>
- DepEd Order No. 40, s. 2012 — Child Protection Policy: <https://www.deped.gov.ph/wp-content/uploads/2012/05/DO_s2012_40.pdf>
- DepEd Order No. 55, s. 2013: <https://www.deped.gov.ph/wp-content/uploads/2013/12/DO_s2013_55.pdf>
- Revised IRR of RA 10627: <https://www.deped.gov.ph/wp-content/uploads/Anti-bullying-IRR-Clean-version-as-of-25-March-2025_1.pdf>
- DepEd Order No. 18, s. 2015 — CAR/CICL: <https://www.deped.gov.ph/2015/05/18/do-18-s-2015-deped-guidelines-and-procedures-on-the-management-of-children-at-risk-car-and-children-in-conflict-with-the-law-cicl/>
- RA 11036 — Mental Health Act: <https://lawphil.net/statutes/repacts/ra2018/ra_11036_2018.html>
- IRR of RA 12080: <https://www.deped.gov.ph/wp-content/uploads/IRR_R.A.-12080_MENTAL-HEALTH-ACT-1.pdf>
- DepEd Order No. 006, s. 2026 — Guidelines on Ensuring a Safe and Motivating Learning Environment: <https://www.deped.gov.ph/wp-content/uploads/DO_s2026_006r.pdf>
- DepEd Learners TeleSafe announcement, May 2026: <https://www.deped.gov.ph/2026/05/11/angara-deped-telesafe-helpline-may-direct-link-na-sa-national-center-for-mental-health-hotline/>

---

# 23. Sprint 0 exit gate

Sprint 0 exits to Sprint 1 when:

- The 14-category dictionary and seven groups are approved.
- The procedure catalog and initial mappings are approved or have named owners for final revision.
- Severity definitions and authorized assessors are approved.
- Urgent-alert recipients, deadlines, and emergency instructions are approved.
- Role/access and confidentiality boundaries are approved.
- Lifecycle, closure, withdrawal, reopening, and archive rules are approved.
- The `general` migration rule is approved.
- Parent/adviser disclosure rules are approved.
- Any unresolved item has a named owner and does not block Sprint 1 security work.

Sprint 1 security issues that do not depend on unresolved policy decisions have been implemented. The category/policy schema and student workflow must not be finalized until the applicable Sprint 0 decisions are approved.
