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
