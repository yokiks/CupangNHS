import { useEffect, useState } from 'react'
import { getCoordination, getInterventions, getReferrals } from '../../lib/caseWork'
import { caseActions } from '../../lib/caseWorkspace'
import { useAssignees, useCase } from '../../context/CaseContext'
import { useToast } from '../../context/ToastContext'
import { useFormDialog } from '../FormDialog'
import { humanize } from '../../utils/concernVocabulary'

const Field = props => <input {...props} className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
const Text = props => <textarea {...props} className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />

const emptyIntervention = { interventionType: '', responsibleUserId: '', plan: '', targetOutcome: '', safeguards: '', status: 'planned' }
const emptyReferral = { destinationType: 'internal', destinationName: '', urgency: 'routine', reason: '', informationDisclosed: '', authorityOrConsentNote: '', nextAction: '' }
const emptyCoordination = { coordinationType: 'parent', personContacted: '', contactMethod: 'meeting', reason: '', informationDisclosed: '', authorityOrConsentNote: '', deliveryStatus: 'pending', outcome: '', agreedAction: '' }
const emptyEmail = { reason: '', informationDisclosed: '', authorityOrConsentNote: '' }

const CaseActionWorkspace = () => {
  const { showToast } = useToast()
  const { concernId, caseData, run, busy: runningAction, reload } = useCase()
  const assignees = useAssignees()
  const [records, setRecords] = useState({ interventions: [], referrals: [], coordination: [] })
  const busy = ['add-intervention', 'add-referral', 'add-coordination', 'email-parent'].includes(runningAction)
  const openDialog = useFormDialog()
  const [intervention, setIntervention] = useState(emptyIntervention)
  const [referral, setReferral] = useState(emptyReferral)
  const [coordination, setCoordination] = useState(emptyCoordination)
  const [email, setEmail] = useState(emptyEmail)

  // The records reload whenever the case does (after every save).
  useEffect(() => {
    let current = true
    Promise.all([getInterventions(concernId), getReferrals(concernId), getCoordination(concernId)])
      .then(([interventions, referrals, coordinationHistory]) => {
        if (current) setRecords({ interventions: interventions.interventions || [], referrals: referrals.referrals || [], coordination: coordinationHistory.coordination || [] })
      })
      .catch(() => showToast('Unable to load case action records.', 'error'))
    return () => { current = false }
  }, [concernId, caseData, showToast])

  const submit = (action, label, reset) => run(action, { success: `${label} recorded.`, error: `Unable to record ${label.toLowerCase()}.` })
    .then(reset, () => {})
  const updateIntervention = (item, status) => openDialog({
    title: `Mark intervention ${humanize(status).toLowerCase()}`,
    description: item.interventionType,
    submitLabel: 'Save',
    fields: [{ name: 'outcome', label: status === 'completed' ? 'Outcome' : 'Progress or outcome note', type: 'textarea', required: status === 'completed', defaultValue: item.outcome || '' }],
    // The dialog shows a refused save itself and stays open.
    onSubmit: values => run(caseActions.updateIntervention(item.id, { status, outcome: values.outcome }), { success: 'Intervention updated.', error: false }),
  })
  const updateReferral = (item, status) => openDialog({
    title: `Mark referral ${humanize(status).toLowerCase()}`,
    description: item.destinationName,
    submitLabel: 'Save',
    fields: [
      { name: 'changeReason', label: 'Reason for this change', type: 'textarea', required: true },
      ...(status === 'completed' ? [{ name: 'outcome', label: 'Referral outcome', type: 'textarea', required: true, defaultValue: item.outcome || '' }] : []),
      { name: 'nextAction', label: 'Next action', type: 'textarea', defaultValue: item.nextAction || '' },
    ],
    onSubmit: values => run(caseActions.updateReferral(item.id, {
      status, changeReason: values.changeReason, outcome: status === 'completed' ? values.outcome : item.outcome, nextAction: values.nextAction,
    }), { success: 'Referral updated.', error: false }),
  })
  const sendEmail = async () => {
    const confirmed = await openDialog({
      title: 'Email parent/guardian?',
      description: 'The documented minimum information will be sent to the parent/guardian email addresses on file. Parents of a student listed as the person reported are not emailed. Every delivery attempt is recorded.',
      submitLabel: 'Send email',
    })
    if (!confirmed) return
    try {
      await run(caseActions.emailParent(email), { success: result => result?.message || 'Parent email sent.', error: 'Email failed; delivery attempts were recorded.' })
      setEmail(emptyEmail)
    } catch {
      // A failed email still records its delivery attempts: show them.
      reload().catch(() => {})
    }
  }
  const next = status => ({ planned: ['sent', 'cancelled'], sent: ['accepted', 'declined', 'cancelled'], accepted: ['completed', 'cancelled'], declined: ['sent', 'cancelled'] }[status] || [])
  const effectiveResponsibleUserId = intervention.responsibleUserId || (assignees.length === 1 ? String(assignees[0].id) : '')

  return <section className="space-y-4 rounded-xl border border-emerald-200 bg-emerald-50/30 p-4">
    <div><h3 className="font-bold text-emerald-950">Intervention, referral, and coordination</h3><p className="text-xs text-gray-600">These structured records supplement the narrative. Contact is never automatic based only on category or severity.</p></div>

    <details open className="rounded-lg border bg-white p-3"><summary className="cursor-pointer font-bold text-emerald-900">Interventions ({records.interventions.length})</summary>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        <Field placeholder="Intervention type" value={intervention.interventionType} onChange={e => setIntervention({ ...intervention, interventionType: e.target.value })} />
        {assignees.length === 1 ? <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900">Responsible counselor: <span className="font-bold">{assignees[0].firstName} {assignees[0].lastName}</span></div> : <select className="rounded-lg border px-3 py-2 text-sm" value={intervention.responsibleUserId} onChange={e => setIntervention({ ...intervention, responsibleUserId: e.target.value })}><option value="">Responsible counselor</option>{assignees.map(user => <option key={user.id} value={user.id}>{user.firstName} {user.lastName}</option>)}</select>}
        <Text placeholder="Plan" value={intervention.plan} onChange={e => setIntervention({ ...intervention, plan: e.target.value })} />
        <Text placeholder="Target outcome" value={intervention.targetOutcome} onChange={e => setIntervention({ ...intervention, targetOutcome: e.target.value })} />
        <Text placeholder="Safeguards (optional)" value={intervention.safeguards} onChange={e => setIntervention({ ...intervention, safeguards: e.target.value })} />
        <select className="rounded-lg border px-3 py-2 text-sm" value={intervention.status} onChange={e => setIntervention({ ...intervention, status: e.target.value })}><option value="planned">Planned</option><option value="in_progress">Start now</option></select>
      </div>
      <button disabled={busy || !intervention.interventionType || !effectiveResponsibleUserId || !intervention.plan || !intervention.targetOutcome} onClick={() => submit(caseActions.addIntervention({ ...intervention, responsibleUserId: effectiveResponsibleUserId }), 'Intervention', () => setIntervention(emptyIntervention))} className="mt-2 rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Add intervention</button>
      <div className="mt-3 space-y-2">{records.interventions.map(item => <article key={item.id} className="rounded-lg border bg-gray-50 p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{item.interventionType}</strong><b>{humanize(item.status)}</b></div><p>{item.plan}</p><small>Owner: {item.responsibleUserName} · Target: {item.targetOutcome}</small>{item.outcome && <p><b>Outcome:</b> {item.outcome}</p>}<div className="mt-2 flex flex-wrap gap-2">{item.status === 'planned' && <button onClick={() => updateIntervention(item, 'in_progress')} className="rounded-lg border px-2 py-1 text-xs">Start</button>}{['planned', 'in_progress'].includes(item.status) && <button onClick={() => updateIntervention(item, 'completed')} className="rounded-lg border px-2 py-1 text-xs">Complete</button>}{['planned', 'in_progress'].includes(item.status) && <button onClick={() => updateIntervention(item, 'cancelled')} className="rounded-lg border px-2 py-1 text-xs">Cancel</button>}</div></article>)}</div>
    </details>

    <details className="rounded-lg border bg-white p-3"><summary className="cursor-pointer font-bold text-blue-900">Referrals ({records.referrals.length})</summary>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        <select className="rounded-lg border px-3 py-2 text-sm" value={referral.destinationType} onChange={e => setReferral({ ...referral, destinationType: e.target.value })}>{['internal', 'external_school', 'health_service', 'emergency_service', 'government_agency', 'community_support', 'other'].map(value => <option key={value} value={value}>{humanize(value)}</option>)}</select>
        <Field placeholder="Destination name" value={referral.destinationName} onChange={e => setReferral({ ...referral, destinationName: e.target.value })} />
        <select className="rounded-lg border px-3 py-2 text-sm" value={referral.urgency} onChange={e => setReferral({ ...referral, urgency: e.target.value })}>{['routine', 'priority', 'urgent', 'emergency'].map(value => <option key={value}>{value}</option>)}</select>
        <Text placeholder="Referral reason" value={referral.reason} onChange={e => setReferral({ ...referral, reason: e.target.value })} />
        <Text placeholder="Minimum information disclosed" value={referral.informationDisclosed} onChange={e => setReferral({ ...referral, informationDisclosed: e.target.value })} />
        <Text placeholder="Authority or consent note" value={referral.authorityOrConsentNote} onChange={e => setReferral({ ...referral, authorityOrConsentNote: e.target.value })} />
        <Field placeholder="Next action (optional)" value={referral.nextAction} onChange={e => setReferral({ ...referral, nextAction: e.target.value })} />
      </div>
      <button disabled={busy || !referral.destinationName || !referral.reason || !referral.informationDisclosed || !referral.authorityOrConsentNote} onClick={() => submit(caseActions.addReferral(referral), 'Referral', () => setReferral(emptyReferral))} className="mt-2 rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Create referral plan</button>
      <div className="mt-3 space-y-2">{records.referrals.map(item => <article key={item.id} className="rounded-lg border bg-gray-50 p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{item.destinationName}</strong><b>{humanize(item.status)} · {humanize(item.urgency)}</b></div><p>{item.reason}</p><small>Disclosed: {item.informationDisclosed}</small><div className="mt-2 flex flex-wrap gap-2">{next(item.status).map(status => <button key={status} onClick={() => updateReferral(item, status)} className="rounded-lg border px-2 py-1 text-xs">Mark {humanize(status)}</button>)}</div>{item.statusHistory?.length > 0 && <details className="mt-2 text-xs"><summary>Status history ({item.statusHistory.length})</summary>{item.statusHistory.map(event => <p key={event.id}>{humanize(event.oldStatus || 'created')} → {humanize(event.newStatus)} — {event.changeReason}</p>)}</details>}</article>)}</div>
    </details>

    <details className="rounded-lg border bg-white p-3"><summary className="cursor-pointer font-bold text-violet-900">Coordination ({records.coordination.length})</summary>
      <div className="mt-3 grid gap-2 md:grid-cols-2">
        <select className="rounded-lg border px-3 py-2 text-sm" value={coordination.coordinationType} onChange={e => setCoordination({ ...coordination, coordinationType: e.target.value })}>{['parent', 'guardian', 'adviser', 'school_head', 'other'].map(value => <option key={value}>{value}</option>)}</select>
        <Field placeholder="Person contacted / intended recipient" value={coordination.personContacted} onChange={e => setCoordination({ ...coordination, personContacted: e.target.value })} />
        <Field placeholder="Method (meeting, phone, task)" value={coordination.contactMethod} onChange={e => setCoordination({ ...coordination, contactMethod: e.target.value })} />
        <select className="rounded-lg border px-3 py-2 text-sm" value={coordination.deliveryStatus} onChange={e => setCoordination({ ...coordination, deliveryStatus: e.target.value })}>{['pending', 'delivered', 'failed', 'not_applicable'].map(value => <option key={value} value={value}>{humanize(value)}</option>)}</select>
        <Text placeholder="Why coordination is/is not appropriate" value={coordination.reason} onChange={e => setCoordination({ ...coordination, reason: e.target.value })} />
        <Text placeholder="Information disclosed (or none)" value={coordination.informationDisclosed} onChange={e => setCoordination({ ...coordination, informationDisclosed: e.target.value })} />
        <Text placeholder="Authority or consent note" value={coordination.authorityOrConsentNote} onChange={e => setCoordination({ ...coordination, authorityOrConsentNote: e.target.value })} />
        <Text placeholder="Coordination outcome (optional)" value={coordination.outcome} onChange={e => setCoordination({ ...coordination, outcome: e.target.value })} />
        <Field placeholder="Agreed action (optional)" value={coordination.agreedAction} onChange={e => setCoordination({ ...coordination, agreedAction: e.target.value })} />
      </div>
      <button disabled={busy || !coordination.personContacted || !coordination.contactMethod || !coordination.reason || !coordination.informationDisclosed || !coordination.authorityOrConsentNote} onClick={() => submit(caseActions.addCoordination(coordination), 'Coordination', () => setCoordination(emptyCoordination))} className="mt-2 rounded-lg bg-violet-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Add coordination record</button>
      <div className="my-4 border-t" /><h4 className="font-bold">Documented parent/guardian email</h4><p className="text-xs text-gray-600">Every intended recipient gets a record before delivery is attempted. Parents of a student listed as the person reported are left out; contact them through a coordination record above.</p>
      <div className="mt-2 grid gap-2 md:grid-cols-3"><Text placeholder="Why contact is appropriate" value={email.reason} onChange={e => setEmail({ ...email, reason: e.target.value })} /><Text placeholder="Minimum information disclosed" value={email.informationDisclosed} onChange={e => setEmail({ ...email, informationDisclosed: e.target.value })} /><Text placeholder="Authority or consent note" value={email.authorityOrConsentNote} onChange={e => setEmail({ ...email, authorityOrConsentNote: e.target.value })} /></div>
      <button disabled={busy || !email.reason || !email.informationDisclosed || !email.authorityOrConsentNote} onClick={sendEmail} className="mt-2 rounded-lg bg-violet-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Send documented parent email</button>
      <div className="mt-3 space-y-2">{records.coordination.map(item => <article key={item.id} className="rounded-lg border bg-gray-50 p-3 text-sm"><div className="flex flex-wrap justify-between gap-2"><strong>{humanize(item.coordinationType)} · {item.personContacted}</strong><b className={item.deliveryStatus === 'failed' ? 'text-red-700' : ''}>{humanize(item.deliveryStatus)}</b></div><p>{item.reason}</p><small>{item.contactMethod} · {item.coordinatedByName}</small><p className="text-xs"><b>Disclosure:</b> {item.informationDisclosed}</p>{item.outcome && <p className="text-xs"><b>Outcome:</b> {item.outcome}</p>}{item.agreedAction && <p className="text-xs"><b>Agreed action:</b> {item.agreedAction}</p>}{item.deliveryError && <p className="text-xs text-red-700">{item.deliveryError}</p>}</article>)}</div>
    </details>
  </section>
}

export default CaseActionWorkspace
