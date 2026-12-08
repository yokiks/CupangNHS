// Saves for run(). Each returns { key, perform, events?, closureReview? };
// see createCaseWorkspace. perform gets the workspace's rpc and concernId, so
// the save goes through the same client as the case it reloads.

const orNull = (value) => (value === '' || value === undefined ? null : value)

// The panel's report notes.
export const saveReport = ({ adminNotes, findings, recommendations, closingRemarks, followUpRequired }) => ({
  key: 'save-report',
  perform: ({ rpc, concernId }) => rpc('save_case_report', {
    p_concern_id: concernId,
    p_admin_notes: orNull(adminNotes),
    p_findings: orNull(findings),
    p_recommendations: orNull(recommendations),
    p_closing_remarks: orNull(closingRemarks),
    p_follow_up_required: Boolean(followUpRequired),
  }),
})

export const acknowledgeUrgentAlert = (alertId, initialAction) => ({
  key: 'acknowledge-alert',
  perform: ({ rpc }) => rpc('acknowledge_urgent_alert', { p_alert_id: alertId, p_initial_action: initialAction }),
})

const isoOrNull = (value) => {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toISOString()
}

// ---------------------------------------------------------------------------
// Assessment
// ---------------------------------------------------------------------------
// form.immediateDangerIndicators is a list of strings.
export const saveAssessment = (form) => ({
  key: 'save-assessment',
  perform: ({ rpc, concernId }) => rpc('save_assessment', {
    p_concern_id: concernId,
    p_severity: orNull(form.severity),
    p_severity_rationale: form.severityRationale,
    p_immediate_safety_review_completed: Boolean(form.immediateSafetyReviewCompleted),
    p_immediate_danger_indicators: form.immediateDangerIndicators || [],
    p_assessment_summary: form.assessmentSummary,
    p_confidentiality_level: orNull(form.confidentialityLevel),
    p_response_due_at: isoOrNull(form.responseDueAt),
  }),
})

// ---------------------------------------------------------------------------
// Follow-ups. These also refresh the counselor's follow-up queue.
// ---------------------------------------------------------------------------
const FOLLOW_UP_EVENTS = ['followups:refresh', 'notifications:refresh']

export const scheduleFollowUp = (form) => ({
  key: 'schedule-follow-up',
  events: FOLLOW_UP_EVENTS,
  perform: ({ rpc, concernId }) => rpc('create_follow_up', {
    p_concern_id: concernId,
    p_assigned_owner_id: orNull(form.assignedOwnerId),
    p_due_at: isoOrNull(form.dueAt),
    p_contact_type: form.contactType,
    p_next_action: form.nextAction,
    p_student_visible: Boolean(form.studentVisible),
    p_student_note: orNull(form.studentNote),
  }),
})

export const updateFollowUp = (followUpId, form) => ({
  key: `follow-up-${followUpId}`,
  events: FOLLOW_UP_EVENTS,
  perform: ({ rpc, concernId }) => rpc('update_follow_up', {
    p_concern_id: concernId,
    p_follow_up_id: followUpId,
    p_assigned_owner_id: orNull(form.assignedOwnerId),
    p_due_at: isoOrNull(form.dueAt),
    p_status: form.status || 'scheduled',
    p_reason: form.reason,
    p_contact_type: orNull(form.contactType),
    p_next_action: orNull(form.nextAction),
    p_student_visible: Boolean(form.studentVisible),
    p_student_note: orNull(form.studentNote),
  }),
})

export const completeFollowUp = (followUpId, form) => ({
  key: `follow-up-${followUpId}`,
  events: FOLLOW_UP_EVENTS,
  perform: ({ rpc, concernId }) => rpc('complete_follow_up', {
    p_concern_id: concernId,
    p_follow_up_id: followUpId,
    p_progress_outcome: form.progressOutcome,
    p_remaining_risk: form.remainingRisk,
    p_next_action: form.nextAction,
    p_next_follow_up_at: isoOrNull(form.nextFollowUpAt),
  }),
})

// ---------------------------------------------------------------------------
// Closure, reopening, withdrawal decisions, records archive
// ---------------------------------------------------------------------------
// The result becomes useCase().closureReview.
export const reviewClosure = () => ({
  key: 'review-closure',
  closureReview: true,
  perform: ({ rpc, concernId }) => rpc('review_closure', { p_concern_id: concernId }),
})

export const closeCase = (form) => ({
  key: 'close-case',
  perform: ({ rpc, concernId }) => rpc('close_concern', {
    p_concern_id: concernId,
    p_closure_reason: form.closureReason,
    p_case_outcome: form.caseOutcome,
    p_intervention_disposition: form.interventionDisposition,
    p_referral_disposition: form.referralDisposition,
    p_follow_up_disposition: form.followUpDisposition,
    p_residual_risk: form.residualRisk,
    p_student_safe_summary: form.studentSafeSummary,
  }),
})

export const reopenCase = ({ reason, targetStage }) => ({
  key: 'reopen-case',
  perform: ({ rpc, concernId }) => rpc('reopen_concern', { p_concern_id: concernId, p_reason: reason, p_target_stage: orNull(targetStage) }),
})

export const decideWithdrawal = (requestId, { decision, decisionNote, studentDecisionNote, continuingSchoolAction }) => ({
  key: `withdrawal-${requestId}`,
  perform: ({ rpc, concernId }) => rpc('decide_withdrawal', {
    p_concern_id: concernId, p_request_id: requestId, p_decision: decision,
    p_decision_note: decisionNote, p_student_decision_note: studentDecisionNote,
    p_continuing_school_action: continuingSchoolAction,
  }),
})

export const archiveCase = (reason) => ({
  key: 'archive-case',
  perform: ({ rpc, concernId }) => rpc('archive_concern', { p_concern_id: concernId, p_reason: reason }),
})

export const unarchiveCase = (reason) => ({
  key: 'unarchive-case',
  perform: ({ rpc, concernId }) => rpc('unarchive_concern', { p_concern_id: concernId, p_reason: orNull(reason) }),
})
