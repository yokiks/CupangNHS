import { rpc } from './supabase'

// Case governance on Supabase (slice 7b): specialized-staff access grants,
// the scoped case workspace, procedure checkpoints, the case audit trail and
// print logging. The functions live in
// supabase/migrations/20261208001300_governance.sql and return the JSON the
// Express /api/governance routes did.

export const listSpecializedStaff = () => rpc('list_specialized_staff')
export const getMyAssignedCases = () => rpc('get_my_assigned_cases')
export const getCaseWorkspace = concernId => rpc('get_case_workspace', { p_concern_id: concernId })

export const getCaseGrants = concernId => rpc('get_case_grants', { p_concern_id: concernId })
// Granting and revoking access, and updating checkpoints, are run() actions
// in lib/caseWorkspace.

export const getProcedureCheckpoints = (concernId, procedureKey) =>
  rpc('get_procedure_checkpoints', { p_concern_id: concernId, p_procedure_key: procedureKey })

export const getCaseAudit = concernId => rpc('get_case_audit', { p_concern_id: concernId })

// eventType: 'case_print' or 'case_export'
export const recordCaseClientEvent = (concernId, eventType) =>
  rpc('record_case_client_event', { p_concern_id: concernId, p_event_type: eventType })

// Aggregate reports (slice 7c, 20261208001400_reports_and_student_profile.sql)
export const getOperationalReport = () => rpc('get_operational_report')
export const getTrendReport = () => rpc('get_trend_report')
