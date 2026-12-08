import { supabase, rpc } from './supabase'
import { uploadConcernAttachment, shrinkImage } from './storage'

// The guidance counselor's case work on Supabase (slice 4). The database
// functions live in supabase/migrations/20261208000800_counselor_workflow.sql
// and return the same JSON the Express routes did.

const orNull = value => (value === '' || value === undefined ? null : value)
const isoOrNull = value => {
  if (!value) return null
  const date = new Date(value)
  return Number.isNaN(date.getTime()) ? value : date.toISOString()
}

// ---------------------------------------------------------------------------
// Queue, status, reports
// ---------------------------------------------------------------------------
// filters: the ConcernList URL params (status, lifecycleStage, archiveState,
// category, severity, classification, assigneeId, dueStatus, sortBy, sortOrder)
export const listCaseQueue = (filters = {}) => rpc('list_case_queue', {
  p_status: orNull(filters.status),
  p_lifecycle_stage: orNull(filters.lifecycleStage),
  p_archive_state: orNull(filters.archiveState),
  p_category: orNull(filters.category),
  p_severity: orNull(filters.severity),
  p_classification: orNull(filters.classification),
  p_assignee_id: orNull(filters.assigneeId),
  p_due_status: orNull(filters.dueStatus),
  p_sort_by: filters.sortBy || 'created_at',
  p_sort_order: filters.sortOrder || 'DESC',
})

export const updateConcernStatus = (concernId, status) =>
  rpc('update_concern_status', { p_concern_id: concernId, p_status: status })

export const getCaseReport = concernId => rpc('get_case_report', { p_concern_id: concernId })

export const saveCaseReport = (concernId, { adminNotes, findings, recommendations, closingRemarks, followUpRequired }) =>
  rpc('save_case_report', {
    p_concern_id: concernId,
    p_admin_notes: orNull(adminNotes),
    p_findings: orNull(findings),
    p_recommendations: orNull(recommendations),
    p_closing_remarks: orNull(closingRemarks),
    p_follow_up_required: Boolean(followUpRequired),
  })

export const acknowledgeUrgentAlert = (alertId, initialAction) =>
  rpc('acknowledge_urgent_alert', { p_alert_id: alertId, p_initial_action: initialAction })

export const generateConcernReport = ({ startDate, endDate, status, category } = {}) =>
  rpc('generate_concern_report', {
    p_start_date: orNull(startDate), p_end_date: orNull(endDate),
    p_status: orNull(status), p_category: orNull(category),
  })

export const getFlaggedStudents = schoolYearId =>
  rpc('get_flagged_students', { p_school_year_id: schoolYearId ? Number(schoolYearId) : null })

// Was GET /api/school-years.
export const listSchoolYears = async () => {
  const { data, error } = await supabase.from('school_years').select('id, label, status').order('label', { ascending: false })
  if (error) throw error
  return data
}

// ---------------------------------------------------------------------------
// Assignees, assessment, classifications, assignments, procedures
// ---------------------------------------------------------------------------
export const listAssignableUsers = () => rpc('list_assignable_users')
export const listSpecialClassifications = () => rpc('list_special_classifications')

export const getAssessment = concernId => rpc('get_assessment', { p_concern_id: concernId })
export const saveAssessment = (concernId, form) => rpc('save_assessment', {
  p_concern_id: concernId,
  p_severity: orNull(form.severity),
  p_severity_rationale: form.severityRationale,
  p_immediate_safety_review_completed: Boolean(form.immediateSafetyReviewCompleted),
  p_immediate_danger_indicators: form.immediateDangerIndicators || [],
  p_assessment_summary: form.assessmentSummary,
  p_confidentiality_level: orNull(form.confidentialityLevel),
  p_response_due_at: isoOrNull(form.responseDueAt),
})

export const getClassifications = concernId => rpc('get_classifications', { p_concern_id: concernId })
export const saveClassifications = (concernId, classifications) =>
  rpc('save_classifications', { p_concern_id: concernId, p_classifications: classifications })

export const getAssignments = concernId => rpc('get_assignments', { p_concern_id: concernId })
export const createAssignment = (concernId, assignedUserId, reason) =>
  rpc('create_assignment', { p_concern_id: concernId, p_assigned_user_id: orNull(assignedUserId), p_reason: reason })

export const getProcedures = concernId => rpc('get_procedures', { p_concern_id: concernId })
export const saveProcedureDecision = (concernId, procedureKey, decision, reason) =>
  rpc('save_procedure_decision', { p_concern_id: concernId, p_procedure_key: procedureKey, p_decision: decision, p_reason: orNull(reason) })

// ---------------------------------------------------------------------------
// Interventions, referrals, coordination
// ---------------------------------------------------------------------------
export const getInterventions = concernId => rpc('get_interventions', { p_concern_id: concernId })
export const getReferrals = concernId => rpc('get_referrals', { p_concern_id: concernId })
export const getCoordination = concernId => rpc('get_coordination', { p_concern_id: concernId })

export const createIntervention = (concernId, form) => rpc('create_intervention', {
  p_concern_id: concernId,
  p_intervention_type: form.interventionType,
  p_plan: form.plan,
  p_responsible_user_id: orNull(form.responsibleUserId),
  p_target_outcome: form.targetOutcome,
  p_safeguards: orNull(form.safeguards),
  p_status: form.status || 'planned',
  p_outcome: orNull(form.outcome),
})
export const updateIntervention = (concernId, interventionId, { status, outcome }) =>
  rpc('update_intervention', { p_concern_id: concernId, p_intervention_id: interventionId, p_status: status, p_outcome: orNull(outcome) })

export const createReferral = (concernId, form) => rpc('create_referral', {
  p_concern_id: concernId,
  p_destination_type: orNull(form.destinationType),
  p_destination_name: form.destinationName,
  p_urgency: orNull(form.urgency),
  p_reason: form.reason,
  p_information_disclosed: form.informationDisclosed,
  p_authority_or_consent_note: form.authorityOrConsentNote,
  p_next_action: orNull(form.nextAction),
})
export const updateReferral = (concernId, referralId, { status, changeReason, outcome, nextAction }) =>
  rpc('update_referral', {
    p_concern_id: concernId, p_referral_id: referralId, p_status: status,
    p_change_reason: changeReason, p_outcome: orNull(outcome), p_next_action: orNull(nextAction),
  })

export const createCoordination = (concernId, form) => rpc('create_coordination', {
  p_concern_id: concernId,
  p_coordination_type: orNull(form.coordinationType),
  p_person_contacted: form.personContacted,
  p_contact_method: form.contactMethod,
  p_reason: form.reason,
  p_information_disclosed: form.informationDisclosed,
  p_authority_or_consent_note: form.authorityOrConsentNote,
  p_delivery_status: form.deliveryStatus || 'pending',
  p_outcome: orNull(form.outcome),
  p_agreed_action: orNull(form.agreedAction),
})
export const updateCoordination = (concernId, coordinationId, { deliveryStatus, outcome, agreedAction }) =>
  rpc('update_coordination', {
    p_concern_id: concernId, p_coordination_id: coordinationId, p_delivery_status: deliveryStatus,
    p_outcome: orNull(outcome), p_agreed_action: orNull(agreedAction),
  })

// Emails the parents/guardians through the notify-parent Edge Function.
// Throws with the function's message when no email went out (503) or the
// request was refused; every attempt is still recorded as coordination.
export const notifyParent = async (concernId, { reason, informationDisclosed, authorityOrConsentNote }) => {
  const { data, error } = await supabase.functions.invoke('notify-parent', {
    body: { concernId, reason, informationDisclosed, authorityOrConsentNote },
  })
  if (error) {
    let message = 'Email failed; delivery attempts were recorded.'
    try {
      message = (await error.context.json())?.message || message
    } catch {
      // Network failure: no body to read.
    }
    throw new Error(message)
  }
  return data
}

// ---------------------------------------------------------------------------
// Follow-ups
// ---------------------------------------------------------------------------
export const getCaseFollowUps = concernId => rpc('get_case_follow_ups', { p_concern_id: concernId })
export const getMyFollowUpQueue = queue => rpc('get_my_follow_up_queue', { p_queue: queue || 'all' })

export const createFollowUp = (concernId, form) => rpc('create_follow_up', {
  p_concern_id: concernId,
  p_assigned_owner_id: orNull(form.assignedOwnerId),
  p_due_at: isoOrNull(form.dueAt),
  p_contact_type: form.contactType,
  p_next_action: form.nextAction,
  p_student_visible: Boolean(form.studentVisible),
  p_student_note: orNull(form.studentNote),
})
export const updateFollowUp = (concernId, followUpId, form) => rpc('update_follow_up', {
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
})
export const completeFollowUp = (concernId, followUpId, form) => rpc('complete_follow_up', {
  p_concern_id: concernId,
  p_follow_up_id: followUpId,
  p_progress_outcome: form.progressOutcome,
  p_remaining_risk: form.remainingRisk,
  p_next_action: form.nextAction,
  p_next_follow_up_at: isoOrNull(form.nextFollowUpAt),
})

// ---------------------------------------------------------------------------
// Messages (students and counselors)
// ---------------------------------------------------------------------------
export const getConcernMessages = concernId => rpc('get_concern_messages', { p_concern_id: concernId })

// Files go to concern-attachments/<concern id>/ first; the message and its
// files are then saved together, so a refused message records no files.
export const postConcernMessage = async (concernId, { body, internal, files }) => {
  const uploaded = []
  for (const file of files || []) {
    const prepared = await shrinkImage(file)
    uploaded.push(await uploadConcernAttachment(concernId, prepared))
  }
  return rpc('post_concern_message', {
    p_concern_id: concernId,
    p_body: body,
    p_internal: Boolean(internal),
    p_files: uploaded,
  })
}

// ---------------------------------------------------------------------------
// Closure, reopening, withdrawal decisions, records archive
// ---------------------------------------------------------------------------
export const getCaseDisposition = concernId => rpc('get_case_disposition', { p_concern_id: concernId })
export const reviewClosure = concernId => rpc('review_closure', { p_concern_id: concernId })
export const closeConcern = (concernId, form) => rpc('close_concern', {
  p_concern_id: concernId,
  p_closure_reason: form.closureReason,
  p_case_outcome: form.caseOutcome,
  p_intervention_disposition: form.interventionDisposition,
  p_referral_disposition: form.referralDisposition,
  p_follow_up_disposition: form.followUpDisposition,
  p_residual_risk: form.residualRisk,
  p_student_safe_summary: form.studentSafeSummary,
})
export const reopenConcern = (concernId, { reason, targetStage }) =>
  rpc('reopen_concern', { p_concern_id: concernId, p_reason: reason, p_target_stage: orNull(targetStage) })
export const decideWithdrawal = (concernId, requestId, { decision, decisionNote, studentDecisionNote, continuingSchoolAction }) =>
  rpc('decide_withdrawal', {
    p_concern_id: concernId, p_request_id: requestId, p_decision: decision,
    p_decision_note: decisionNote, p_student_decision_note: studentDecisionNote,
    p_continuing_school_action: continuingSchoolAction,
  })
export const archiveConcern = (concernId, reason) => rpc('archive_concern', { p_concern_id: concernId, p_reason: reason })
export const unarchiveConcern = (concernId, reason) => rpc('unarchive_concern', { p_concern_id: concernId, p_reason: orNull(reason) })
