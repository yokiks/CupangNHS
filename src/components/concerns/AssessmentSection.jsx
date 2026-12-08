import { useEffect, useState } from 'react'
import { getAssessment } from '../../lib/caseWork'
import { caseActions, studentLanguage } from '../../lib/caseWorkspace'
import { useCase } from '../../context/CaseContext'
import { useToast } from '../../context/ToastContext'
import { toLocalInputValue } from '../FormDialog'

const EMPTY = {
  severity: '',
  severityRationale: '',
  immediateSafetyReviewCompleted: false,
  immediateDangerIndicators: '',
  assessmentSummary: '',
  confidentialityLevel: 'standard',
  responseDueAt: '',
}

// datetime-local inputs take local time; toISOString() would show UTC.
const toLocalInput = toLocalInputValue

const CATEGORY_LABELS = {
  academic: 'academic', behavioral: 'behavioral', general: 'general', safety: 'safety', other: 'other',
}

const buildSuggestedDraft = context => {
  if (!context) return null
  const sourceText = `${context.title || ''} ${context.description || ''} ${context.additionalInformation || ''}`
  const isTagalog = studentLanguage({
    concern: { title: context.title, description: context.description, intakeDetails: { additionalInformation: context.additionalInformation } },
  }) === 'Tagalog'
  const category = CATEGORY_LABELS[context.category] || context.category || 'student-support'
  const reportExcerpt = String(context.description || context.additionalInformation || '').trim().replace(/\s+/g, ' ').slice(0, 260)
  const urgent = context.immediateActionRequired || Object.values(context.safetyResponses || {}).some(value => value === 'yes')
  const highRiskLanguage = /\b(self[- ]?harm|suicide|suicidal|abuse|violence|threat|danger|pananakit|pagpapakamatay|pang[- ]?aabuso|karahasan|banta|panganib)\b/i.test(sourceText)
  const moderateCategory = ['safety', 'behavioral', 'mental_health', 'mental_emotional_wellbeing', 'child_protection'].includes(context.category)
  const suggestedSeverity = urgent || highRiskLanguage ? 'high_risk' : moderateCategory ? 'moderate' : 'general'
  const suggestedDueAt = suggestedSeverity === 'high_risk' ? toLocalInput(new Date(Date.now() + (24 * 60 * 60 * 1000))) : ''
  if (isTagalog) {
    return {
      language: 'Tagalog',
      suggestedSeverity,
      suggestedDueAt,
      rationale: urgent
        ? 'Batay sa paunang salaysay at mga sagot sa safety review, kailangan ng agarang propesyonal na pagsusuri. Hindi ito awtomatikong severity decision.'
        : `Ang concern ay mukhang ${category} concern. Walang agarang safety indicator na naiulat; kailangan pa rin ng counselor review at angkop na suporta.`,
      summary: `Iniulat ng estudyante ang concern na “${context.title || 'Walang pamagat'}.” ${reportExcerpt ? `Ayon sa salaysay: “${reportExcerpt}${reportExcerpt.length === 260 ? '…' : ''}” ` : ''}May pangangailangan para sa angkop na ${category} support at follow-up mula sa Guidance Office.`,
    }
  }
  return {
    language: 'English',
    suggestedSeverity,
    suggestedDueAt,
    rationale: urgent
      ? 'The intake and safety answers indicate that prompt professional review is needed. This is only a suggested draft and not an automatic severity decision.'
      : `This appears to be a ${category} concern. No immediate safety indicator was reported; counselor review and appropriate support are still required.`,
    summary: `The student reported “${context.title || 'Untitled concern'}.” ${reportExcerpt ? `The report states: “${reportExcerpt}${reportExcerpt.length === 260 ? '…' : ''}” ` : ''}The concern indicates a need for appropriate ${category} support and follow-up through the Guidance Office.`,
  }
}

const AssessmentSection = () => {
  const { showToast } = useToast()
  const { concernId, run, busy } = useCase()
  const saving = busy === 'save-assessment'
  const [form, setForm] = useState(EMPTY)
  const [concernContext, setConcernContext] = useState(null)
  const [suggestedLanguage, setSuggestedLanguage] = useState('')
  const [suggestedSeverity, setSuggestedSeverity] = useState('')
  const [hasSavedAssessment, setHasSavedAssessment] = useState(false)
  const [loading, setLoading] = useState(true)

  useEffect(() => {
    setLoading(true)
    setSuggestedLanguage('')
    setSuggestedSeverity('')
    getAssessment(concernId)
      .then(data => {
        setConcernContext(data.concernContext || null)
        if (!data.assessment) {
          setHasSavedAssessment(false)
          const draft = buildSuggestedDraft(data.concernContext)
          if (draft) {
            setForm({ ...EMPTY, severity: draft.suggestedSeverity, severityRationale: draft.rationale, assessmentSummary: draft.summary, responseDueAt: draft.suggestedDueAt })
            setSuggestedLanguage(draft.language)
            setSuggestedSeverity(draft.suggestedSeverity)
          } else setForm(EMPTY)
          return
        }
        setHasSavedAssessment(true)
        setForm({
          ...data.assessment,
          immediateDangerIndicators: (data.assessment.immediateDangerIndicators || []).join(', '),
          responseDueAt: toLocalInput(data.assessment.responseDueAt),
        })
      })
      .catch(() => showToast('Unable to load the structured assessment.', 'error'))
      .finally(() => setLoading(false))
  }, [concernId, showToast])

  const applySuggestedDraft = () => {
    const draft = buildSuggestedDraft(concernContext)
    if (!draft) return
    setForm(current => ({
      ...current,
      severity: current.severity || draft.suggestedSeverity,
      severityRationale: draft.rationale,
      assessmentSummary: draft.summary,
      responseDueAt: current.responseDueAt || draft.suggestedDueAt,
    }))
    setSuggestedLanguage(draft.language)
    setSuggestedSeverity(draft.suggestedSeverity)
  }

  // The form stays as typed after saving; the panel's reload updates the
  // next-step banner.
  const save = () => run(
    caseActions.saveAssessment({
      ...form,
      immediateDangerIndicators: form.immediateDangerIndicators.split(',').map(item => item.trim()).filter(Boolean),
      responseDueAt: form.responseDueAt || null,
    }),
    { success: 'Structured assessment saved.', error: 'Unable to save assessment.' },
  ).then(() => setHasSavedAssessment(true), () => {})

  if (loading) return <section className="rounded-xl border border-gray-200 p-4 text-sm text-gray-500">Loading assessment...</section>

  return (
    <section className="rounded-xl border border-indigo-200 bg-indigo-50/40 p-4">
      <h3 className="font-bold text-indigo-900">Assess risk and set the response</h3>
      <p className="mt-1 text-xs text-indigo-800">The system prepares a draft from the report and safety answers. Confirm or change the recommendation using your professional judgment.</p>
      {concernContext && !hasSavedAssessment && <div className="mt-3 flex flex-wrap items-center justify-between gap-2 rounded-lg border border-indigo-200 bg-white p-3"><div><p className="text-sm font-semibold text-indigo-900">Suggested assessment prepared</p><p className="text-xs text-gray-600">Review or regenerate the draft and severity recommendation before saving. The counselor remains responsible for the final decision.</p></div><button type="button" onClick={applySuggestedDraft} className="rounded-lg bg-indigo-700 px-3 py-2 text-xs font-bold text-white hover:bg-indigo-800">Regenerate draft</button></div>}
      {suggestedLanguage && <p className="mt-2 text-xs font-semibold text-indigo-700">Suggested draft language: {suggestedLanguage}. Review the student&apos;s original wording before saving.</p>}
      {suggestedSeverity && !hasSavedAssessment && <p className="mt-1 text-xs font-semibold text-amber-700">Suggested severity: {suggestedSeverity === 'high_risk' ? 'High-Risk' : suggestedSeverity[0].toUpperCase() + suggestedSeverity.slice(1)}. Confirm or change this before saving.</p>}
      <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-2">
        <label className="text-sm font-semibold text-gray-700">Severity *
          <select value={form.severity} onChange={e => setForm({ ...form, severity: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2">
            <option value="">Select severity</option>
            <option value="general">General</option>
            <option value="moderate">Moderate</option>
            <option value="high_risk">High-Risk</option>
          </select>
        </label>
        <label className="text-sm font-semibold text-gray-700">Confidentiality level *
          <select value={form.confidentialityLevel} onChange={e => setForm({ ...form, confidentialityLevel: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2">
            <option value="standard">Standard</option>
            <option value="restricted">Restricted</option>
            <option value="highly_restricted">Highly restricted</option>
          </select>
        </label>
        <label className="text-sm font-semibold text-gray-700 md:col-span-2">Internal severity rationale *
          <span className="mt-1 block text-xs font-normal text-gray-500">For Guidance Office decision-making: explain why the selected severity is appropriate.</span>
          <textarea value={form.severityRationale} onChange={e => setForm({ ...form, severityRationale: e.target.value })} rows="3" maxLength="5000" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
        </label>
        <label className="text-sm font-semibold text-gray-700 md:col-span-2">Case assessment summary *
          <span className="mt-1 block text-xs font-normal text-gray-500">Describe what the student reported and the concern’s impact. This is about the case, not an instruction to the counselor.</span>
          <textarea value={form.assessmentSummary} onChange={e => setForm({ ...form, assessmentSummary: e.target.value })} rows="4" maxLength="10000" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
        </label>
        <label className="text-sm font-semibold text-gray-700">Response/follow-up deadline
          <input type="datetime-local" value={form.responseDueAt} onChange={e => setForm({ ...form, responseDueAt: e.target.value })} className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
        </label>
        <label className="text-sm font-semibold text-gray-700">Immediate-danger indicators
          <input type="text" value={form.immediateDangerIndicators} onChange={e => setForm({ ...form, immediateDangerIndicators: e.target.value })} placeholder="Comma-separated professional observations" className="mt-1 w-full rounded-lg border border-gray-300 px-3 py-2" />
        </label>
      </div>
      <label className="mt-4 flex items-start gap-2 text-sm font-semibold text-gray-800">
        <input type="checkbox" checked={form.immediateSafetyReviewCompleted} onChange={e => setForm({ ...form, immediateSafetyReviewCompleted: e.target.checked })} className="mt-0.5" />
        I reviewed the intake safety answers and current immediate-safety needs.
      </label>
      {form.severity === 'high_risk' && <p className="mt-2 text-xs font-semibold text-red-700">High-Risk requires an active authorized assignment and a response deadline.</p>}
      {!form.immediateSafetyReviewCompleted && <p className="mt-2 text-xs font-semibold text-amber-700">Check the safety-review confirmation above before saving.</p>}
      <button type="button" onClick={save} disabled={saving || !form.severity || !form.immediateSafetyReviewCompleted} className="mt-4 rounded-lg bg-indigo-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">
        {saving ? 'Saving...' : 'Save assessment'}
      </button>
    </section>
  )
}

export default AssessmentSection
