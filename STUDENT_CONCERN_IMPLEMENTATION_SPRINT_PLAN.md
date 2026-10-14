# Cupang NHS Student Concern Improvement — Phase-by-Phase Sprint Plan

**Source plan:** `Cupang_NHS_Student_Concern_Improvement_Plan.md`  
**Related audit:** `STUDENT_CONCERN_LIFECYCLE_AUDIT.md`  
**Planning date:** October 4, 2026  
**Status:** Sprint 0 governance baseline prepared for school review; Sprints 1–10 engineering work implemented and automated verification passed; stakeholder UAT and production rollout pending  

## 1. Delivery approach

This plan evolves the current concern submission/tracking portal into a structured student concern case-management process without rebuilding the application.

The work is divided into **seven phases: one readiness sprint (Sprint 0) followed by ten proposed implementation sprints (Sprints 1–10)**. Sprint length can be adjusted to the actual team capacity. The ordering matters more than the calendar estimate.

The plan follows these principles:

- Preserve the current `concerns` records, IDs, school-year links, student profiles, notifications, status history, attachments, involved-student relationships, counselor reports, and parent-email capability.
- Make each sprint reviewable and independently testable.
- Fix privacy, authorization, and case-integrity risks before expanding access or adding sensitive workflows.
- Introduce database changes through additive migrations and controlled backfills.
- Keep the student-selected category immutable as the original category.
- Keep counselor severity, classifications, and procedures separate from the student category.
- Treat automated policy mapping as an initial suggestion, not a final legal determination.
- Require server-side authorization and transition rules; UI hiding alone is insufficient.
- Do not remove historical data.

## 2. Target lifecycle

The final target lifecycle is:

> **Concern submission → Immediate safety gate → Initial assessment and assignment → Severity classification → Special-case classification → Applicable policy/school procedure → Intervention/referral → Coordination → Follow-up → Closure review → Aftercare/reopening → Records archive**

## 3. Proposed phases and sprint summary

| Phase | Sprint | Main outcome |
| --- | --- | --- |
| Phase 0 — Readiness | Sprint 0 | Approved data dictionary, workflow, access matrix, and migration rules |
| Phase 1 — Security and foundations | Sprint 1 | Critical authorization, file protection, credential, and case-integrity fixes |
| Phase 1 — Security and foundations | Sprint 2 | Canonical categories and centralized policy/procedure mapping |
| Phase 2 — Student intake | Sprint 3 | Seven-group progressive category selection and student policy card |
| Phase 2 — Student intake | Sprint 4 | Incident details, involved-person roles, and immediate safety gate |
| Phase 3 — Counselor case workflow | Sprint 5 | Structured assessment, severity, assignment, classifications, and procedures |
| Phase 3 — Counselor case workflow | Sprint 6 | Structured intervention, referral, and coordination records |
| Phase 4 — Continuing case management | Sprint 7 | Follow-up records, queues, reminders, and escalation |
| Phase 4 — Continuing case management | Sprint 8 | Controlled closure, reopening, withdrawal, and records archive |
| Phase 5 — Specialized operations | Sprint 9 | CPC/adviser/admin/mental-health access, specialized procedures, audit, and reporting |
| Phase 6 — Release | Sprint 10 | Migration rehearsal, security regression, UAT, training, and controlled rollout |

---

# Phase 0 — Readiness and approval

## Sprint 0 — Workflow, terminology, and governance baseline

### Sprint goal

Approve the operational definitions and rules that the application will enforce before database or feature implementation begins.

### Deliverables

1. Approved 14-category data dictionary.
2. Approved seven-group student UI structure.
3. Approved severity definitions:
   - General
   - Moderate
   - High-Risk
4. Approved special classifications:
   - Bullying
   - Child Protection
   - Mental Health
   - Safety Risk
   - Harassment
   - Discrimination
   - CAR/CICL
5. Approved policy/procedure catalog and short student-facing descriptions.
6. Approved category-to-suggested-procedure mapping.
7. Approved special-classification-to-procedure mapping.
8. Approved role and case-access matrix.
9. Approved lifecycle transition matrix.
10. Approved handling for existing `general` concerns.
11. Approved closure, withdrawal, reopening, archive, retention, and disclosure rules.
12. Approved immediate-safety questions and school emergency instructions.

### Proposed seven-group structure

| Student-facing group | Canonical categories stored in the database |
| --- | --- |
| Academic & Career | Academic concern; Career/college concern |
| Attendance & Financial/Social | Attendance concern; Financial/social concern |
| Family & Relationships | Family concern; Peer relationship |
| Bullying, Harassment & Discrimination | Bullying; Harassment; Discrimination |
| Behavioral & Well-being | Behavioral concern; Mental/emotional well-being |
| Child Protection & Safety | Child protection; Safety concern |
| Other | Other |

### Initial category-to-procedure suggestions

| Canonical category | Initial suggested support/procedure |
| --- | --- |
| Academic concern | Guidance intervention |
| Career/college concern | Guidance/career intervention |
| Attendance concern | Guidance intervention; attendance coordination when appropriate |
| Financial/social concern | Guidance intervention; appropriate school/community support referral when assessed |
| Family concern | Guidance intervention; safeguarding or referral when assessment requires it |
| Peer relationship | Guidance intervention |
| Bullying | Anti-Bullying procedure; Child Protection procedure when applicable |
| Harassment | Safeguarding/Child Protection procedure subject to assessment |
| Discrimination | Safeguarding/Child Protection procedure subject to assessment |
| Behavioral concern | Guidance intervention; CAR/CICL or Child Protection procedure when classified |
| Mental/emotional well-being | Mental-health and well-being procedure; appropriate referral when necessary |
| Child protection | Child Protection Committee/proper child-protection referral procedure |
| Safety concern | School safety procedure; urgent/emergency referral when necessary |
| Other | Guidance triage; procedure determined after assessment |

### Special-classification-to-procedure suggestions

| Special classification | Suggested procedure activation |
| --- | --- |
| Bullying | Anti-Bullying procedure |
| Child Protection | CPC/Child Protection procedure |
| Mental Health | Mental-health support/referral procedure |
| Safety Risk | Safety/emergency procedure |
| Harassment | Safeguarding/Child Protection procedure as applicable |
| Discrimination | Safeguarding/Child Protection procedure as applicable |
| CAR/CICL | CAR/CICL management procedure |

### Decisions required before Sprint 1

- Who is allowed to classify a case as High-Risk?
- Which roles may view mental-health and child-protection notes?
- Who acknowledges urgent safety alerts?
- Who may close and reopen each special-case type?
- When may parent/guardian notification be delayed or restricted?
- What is the approved handling of old `general` cases?
- What are the school-approved emergency contact instructions?
- What data-retention rules apply to concerns and attachments?

### Acceptance criteria

- Every category has a stable key, label, group, student description, and active/inactive state.
- Every procedure has an approved short name, internal description, and student-safe description.
- The role/access and lifecycle matrices are signed off by authorized school stakeholders.
- No coding begins until the Sprint 0 decisions that affect schema and authorization are approved.

---

# Phase 1 — Security and platform foundations

## Sprint 1 — Critical privacy, authorization, and case integrity

### Sprint goal

Remove the highest-risk privacy and workflow weaknesses before adding more sensitive case data.

### Backend scope

Modify:

- `server/middleware/authMiddleware.js`
- `server/app.js`
- `server/server.js`
- `server/routes/concernRoutes.js`
- `server/controllers/concernController.js`
- `server/controllers/reportController.js`
- `server/routes/studentRoutes.js`
- `server/controllers/studentController.js`
- `server/services/sseManager.js`

### Frontend scope

Modify:

- `src/context/AuthContext.jsx`
- `src/components/concerns/StudentConcernDetail.jsx`
- `src/components/concerns/CounselorReviewPanel.jsx`
- `src/components/concerns/ConcernCard.jsx`
- `src/components/concerns/ConcernList.jsx`
- `src/components/NotificationFab.jsx`
- `src/components/concerns/ConcernReport.jsx`

### Required changes

1. Enforce ownership/case authorization on concern detail/report reads.
2. Split internal counselor response data from student-safe response data.
3. Replace public static attachment access with authenticated download endpoints.
4. Validate concern attachment extensions and MIME types server-side.
5. Add safe download disposition and prepare a file-scan status field if scanning will be integrated later.
6. Remove the fallback JWT secret; fail production startup when required secrets are absent.
7. Remove default counselor password logging and unsafe production defaults.
8. Replace query-string JWT use for SSE with an approved safer mechanism.
9. Escape or safely render all values included in printable HTML reports.
10. Prevent students from archiving an active school case.
11. Add a student withdrawal-request concept or temporarily remove the student archive action until Sprint 8.
12. Enforce server-side status-transition rules for the legacy workflow.
13. Add security regression tests for cross-student case access and file access.

### Proposed API adjustments

- `GET /api/concerns/:id/report`
  - Counselor/authorized response: internal case view
  - Student response: permitted only for their own concern and filtered to student-safe fields
- `GET /api/concerns/:id/attachments/:attachmentId`
  - Authenticated and case-authorized download
- Disable direct unauthenticated `/uploads/<sensitive-file>` access for concern evidence and enrollment documents.

### Tests

- A student cannot retrieve another student’s concern by ID.
- A student cannot receive internal findings or counselor-only notes.
- An involved student does not automatically receive full case access.
- An unauthenticated request cannot download a concern attachment.
- An unauthorized authenticated request cannot download a concern attachment.
- A counselor with authorized access can download the attachment.
- Invalid attachment types are rejected.
- The server refuses unsafe production secret configuration.
- A student cannot archive an active concern.
- Invalid lifecycle transitions are rejected by the API.

### Acceptance criteria

- All critical authorization tests pass.
- Sensitive uploads are no longer publicly accessible.
- Internal notes are never included in the student DTO.
- No default password is logged.
- Production cannot run with a placeholder JWT secret.
- Active-case integrity is enforced on the server.

### Sprint review gate

No new sensitive workflow fields should proceed to production until Sprint 1 security acceptance criteria pass.

---

## Sprint 2 — Canonical categories and centralized policy/procedure mapping

### Sprint goal

Create the reusable data foundation for all 14 categories and multiple suggested/confirmed procedures without duplicating policy text across UI components.

### Proposed migrations

Use the next available migration numbers at implementation time. Proposed logical migrations:

- `create_concern_categories`
- `create_policies_and_procedures`
- `create_category_policy_mappings`
- `create_special_classifications`
- `create_classification_policy_mappings`
- `add_category_id_to_concerns`
- `backfill_existing_concern_categories`

### Proposed tables

#### `concern_categories`

- `id`
- `key`
- `label`
- `group_key`
- `group_label`
- `student_description`
- `requires_other_detail`
- `display_order`
- `active`
- timestamps

#### `policies_and_procedures`

- `id`
- `key`
- `name`
- `type` (`law`, `deped_policy`, `school_procedure`, `referral_procedure`)
- `reference_code`
- `student_short_text`
- `internal_description`
- `active`
- timestamps

#### `category_policy_mappings`

- `category_id`
- `policy_or_procedure_id`
- `mapping_type` (`suggested`, `conditional`)
- `student_visible`
- `display_order`

#### `special_classifications`

- `id`
- `key`
- `label`
- `description`
- `active`

#### `classification_policy_mappings`

- `classification_id`
- `policy_or_procedure_id`
- `mapping_type`
- `display_order`

### Existing-data migration strategy

- Map `academic` to Academic concern.
- Map `behavioral` to Behavioral concern.
- Map `safety` to Safety concern.
- Map `other` to Other.
- Preserve `general` until the approved migration rule is available.
- Do not overwrite the legacy string immediately.
- During transition, read from `category_id` when present and fall back to the legacy `category` value.
- Produce a migration report listing every unmapped/legacy `general` concern.
- Remove or deprecate the old enum only in a later release after verification and backup.

### Backend scope

Modify:

- `server/controllers/concernController.js`
- `server/controllers/reportController.js`
- `server/controllers/schoolYearController.js`
- `server/routes/concernRoutes.js`

Proposed new modules:

- `server/controllers/concernMetadataController.js`
- `server/routes/concernMetadataRoutes.js`
- `server/services/policyMappingService.js`

### Proposed metadata APIs

- `GET /api/concern-metadata/categories`
- `GET /api/concern-metadata/categories/:categoryKey/procedures`
- Counselor-authorized metadata management may be added later if required; the first release can seed approved reference data through migrations.

### Tests

- All 14 categories exist and are active.
- Every category belongs to one of the seven approved groups.
- A category can map to multiple procedures.
- A procedure can map to multiple categories/classifications.
- Existing concerns remain queryable with their original IDs.
- Existing category filters and reports continue working through compatibility mapping.
- Legacy `general` cases are reported rather than silently recategorized.

### Acceptance criteria

- The database stores the exact canonical category selected by the student.
- Policy text is sourced from centralized records/services.
- The system supports many-to-many policy mapping.
- Historical concerns remain intact.

---

# Phase 2 — Student intake experience

## Sprint 3 — Progressive seven-group category selection

### Sprint goal

Make category selection simple for students while preserving the selected canonical category and showing automatic, student-friendly support information.

### Frontend scope

Primary component:

- `src/components/concerns/ConcernForm.jsx`

Related components/pages:

- `src/pages/Dashboard.jsx`
- `src/pages/Concerns.jsx`
- `src/components/concerns/ConcernFilters.jsx`
- `src/components/concerns/ConcernCard.jsx`
- `src/components/concerns/ConcernReport.jsx`

Proposed reusable components:

- `src/components/concerns/ConcernCategorySelector.jsx`
- `src/components/concerns/PolicySupportCard.jsx`
- `src/constants/concernUiLabels.js` only for UI labels that are not policy content

### Student flow

1. Select one of seven concern groups.
2. Select a specific canonical category from that group.
3. Automatically load a short support/protection card.
4. Optionally expand “Why is this applicable?” to see reference names.
5. Continue to title, description, people, attachments, and other details.

### UI requirements

- Do not show all 14 categories as one long list.
- Do not ask the student to select a law, procedure, classification, or severity.
- Keep the policy card inline, short, and understandable.
- Display an additional-details field when Other is selected.
- Preserve the selected specific category during form navigation and submission.
- Use the centralized metadata API instead of duplicating policy text.
- Support loading, error, keyboard, validation, and mobile states.

### Backend scope

Extend `POST /api/concerns` to validate:

- Active canonical category key/ID
- Other-category detail when required
- Compatibility during the migration period

### Tests

- The group selection shows only the categories belonging to that group.
- The selected canonical category is stored correctly.
- Policy/support information updates when the category changes.
- No student control exists for severity or professional classification.
- Other cannot be submitted without required additional detail.
- Existing dashboard and list behavior remains functional.

### Acceptance criteria

- All seven groups and 14 categories are available.
- The student completes category selection in two progressive steps.
- Applicable support text appears automatically.
- The submitted case preserves the exact category selected by the student.

---

## Sprint 4 — Incident details and immediate safety gate

### Sprint goal

Capture enough context for triage and create a safe, authorized urgent-response path without asking the student to self-diagnose severity.

### Proposed database changes

Add to `concerns` or a dedicated intake-details table:

- `incident_occurred_at`
- `incident_location`
- `other_category_detail`
- `additional_information`
- `immediate_action_required`
- `safety_gate_triggered_at`

Extend involved-person records or add a case-party model:

- Person/user identifier when known
- Display name for authorized manually entered persons when permitted
- Role (`affected_student`, `alleged_respondent`, `witness`, `other`)
- Student-submitted role versus counselor-confirmed role

Add an urgent-alert acknowledgment record:

- Concern ID
- Alert type
- Recipient/role
- Alerted at
- Acknowledged by/at
- Initial action

### Student-facing safety questions

Use approved plain-language questions covering:

- Immediate danger
- Self-harm or suicide risk
- Violence or serious threat
- Suspected abuse
- Urgent safety concern

The answers should trigger an alert for authorized personnel. They should not automatically create a final diagnosis or professional severity classification.

### Backend scope

Modify:

- `server/controllers/concernController.js`
- `server/routes/concernRoutes.js`
- `server/controllers/notificationController.js`
- `server/services/sseManager.js`

Proposed service:

- `server/services/safetyGateService.js`

### Frontend scope

Modify:

- `src/components/concerns/ConcernForm.jsx`
- `src/components/concerns/CounselorReviewPanel.jsx`
- `src/components/concerns/ConcernCard.jsx`
- `src/components/concerns/ConcernList.jsx`
- `src/components/NotificationFab.jsx`

### Notification behavior

- Urgent alerts go only to authorized roles/users.
- Student notifications must not expose sensitive classification details.
- Alert acknowledgment must be recorded.
- The dashboard must visibly separate unacknowledged urgent items.

### Tests

- A safety-triggering submission is stored without changing the student category.
- Authorized personnel receive an urgent alert.
- Unauthorized roles do not receive the urgent details.
- Alert acknowledgment is auditable.
- A non-urgent submission follows the normal queue.
- Emergency instructions appear only according to approved rules.

### Acceptance criteria

- The safety gate is operational and does not replace counselor assessment.
- Every urgent alert has a record and acknowledgment state.
- The original student submission remains unchanged and traceable.

---

# Phase 3 — Counselor case workflow

## Sprint 5 — Structured assessment, severity, assignment, classifications, and procedures

### Sprint goal

Provide the Guidance Office with the core professional assessment and routing workspace.

### Proposed database tables

#### `concern_assessments`

- `id`
- `concern_id`
- `assessor_id`
- `severity` (`general`, `moderate`, `high_risk`)
- `severity_rationale`
- Immediate-danger indicators
- `assessment_summary`
- `confidentiality_level`
- `response_due_at`
- `assessed_at`
- timestamps

#### `concern_assignments`

- `id`
- `concern_id`
- `assigned_user_id`
- `assigned_role`
- `assigned_by`
- `assigned_at`
- `ended_at`
- `reason`

#### `concern_special_classifications`

- `concern_id`
- `classification_id`
- `classified_by`
- `classification_reason`
- `classified_at`
- `active`

#### `concern_procedures`

- `concern_id`
- `policy_or_procedure_id`
- `source` (`category_suggestion`, `classification_suggestion`, `manual`)
- `decision` (`suggested`, `confirmed`, `removed`, `completed`)
- `decision_reason`
- `decided_by`
- timestamps

### Backend scope

Proposed routes:

- `GET /api/concerns/:id/assessment`
- `PUT /api/concerns/:id/assessment`
- `POST /api/concerns/:id/assignments`
- `PATCH /api/concerns/:id/assignments/:assignmentId/end`
- `PUT /api/concerns/:id/classifications`
- `GET /api/concerns/:id/procedures`
- `PUT /api/concerns/:id/procedures`

Proposed modules:

- `server/controllers/assessmentController.js`
- `server/controllers/assignmentController.js`
- `server/controllers/procedureController.js`
- `server/services/caseAccessService.js`
- `server/services/policyMappingService.js`

### Frontend scope

Refactor or extend:

- `src/components/concerns/CounselorReviewPanel.jsx`
- `src/pages/Dashboard.jsx`
- `src/components/concerns/ConcernList.jsx`
- `src/components/concerns/ConcernCard.jsx`
- `src/components/concerns/ConcernFilters.jsx`

Proposed subcomponents:

- `AssessmentSection.jsx`
- `AssignmentSection.jsx`
- `SpecialClassificationSection.jsx`
- `ApplicableProceduresSection.jsx`

### Required counselor behavior

- See the original student category without overwriting it.
- Complete immediate-safety review.
- Select severity and record rationale.
- Assign a case owner/team.
- Add one or more special classifications.
- Review suggested procedures.
- Confirm, add, or remove a procedure.
- Record a reason when overriding/removing a suggestion.
- Set response/follow-up deadline and confidentiality level.

### Lifecycle effect

Introduce the first new lifecycle stages while keeping legacy compatibility:

- `submitted`
- `triage`
- `assessed`
- `active_intervention`
- `referred`
- `follow_up`
- `closure_review`
- `closed`

A compatibility mapper can continue returning legacy labels where older components have not yet migrated.

### Tests

- Only authorized assessors can set severity.
- Students cannot set or alter severity/classification/procedures.
- Original category remains unchanged after classifications are added.
- Multiple classifications and procedures are supported.
- Removing an automatic suggestion requires a reason.
- Assignment changes are historical, not overwritten.
- High-Risk cases cannot proceed without an active authorized assignment and deadline.

### Acceptance criteria

- A counselor can complete structured triage and assessment.
- Category, severity, classifications, and procedures remain separate data concepts.
- The dashboard can filter by severity, classification, assignee, and due date.

---

## Sprint 6 — Intervention, referral, and coordination

### Sprint goal

Replace free-text-only case action tracking with structured, auditable records while preserving existing counselor narrative fields.

### Proposed database tables

#### `concern_interventions`

- `id`
- `concern_id`
- `intervention_type`
- `plan`
- `responsible_user_id`
- `target_outcome`
- `safeguards`
- `started_at`
- `completed_at`
- `status`
- `outcome`
- timestamps

#### `concern_referrals`

- `id`
- `concern_id`
- `destination_type`
- `destination_name`
- `urgency`
- `reason`
- `information_disclosed`
- `authority_or_consent_note`
- `referred_by`
- `referred_at`
- `handoff_at`
- `accepted_at`
- `status`
- `outcome`
- `next_action`
- timestamps

#### `concern_coordination`

- `id`
- `concern_id`
- `coordination_type` (`parent`, `guardian`, `adviser`, `school_head`, `other`)
- `person_contacted`
- `contact_method`
- `reason`
- `information_disclosed`
- `authorized_by`
- `coordinated_by`
- `coordinated_at`
- `delivery_status`
- `outcome`
- `agreed_action`
- timestamps

### Reuse current features

- Preserve `concern_reports.admin_notes`, `findings`, `recommendations`, and `closing_remarks` as narrative documentation.
- Reuse `notifyParent` and `mailService.js`, but create the coordination record before/after delivery and store the result.
- Reuse stored notifications and SSE events for assignments and action updates.

### Backend scope

Proposed controllers/routes:

- `interventionController.js`
- `referralController.js`
- `coordinationController.js`
- `POST/GET/PATCH /api/concerns/:id/interventions`
- `POST/GET/PATCH /api/concerns/:id/referrals`
- `POST/GET/PATCH /api/concerns/:id/coordination`

Modify:

- `server/controllers/concernController.js`
- `server/services/mailService.js`
- `server/controllers/notificationController.js`

### Frontend scope

Add sections to the counselor workspace:

- Intervention plan and action log
- Referral creation/status/outcome
- Coordination decision and history
- Parent email action connected to a coordination record

### Tests

- Interventions and referrals are restricted by case access.
- Parent/adviser contact is never automatic solely because of category or severity.
- Every parent email attempt belongs to a coordination record.
- Failed email delivery is recorded without falsely marking coordination complete.
- Referral status changes are audited.
- Student-safe views reveal only approved shared information.

### Acceptance criteria

- Counselors no longer need to use recommendations text as the only action record.
- Referral handoff and status are trackable.
- Coordination records show who disclosed what, why, when, and with what result.

---

# Phase 4 — Continuing case management

## Sprint 7 — Follow-up records, queues, and reminders

### Sprint goal

Turn the existing follow-up checkbox into repeatable scheduled follow-up work.

### Proposed database table

#### `concern_follow_ups`

- `id`
- `concern_id`
- `assigned_owner_id`
- `due_at`
- `completed_at`
- `contact_type`
- `progress_outcome`
- `remaining_risk`
- `next_action`
- `next_follow_up_at`
- `status` (`scheduled`, `due`, `completed`, `missed`, `cancelled`)
- `created_by`
- timestamps

### Migration behavior

For existing reports with `follow_up_required = true`:

- Do not invent a due date.
- Create a migration exception list or an unscheduled follow-up requirement for counselor review.
- Preserve the original boolean until migration is verified.

### Dashboard changes

Add queues for:

- My assigned follow-ups
- Due today
- Due soon
- Overdue
- High-Risk follow-up
- Unscheduled legacy follow-up requirements

### Notification changes

- Assignment notification
- Follow-up due reminder
- Overdue escalation
- Reschedule notification
- Completion/next-action event

Sensitive details should not be embedded in generic notification text.

### Backend scope

Proposed routes:

- `GET /api/follow-ups/my`
- `POST /api/concerns/:id/follow-ups`
- `PATCH /api/concerns/:id/follow-ups/:followUpId`
- `POST /api/concerns/:id/follow-ups/:followUpId/complete`

Proposed modules:

- `server/controllers/followUpController.js`
- `server/services/followUpReminderService.js`

### Frontend scope

- `src/pages/Dashboard.jsx`
- `src/components/concerns/ConcernList.jsx`
- `src/components/concerns/ConcernCard.jsx`
- `src/components/concerns/CounselorReviewPanel.jsx`
- `src/components/NotificationFab.jsx`

### Tests

- A follow-up has an owner and due date.
- Completion records outcome and remaining risk.
- Overdue state is calculated consistently.
- High-Risk overdue follow-ups escalate only to authorized roles.
- Students see only approved appointment/status information.
- The legacy follow-up flag remains traceable during migration.

### Acceptance criteria

- The dashboard reliably shows due and overdue work.
- Follow-ups form a chronology rather than overwriting a single field.
- Reminders and escalation are authorized and auditable.

---

## Sprint 8 — Controlled closure, reopening, withdrawal, and archive

> **Delivery status:** Implemented and verified on October 5, 2026. See `SPRINT_8_IMPLEMENTATION_REPORT.md` for delivered database, API, UI, access-control, migration-compatibility, and test details.

### Sprint goal

Separate case outcome from records management and prevent premature closure.

### Proposed database changes

#### `concern_closures`

- `id`
- `concern_id`
- `closure_reason`
- `case_outcome`
- `intervention_disposition`
- `referral_disposition`
- `follow_up_disposition`
- `residual_risk`
- `student_safe_summary`
- `closed_by`
- `closed_at`
- timestamps

#### `concern_reopenings`

- `id`
- `concern_id`
- `reason`
- `reopened_by`
- `reopened_at`

#### Concern archive fields

- `archived_at`
- `archived_by`
- `archive_reason`

#### Withdrawal request fields/table

- Requested by/date
- Reason
- Decision
- Decided by/date
- Decision note

### Closure rules

A case cannot close until required items are addressed:

- Assessment completed
- Active urgent risk acknowledged and disposition recorded
- Confirmed procedures reviewed
- Intervention/referral disposition recorded
- Required follow-ups completed, transferred, or explicitly disposed
- Residual risk recorded
- Student-safe closing summary prepared
- Authorized closer confirmed

Special procedures may have additional closure requirements.

### Transition rules

- `closed` is a lifecycle state.
- Withdrawal is a request and decision, not deletion.
- Archive is a records-management state, not a case outcome.
- Reopening creates history and returns the case to an approved active stage.
- Legacy `resolved` maps to closed-pending-review or closed according to the approved migration rule; it should not be silently assumed that every old resolved case has complete closure data.

### Backend scope

Proposed routes:

- `POST /api/concerns/:id/closure-review`
- `POST /api/concerns/:id/close`
- `POST /api/concerns/:id/reopen`
- `POST /api/concerns/:id/withdrawal-request`
- `PATCH /api/concerns/:id/withdrawal-request/:requestId`
- `POST /api/concerns/:id/archive`

### Frontend scope

- Closure checklist and review panel
- Student-safe closure summary
- Reopening action for authorized personnel
- Student withdrawal-request action
- Separate closed and archived filters
- Remove legacy use of `deleted` as a normal case status after migration

### Tests

- A case cannot close when mandatory items are incomplete.
- Only authorized roles can close/reopen/archive.
- Students cannot directly archive active cases.
- Withdrawal does not remove the school case history.
- Closure and reopening are fully historical.
- Archived cases remain available only to authorized records users.

### Acceptance criteria

- Resolved/closed, withdrawn, reopened, and archived have distinct meanings.
- Closure contains adequate outcome and risk disposition.
- Existing case history is preserved.

---

# Phase 5 — Specialized operations, roles, audit, and reporting

## Sprint 9 — Specialized procedures and operational governance

> **Delivery status:** Implemented and verified on October 5, 2026. See `SPRINT_9_IMPLEMENTATION_REPORT.md` for specialized roles, case-level scopes, procedure checkpoints, auditing, reports, UI, and automated test evidence.

### Sprint goal

Provide the role boundaries, procedure workspaces, auditing, and reports required to operate the full lifecycle safely.

### Role/access changes

Introduce approved roles or permission sets for:

- Guidance Counselor
- Adviser
- Administrator
- Child Protection Committee
- School head/protection lead
- Mental-health/Care Center personnel
- Optional read-only auditor/records role

Prefer granular permissions plus case-level assignments over role name alone.

### Proposed access model

- Role permission: what type of action the user may perform.
- Case assignment/access grant: which specific case the user may access.
- Confidentiality level: which data sections are visible.
- Field/section visibility: internal findings, mental-health notes, referral information, and student-safe summaries are separated.

### Proposed tables

#### `case_access`

- Concern ID
- User/team ID
- Access role/scope
- Granted by/at
- Expires/revoked at
- Reason

#### `audit_events`

- Actor ID
- Concern ID when applicable
- Event type
- Entity type/ID
- Timestamp
- Safe metadata
- Request/session context where appropriate

Do not store secrets or unnecessary sensitive narrative in audit metadata.

### Specialized procedure workspaces

Configure procedure checklists and required records for:

- Anti-Bullying
- Child Protection/CPC
- Mental Health and Well-Being
- Safety/Emergency
- CAR/CICL
- Harassment/Discrimination safeguarding

Procedure configuration should identify:

- Required role/team
- Required assessment fields
- Required actions/checkpoints
- Allowed transitions
- Closure requirements
- Notification/escalation rules

### Audit events

At minimum log:

- Case view
- Attachment download
- Export/print
- Assessment creation/change
- Severity/classification change
- Procedure confirm/remove/override
- Assignment/access grant/revocation
- Intervention/referral/coordination/follow-up actions
- Parent/adviser disclosure
- Closure/reopening/withdrawal/archive

### Reporting changes

Operational authorized reports:

- Cases by lifecycle stage
- Cases by severity
- Cases by special classification/procedure
- Urgent alerts awaiting acknowledgment
- Overdue assessments and follow-ups
- Referral status
- Closure outcomes
- Workload by authorized assignee

De-identified trend reports:

- Category trends
- School-year trends
- Average time to assessment/closure
- Follow-up completion
- Procedure/outcome trends

Avoid identifiable student lists unless required and authorized.

### Frontend scope

- Role-aware dashboard navigation
- Procedure workspace sections
- Access/assignment administration
- Audit timeline for authorized users
- Updated `ConcernReport.jsx` with internal and minimized report types
- Updated school-year and overall reports

### Tests

- Adviser can see only assigned coordination information.
- CPC sees only assigned child-protection/bullying cases and permitted sections.
- Administrator does not automatically receive all narrative access.
- Mental-health personnel see assigned mental-health/referral information only.
- Every sensitive view/download/export creates an audit event.
- De-identified reports do not expose names, LRNs, titles, or narratives.
- Procedure-specific closure requirements are enforced.

### Acceptance criteria

- Least-privilege case access is demonstrable through automated tests.
- Specialized procedure checklists and routing work end to end.
- Sensitive access and disclosure are auditable.
- Reports distinguish operational identifiable use from de-identified analysis.

---

# Phase 6 — Validation and release

## Sprint 10 — Migration rehearsal, UAT, training, and controlled rollout

### Sprint goal

Prove that the improved lifecycle works safely with existing data before production rollout.

### Migration rehearsal

1. Back up the database and upload metadata according to the approved procedure.
2. Run migrations against a production-like copy.
3. Verify row counts and foreign-key relationships.
4. Verify all legacy categories and statuses.
5. Generate the unresolved `general` category review list.
6. Verify legacy reports, status history, notifications, attachments, involved students, and school-year links.
7. Test rollback for migrations that support rollback.
8. Document forward-fix procedures for irreversible data backfills.

### Full regression scope

- Registration and login
- Account approval and revalidation
- Student concern submission
- Group/category metadata
- Safety gate
- Counselor triage and assessment
- Assignment and case access
- Procedures and classifications
- Intervention/referral/coordination
- Follow-up reminders
- Closure/reopening/withdrawal/archive
- Notifications and email delivery states
- Student profiles and school-year reports
- Attachment authorization
- Print/export security
- Legacy data compatibility

### Security validation

- Cross-student ID enumeration attempts
- Unauthorized role and case-access attempts
- Attachment URL guessing
- Internal-note response leakage
- Stored content in printable reports
- Expired/revoked access
- SSE authentication behavior
- Audit-event completeness
- Sensitive notification-content review

### UAT participants

- Guidance counselor representatives
- Administrator/records representative
- CPC/protection representative
- Adviser representative
- Mental-health/Care Center representative when available
- Student usability testers using synthetic cases
- Data Protection Officer/privacy representative

Use synthetic test cases; do not expose real sensitive student cases during training or general UAT.

### Training and operational materials

- Student intake guide
- Counselor triage/assessment guide
- High-Risk acknowledgment guide
- CPC and specialized-role guide
- Referral/coordination guide
- Follow-up and closure guide
- Privacy/access/export guide
- Incident and support escalation guide

### Rollout strategy

1. Deploy migrations and reference data during an approved maintenance window.
2. Run post-migration verification.
3. Enable staff workflow for a controlled pilot group.
4. Keep student grouped intake behind a feature flag until staff readiness is confirmed.
5. Monitor errors, urgent alerts, overdue queues, access denials, and audit events.
6. Enable all students after pilot approval.
7. Retain a documented rollback/feature-disable path.

### Acceptance criteria

- Migration verification has no unexplained data loss or relationship breakage.
- Critical and high-priority automated tests pass.
- UAT stakeholders approve their workflows and access boundaries.
- Training and operating procedures are available.
- Production monitoring and incident ownership are assigned.

### Delivery note — October 5, 2026

Sprint 10 engineering and validation artifacts are delivered. The isolated migration rehearsal passed through all 35 migrations with preserved synthetic legacy counts, zero checked orphans, and successful rollback/reapplication. The backend regression suite passed 17 files and 140 tests, the Playwright lifecycle suite passed 10 scenarios, and the production frontend build passed with 1,799 modules transformed.

The UAT checklist, operations/training runbook, environment template, rollout flags, and consolidated release-verification command are available in the repository. School stakeholder UAT, assignment of production incident owners, final go-live approval, backup execution, and production rollout remain external human governance actions and are intentionally recorded as pending.

---

# 4. Cross-sprint technical workstreams

## 4.1 Backend/API

Existing modules to reuse and evolve:

- `server/routes/concernRoutes.js`
- `server/controllers/concernController.js`
- `server/controllers/reportController.js`
- `server/controllers/notificationController.js`
- `server/controllers/studentController.js`
- `server/middleware/authMiddleware.js`
- `server/services/sseManager.js`
- `server/services/mailService.js`

Recommended new domain modules:

- Metadata/policy mapping
- Case access
- Safety gate
- Assessment
- Assignment
- Procedures/classifications
- Intervention
- Referral
- Coordination
- Follow-up
- Closure/reopening/withdrawal/archive
- Audit events

Avoid turning `concernController.js` into a larger monolithic controller. New lifecycle areas should use focused controllers/services while keeping existing endpoints compatible during migration.

## 4.2 Frontend

Existing modules to preserve and evolve:

- `src/pages/Dashboard.jsx`
- `src/components/concerns/ConcernForm.jsx`
- `src/components/concerns/ConcernList.jsx`
- `src/components/concerns/ConcernCard.jsx`
- `src/components/concerns/ConcernFilters.jsx`
- `src/components/concerns/CounselorReviewPanel.jsx`
- `src/components/concerns/StudentConcernDetail.jsx`
- `src/components/concerns/ConcernReport.jsx`
- `src/components/NotificationFab.jsx`
- `src/pages/StudentProfile.jsx`

`CounselorReviewPanel.jsx` should be decomposed into focused sections as the workflow expands. The existing modal can remain the initial container, but a dedicated case workspace route may become preferable if the number of sections makes the modal difficult to use. That decision should be based on the Sprint 5 prototype rather than assumed in advance.

## 4.3 Database

Continue using Knex migrations and MySQL.

Migration rules:

- Add before removing.
- Backfill before enforcing non-null constraints.
- Preserve legacy columns until compatibility is verified.
- Produce exception reports for ambiguous mappings.
- Use transactions for multi-table case actions where supported.
- Add indexes for category, lifecycle status, severity, assignee, due dates, classifications, and active/archived state.
- Avoid storing policy/procedure text in multiple tables or UI constants.

## 4.4 Notifications

Extend the current notification system instead of replacing it.

New event types should include:

- Urgent alert
- Urgent acknowledgment
- Case assignment
- Procedure assignment
- Referral created/accepted/updated
- Coordination delivery result
- Follow-up due/overdue
- Closure review requested
- Case closed/reopened
- Withdrawal decision

Notification messages should be role-aware and should not contain unnecessary sensitive facts.

## 4.5 Testing

Each sprint must include:

- Migration tests where schema/data changes occur
- Controller/service integration tests
- Negative authorization tests
- Student-safe response tests
- Frontend component or E2E coverage for the changed workflow
- Regression tests for current submission, notifications, reports, and school-year behavior

---

# 5. Definition of done for every sprint

A sprint is complete only when:

- Approved acceptance criteria are implemented.
- Backend authorization is enforced and tested.
- Database migration and rollback/forward-fix notes exist.
- Existing data compatibility is verified.
- Student-safe and internal data boundaries are tested.
- Error and empty states are handled.
- Accessibility and mobile behavior are checked for changed UI.
- Automated tests pass.
- No unrelated module is rebuilt.
- Documentation is updated.
- The sprint demo is approved before dependent work begins.

---

# 6. Major dependencies and risks

## Policy/governance dependencies

- Approved school procedures and role owners
- CPC membership/authority
- Mental-health/Care Center routing
- Emergency instructions and contact points
- Parent/adviser disclosure rules
- Data retention and archive rules
- Approved treatment of existing `general` cases

## Technical risks

- MySQL enum migration behavior for legacy categories/statuses
- Sensitive files already present in the public uploads directory
- Existing tests may encode behavior that must now be prohibited
- The current counselor dashboard is already large and may require component decomposition
- Email success does not equal completed coordination
- Server-Sent Events authentication needs a safe design compatible with the current deployment
- Historical `resolved` cases do not contain structured closure data

## Operational risks

- Too many new fields could slow counselor response if introduced at once.
- Automatic policy suggestions may be mistaken for final legal conclusions unless clearly labeled.
- Frequency-based student flags may create stigma if treated as risk.
- Notifications may disclose sensitive case information if templates are not minimized.
- Specialized roles may be created without clear real-world responsibility assignments.

### Mitigation

- Use phased feature flags.
- Pilot with synthetic cases and a small authorized staff group.
- Keep assessment forms concise and conditionally reveal procedure-specific fields.
- Require human confirmation of suggestions.
- Review permissions with the Data Protection Officer and school leadership.
- Do not enable a workflow until its real-world owner and procedure are approved.

---

# 7. Recommended approval checkpoints

| Checkpoint | Required approval before continuing |
| --- | --- |
| After Sprint 0 | Categories, mappings, roles, severity, lifecycle, emergency, disclosure, retention |
| After Sprint 1 | Security and privacy regression results |
| After Sprint 2 | Data migration/backfill report and centralized mappings |
| After Sprint 4 | Student intake and urgent-safety workflow |
| After Sprint 5 | Counselor assessment, severity, assignment, and procedure routing |
| After Sprint 8 | Complete case lifecycle and closure rules |
| After Sprint 9 | Specialized-role access and audit evidence |
| Before production | Migration rehearsal, UAT, training, and rollout approval |

---

# 8. Recommended starting point

The first implementation sprint should **not** begin with the category UI alone.

Recommended order:

1. Complete Sprint 0 decisions.
2. Implement Sprint 1 privacy and case-integrity fixes.
3. Build the Sprint 2 canonical category/policy foundation.
4. Then expose the Sprint 3 grouped category experience to students.

This prevents the application from collecting more sensitive, highly classified case data through endpoints and file paths that still have known authorization weaknesses.

---

# 9. Final planned outcome

At completion, the existing Cupang NHS system will retain its working account, enrollment, school-year, concern, notification, profile, attachment, and reporting foundations while supporting:

- Seven-group progressive student category selection
- Fourteen canonical categories
- Automatic student-friendly support/policy information
- Immediate safety screening and authorized acknowledgment
- Structured counselor assessment
- General/moderate/high-risk classification
- Multiple professional special classifications
- Suggested and counselor-confirmed procedures
- Case assignment and case-level access
- Structured interventions and referrals
- Controlled parent/guardian/adviser coordination
- Repeatable follow-up records and overdue queues
- Controlled closure, withdrawal, reopening, and archive
- Specialized CPC/adviser/admin/mental-health permissions
- Protected attachments and student-safe case views
- Comprehensive sensitive-access and action auditing
- Authorized operational reporting and de-identified trends

No implementation should start until the Sprint 0 governance decisions and the overall sprint plan have been reviewed and approved.
