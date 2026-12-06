import { useEffect, useState } from 'react'
import axios from 'axios'
import { useToast } from '../../context/ToastContext'
import { useFormDialog } from '../FormDialog'

const emptyClosure = { closureReason: '', caseOutcome: '', interventionDisposition: '', referralDisposition: '', followUpDisposition: '', residualRisk: '', studentSafeSummary: '' }
const routineClosureEnglish = {
  closureReason: 'Routine concern review completed and no further case action is required.',
  caseOutcome: 'The concern was reviewed and addressed through the Guidance Office process.',
  interventionDisposition: 'No active intervention remains at closure.',
  referralDisposition: 'No active referral remains at closure.',
  followUpDisposition: 'No scheduled or due follow-up remains at closure.',
  residualRisk: 'No known residual risk requiring continued case management at closure.',
  studentSafeSummary: 'Your concern was reviewed by the Guidance Office. The case review is complete. Please contact the Guidance Office if you need additional support.',
}
const routineClosureTagalog = {
  closureReason: 'Nakumpleto ang routine concern review at wala nang kinakailangang karagdagang aksyon.',
  caseOutcome: 'Nasuri at natugunan ang concern sa pamamagitan ng proseso ng Guidance Office.',
  interventionDisposition: 'Wala nang aktibong intervention sa oras ng pagsasara.',
  referralDisposition: 'Wala nang aktibong referral sa oras ng pagsasara.',
  followUpDisposition: 'Wala nang naka-schedule o due na follow-up sa oras ng pagsasara.',
  residualRisk: 'Walang kilalang natitirang panganib na nangangailangan ng patuloy na case management.',
  studentSafeSummary: 'Nasuri ng Guidance Office ang iyong concern. Nakumpleto na ang case review. Makipag-ugnayan sa Guidance Office kung kailangan mo pa ng suporta.',
}
const label = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())

const CaseDispositionSection = ({ concernId, onChanged, onNavigate, refreshKey = 0, studentLanguage = 'English' }) => {
  const { showToast } = useToast()
  const [data, setData] = useState(null)
  const [review, setReview] = useState(null)
  const [form, setForm] = useState(emptyClosure)
  const [busy, setBusy] = useState(false)
  const openDialog = useFormDialog()

  const load = () => axios.get(`/api/concerns/${concernId}/disposition`).then(result => setData(result.data)).catch(() => showToast('Unable to load closure and records status.', 'error'))
  useEffect(() => { load() }, [concernId, refreshKey])
  useEffect(() => {
    if (refreshKey > 0) {
      setReview(null)
      setData(current => current ? { ...current, currentReview: null } : current)
    }
  }, [refreshKey])
  const refresh = async () => { await load(); onChanged?.(); window.dispatchEvent(new CustomEvent('notifications:refresh')) }

  const runReview = async () => {
    setBusy(true)
    try {
      const result = await axios.post(`/api/concerns/${concernId}/closure-review`)
      setReview(result.data)
      // Update only the local lifecycle badge. Keeping the response in local
      // state ensures the fresh checklist remains visible after the review.
      setData(current => current ? { ...current, currentReview: result.data, ...(result.data.eligible ? { lifecycleStage: 'closure_review' } : {}) } : current)
      showToast(result.data.eligible ? 'Case is ready for closure documentation.' : 'Closure blockers were identified.', result.data.eligible ? 'success' : 'info')
    }
    catch (error) { showToast(error.response?.data?.message || 'Unable to run closure review.', 'error') }
    finally { setBusy(false) }
  }
  const close = async () => {
    const confirmed = await openDialog({
      title: 'Close this case?',
      description: 'The case will be closed with the recorded dispositions, and the student will see the closing summary. It becomes read-only until formally reopened.',
      submitLabel: 'Close case',
    })
    if (!confirmed) return
    setBusy(true)
    try { await axios.post(`/api/concerns/${concernId}/close`, form); setForm(emptyClosure); await refresh(); showToast('Case closed through controlled closure.', 'success') }
    catch (error) { setReview(error.response?.data?.checklist || review); showToast(error.response?.data?.message || 'Unable to close case.', 'error') }
    finally { setBusy(false) }
  }
  const reopen = async () => {
    const done = await openDialog({
      title: 'Reopen case',
      description: 'The closure stays in the case history.',
      submitLabel: 'Reopen case',
      fields: [
        { name: 'reason', label: 'Reason for reopening', type: 'textarea', required: true },
        { name: 'targetStage', label: 'Return the case to', type: 'select', defaultValue: 'assessed', options: [
          { value: 'assessed', label: 'Assessed (plan a new response)' },
          { value: 'active_intervention', label: 'Active intervention' },
          { value: 'follow_up', label: 'Follow-up' },
        ] },
      ],
      onSubmit: values => axios.post(`/api/concerns/${concernId}/reopen`, values),
    })
    if (!done) return
    setReview(null); await refresh(); showToast('Case reopened with history preserved.', 'success')
  }
  const decide = async (requestId, decision) => {
    const done = await openDialog({
      title: decision === 'approved' ? 'Approve withdrawal request' : 'Reject withdrawal request',
      submitLabel: decision === 'approved' ? 'Approve' : 'Reject',
      tone: decision === 'approved' ? 'primary' : 'danger',
      fields: [
        { name: 'decisionNote', label: 'Internal decision note', type: 'textarea', required: true, help: 'Visible to the Guidance Office only.' },
        { name: 'studentDecisionNote', label: 'Explanation for the student', type: 'textarea', required: true, help: 'The student will see this.' },
        { name: 'continuingSchoolAction', label: 'Continuing school action', type: 'textarea', required: true, defaultValue: 'None required.' },
      ],
      onSubmit: values => axios.patch(`/api/concerns/${concernId}/withdrawal-request/${requestId}`, { decision, ...values }),
    })
    if (!done) return
    await refresh(); showToast(`Withdrawal request ${decision}.`, 'success')
  }
  const askReason = ({ title, label, submitLabel, url, success }) => async () => {
    const done = await openDialog({
      title, submitLabel,
      fields: [{ name: 'reason', label, type: 'textarea', required: true }],
      onSubmit: values => axios.post(url, values),
    })
    if (!done) return
    await refresh(); showToast(success, 'success')
  }
  const archive = askReason({ title: 'Move to records archive', label: 'Archive reason', submitLabel: 'Archive', url: `/api/concerns/${concernId}/archive`, success: 'Case moved to records archive.' })
  const unarchive = askReason({ title: 'Return record from archive', label: 'Reason for returning this record', submitLabel: 'Return from archive', url: `/api/concerns/${concernId}/unarchive`, success: 'Record returned from archive.' })

  const readinessGuidance = {
    assessment: { where: 'Assessment tab → Structured assessment', tab: 'assessment', label: 'Open assessment' },
    urgent: { where: 'Overview tab → Intake and safety review', tab: 'overview', label: 'Open safety review' },
    procedures: { where: 'Assessment tab → Applicable procedures', tab: 'assessment', label: 'Open procedures' },
    procedure_checkpoints: { where: 'Assessment tab → Applicable procedures', tab: 'assessment', label: 'Open checkpoints' },
    interventions: { where: 'Actions tab → Action workspace', tab: 'actions', label: 'Open interventions' },
    referrals: { where: 'Actions tab → Action workspace', tab: 'actions', label: 'Open referrals' },
    follow_ups: { where: 'Follow-up tab → Follow-up schedule', tab: 'followup', label: 'Open follow-up' },
    withdrawal: { where: 'Closure tab → Withdrawal request', tab: 'closure', label: 'Open withdrawal' },
    high_risk_action: { where: 'Actions tab → Action workspace', tab: 'actions', label: 'Open actions' },
  }

  const openReadinessArea = item => {
    const target = readinessGuidance[item.key]
    if (!target) return
    onNavigate?.(target.tab)
  }

  useEffect(() => {
    if (!data) return
    const latestEligible = review?.eligible ?? data.reviews?.[0]?.eligible
    if (latestEligible && Object.values(form).every(value => !String(value || '').trim())) setForm(studentLanguage === 'Tagalog' ? routineClosureTagalog : routineClosureEnglish)
  }, [data, review, studentLanguage])

  useEffect(() => {
    if (data?.lifecycleStage !== 'closure_review' || review) return
    axios.get(`/api/concerns/${concernId}/disposition`).then(result => {
      const latest = result.data?.reviews?.[0]
      if (latest?.checklist) setReview({ eligible: latest.eligible, items: latest.checklist.items || [] })
    }).catch(() => {})
  }, [concernId, data?.lifecycleStage, refreshKey, review])

  if (!data) return <section className="rounded-xl border p-4 text-sm text-gray-600">Loading case disposition...</section>
  const finalStage = ['closed', 'withdrawn'].includes(data.lifecycleStage)
  // A stored review is only a historical snapshot. Do not reuse it as the
  // current readiness state after interventions, referrals, or follow-ups
  // change; the counselor must run a fresh review against the current case.
  const currentReview = review || data.currentReview
  const readinessItems = currentReview?.items || []
  const checklist = readinessItems.filter(item => !item.complete)
  const eligible = currentReview?.eligible
  const completedCount = readinessItems.length - checklist.length

  return <section className="space-y-4 rounded-xl border border-slate-300 bg-slate-50 p-4">
    <div className="flex flex-wrap items-start justify-between gap-3"><div><h3 className="font-bold text-slate-950">Closure, withdrawal, reopening, and records archive</h3><p className="text-xs text-gray-600">Lifecycle outcome and records archive are separate states.</p></div><div className="flex flex-wrap gap-2"><span className="rounded-full bg-slate-200 px-3 py-1 text-xs font-bold">{label(data.lifecycleStage)}</span><span className="rounded-full bg-slate-200 px-3 py-1 text-xs font-bold">Records: {label(data.recordState)}</span></div></div>
    {data.legacyResolutionReviewRequired && <div className="rounded-lg border border-amber-300 bg-amber-50 p-3 text-sm text-amber-900"><b>Legacy resolved case:</b> This record has no controlled closure data. Reopen and complete the closure workflow before archival.</div>}

    {data.withdrawalRequests?.some(item => item.decision === 'pending') && <div className="rounded-lg border border-violet-200 bg-white p-3"><h4 className="font-bold text-violet-900">Pending withdrawal request</h4>{data.withdrawalRequests.filter(item => item.decision === 'pending').map(item => <div key={item.id} className="mt-2 text-sm"><p>{item.reason}</p><div className="mt-2 flex flex-wrap gap-2"><button disabled={busy} onClick={() => decide(item.id, 'approved')} className="rounded bg-violet-700 px-3 py-1 text-xs font-bold text-white">Approve</button><button disabled={busy} onClick={() => decide(item.id, 'rejected')} className="rounded border px-3 py-1 text-xs font-bold">Reject</button></div></div>)}</div>}

    {!finalStage && data.recordState !== 'archived' && <div className="rounded-lg border bg-white p-3"><div className="flex flex-wrap items-center justify-between gap-2"><div><h4 className="font-bold">Closure readiness</h4><p className="text-xs text-slate-500">Each item shows the section where it can be completed or reviewed.</p></div><button disabled={busy} onClick={runReview} className="rounded bg-slate-700 px-3 py-1 text-xs font-bold text-white">Run closure review</button></div>{checklist.length > 0 && <ul className="mt-3 space-y-2 text-sm">{checklist.map(item => { const target = readinessGuidance[item.key]; return <li key={item.key} className={`rounded-lg border px-3 py-2 ${item.complete ? 'border-green-100 bg-green-50 text-green-700' : 'border-red-100 bg-red-50 text-red-700'}`}><div className="flex flex-wrap items-center justify-between gap-2"><span>{item.complete ? '✓' : '✕'} {item.label}{item.count ? ` (${item.count})` : ''}</span>{target && <button type="button" onClick={() => openReadinessArea(item)} className="font-semibold text-primary-700 underline underline-offset-2 hover:text-primary-900">{target.label}</button>}</div>{target && <p className="mt-1 text-xs text-slate-600">Find this in: {target.where}</p>}</li> })}</ul>}</div>}

    {!finalStage && eligible && data.recordState !== 'archived' && <div className="rounded-lg border border-green-200 bg-white p-3"><h4 className="font-bold text-green-900">Close this case</h4><p className="mt-1 text-xs text-slate-600">Review the prepared wording, then edit only what needs to be case-specific.</p><div className="mt-2 grid gap-2 md:grid-cols-2">{Object.entries({ closureReason: 'Closure reason', caseOutcome: 'Case outcome', residualRisk: 'Residual risk', studentSafeSummary: 'Student-safe closing summary' }).map(([key, placeholder]) => <textarea key={key} value={form[key]} onChange={event => setForm({ ...form, [key]: event.target.value })} placeholder={placeholder} className={`rounded-lg border px-3 py-2 text-sm ${key === 'studentSafeSummary' ? 'md:col-span-2' : ''}`} />)}</div><button disabled={busy || Object.values(form).some(value => !value.trim())} onClick={close} className="mt-2 rounded bg-green-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Close case</button></div>}

    {finalStage && data.recordState === 'active' && <div className="flex flex-wrap gap-2"><button disabled={busy} onClick={reopen} className="rounded bg-amber-600 px-4 py-2 text-sm font-bold text-white">Reopen case</button><button disabled={busy} onClick={archive} className="rounded bg-slate-800 px-4 py-2 text-sm font-bold text-white">Move to records archive</button></div>}
    {data.recordState === 'archived' && <button disabled={busy} onClick={unarchive} className="rounded bg-slate-800 px-4 py-2 text-sm font-bold text-white">Return from records archive</button>}

    {data.closures?.length > 0 && <details className="rounded-lg border bg-white p-3 text-sm"><summary className="cursor-pointer font-bold">Closure history ({data.closures.length})</summary>{data.closures.map(item => <div key={item.id} className="mt-2 border-t pt-2"><p><b>Outcome:</b> {item.caseOutcome}</p><p><b>Residual risk:</b> {item.residualRisk}</p><p><b>Student summary:</b> {item.studentSafeSummary}</p><p className="text-xs text-gray-500">{new Date(item.closedAt).toLocaleString()} by {item.closedByName}</p></div>)}</details>}
    {data.reopenings?.length > 0 && <details className="rounded-lg border bg-white p-3 text-sm"><summary className="cursor-pointer font-bold">Reopening history ({data.reopenings.length})</summary>{data.reopenings.map(item => <p key={item.id} className="mt-2">{label(item.fromStage)} → {label(item.targetStage)} — {item.reason}</p>)}</details>}
  </section>
}

export default CaseDispositionSection
