// Case workspace rules: pure functions over the get_case_report result, no
// Supabase or React. See docs/architecture/2026-12-08-case-workspace-module.md.

// The one step the counselor should take next, as { key, title, detail }.
// key is the panel tab that step happens on. Closure readiness itself is
// decided by the database (review_closure); this only guides the screen.
export const nextStep = (caseData) => {
  if (!caseData) return null
  const { urgentAlert, assessment, report } = caseData
  if (urgentAlert && !urgentAlert.acknowledged) {
    return { key: 'overview', title: 'Acknowledge the urgent alert', detail: 'Record the immediate action taken before continuing the case review.' }
  }
  if (!assessment) {
    return { key: 'assessment', title: 'Complete the initial assessment', detail: 'Set severity, rationale, confidentiality, and response deadline.' }
  }
  const hasStructuredAction = ['interventions', 'referrals', 'coordination'].some((list) => (caseData[list] || []).length > 0)
  if (assessment.severity === 'high_risk' && !hasStructuredAction) {
    return { key: 'actions', title: 'Add an intervention or referral', detail: 'High-risk cases need a documented structured response.' }
  }
  if (report?.followUpRequired && !(caseData.followUps || []).length) {
    return { key: 'followup', title: 'Plan the next follow-up', detail: 'Schedule the next contact or record why follow-up is not required.' }
  }
  return { key: 'closure', title: 'Review closure readiness', detail: 'Run the closure review when interventions, procedures, and follow-ups are complete.' }
}

// Common Tagalog words. A match anywhere in the student's own text means the
// closing summary is offered in Tagalog.
const TAGALOG_WORDS = /\b(ang|mga|ng|sa|para|hindi|may|ako|ikaw|kami|namin|niya|ito|iyon|dahil|pero|kung|kapag|gusto|kailangan|tulong|problema|paaralan|klase|aral)\b/i

// 'Tagalog' or 'English': the language the student wrote the concern in.
export const studentLanguage = (caseData) => {
  const concern = caseData?.concern || {}
  const text = `${concern.title || ''} ${concern.description || ''} ${concern.intakeDetails?.additionalInformation || ''}`
  return TAGALOG_WORDS.test(text) ? 'Tagalog' : 'English'
}
