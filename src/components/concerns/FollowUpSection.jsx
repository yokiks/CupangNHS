import { useEffect, useState } from 'react'
import axios from 'axios'
import { useToast } from '../../context/ToastContext'
import { useFormDialog, toLocalInputValue } from '../FormDialog'

const emptyForm = { assignedOwnerId: '', dueAt: '', contactType: 'Guidance session', nextAction: '', studentVisible: false, studentNote: '' }
const label = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())

const FollowUpSection = ({ concernId, onChanged }) => {
  const { showToast } = useToast()
  const [assignees, setAssignees] = useState([])
  const [followUps, setFollowUps] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [busy, setBusy] = useState(false)
  const openDialog = useFormDialog()

  const load = async () => {
    try {
      const [users, records] = await Promise.all([
        axios.get('/api/concerns/assignees'), axios.get(`/api/concerns/${concernId}/follow-ups`),
      ])
      const availableAssignees = users.data.assignees || []
      setAssignees(availableAssignees)
      if (availableAssignees.length === 1) {
        setForm(current => ({ ...current, assignedOwnerId: String(availableAssignees[0].id) }))
      }
      setFollowUps(records.data.followUps || [])
    } catch { showToast('Unable to load follow-ups.', 'error') }
  }
  useEffect(() => { load() }, [concernId])

  const refreshAll = async () => {
    await load(); onChanged?.(); window.dispatchEvent(new CustomEvent('followups:refresh')); window.dispatchEvent(new CustomEvent('notifications:refresh'))
  }
  const schedule = async () => {
    setBusy(true)
    try {
      await axios.post(`/api/concerns/${concernId}/follow-ups`, { ...form, dueAt: new Date(form.dueAt).toISOString() })
      setForm(emptyForm); await refreshAll(); showToast('Follow-up scheduled.', 'success')
    } catch (error) { showToast(error.response?.data?.message || 'Unable to schedule follow-up.', 'error') }
    finally { setBusy(false) }
  }
  const complete = async item => {
    const done = await openDialog({
      title: 'Complete follow-up',
      description: `${item.contactType || 'Follow-up'} · ${item.dueAt ? new Date(item.dueAt).toLocaleString() : 'unscheduled'}`,
      submitLabel: 'Record outcome',
      fields: [
        { name: 'progressOutcome', label: 'Progress and outcome', type: 'textarea', required: true },
        { name: 'remainingRisk', label: 'Remaining risk', type: 'textarea', required: true, defaultValue: 'None identified', help: 'Write "None identified" if there is no remaining risk.' },
        { name: 'nextAction', label: 'Next action or disposition', type: 'textarea', required: true },
        { name: 'nextFollowUpAt', label: 'Schedule the next follow-up', type: 'datetime-local', help: 'Leave blank if no further follow-up is needed.' },
      ],
      onSubmit: values => axios.post(`/api/concerns/${concernId}/follow-ups/${item.id}/complete`, {
        progressOutcome: values.progressOutcome, remainingRisk: values.remainingRisk, nextAction: values.nextAction,
        nextFollowUpAt: values.nextFollowUpAt ? new Date(values.nextFollowUpAt).toISOString() : null,
      }),
    })
    if (!done) return
    await refreshAll(); showToast('Follow-up completed and outcome recorded.', 'success')
  }
  const STATUS_COPY = {
    scheduled: { title: 'Reschedule follow-up', submit: 'Save new schedule', reason: 'Reason for the change' },
    cancelled: { title: 'Cancel follow-up', submit: 'Cancel follow-up', reason: 'Reason for cancelling' },
    missed: { title: 'Mark follow-up as missed', submit: 'Mark missed', reason: 'What happened?' },
  }
  const change = async (item, status = 'scheduled') => {
    const copy = STATUS_COPY[status]
    const ownerField = assignees.length > 1
      ? [{ name: 'assignedOwnerId', label: 'Follow-up owner', type: 'select', required: true, defaultValue: String(item.assignedOwnerId || assignees[0]?.id || ''), options: assignees.map(user => ({ value: String(user.id), label: `${user.firstName} ${user.lastName}` })) }]
      : []
    const rescheduleRequest = item.studentResponse === 'reschedule_requested' && item.studentResponseNote
      ? ` The student asked: "${item.studentResponseNote}"` : ''
    const done = await openDialog({
      title: copy.title,
      description: `${item.contactType || 'Follow-up'} · currently ${item.dueAt ? new Date(item.dueAt).toLocaleString() : 'unscheduled'}.${rescheduleRequest}`,
      submitLabel: copy.submit,
      tone: status === 'scheduled' ? 'primary' : 'danger',
      fields: [
        ...ownerField,
        ...(status === 'scheduled' || !item.dueAt ? [{ name: 'dueAt', label: status === 'scheduled' ? 'New date and time' : 'Date and time', type: 'datetime-local', required: true, defaultValue: toLocalInputValue(item.dueAt) }] : []),
        { name: 'reason', label: copy.reason, type: 'textarea', required: true },
        ...(status === 'scheduled' && item.studentVisible ? [{ name: 'studentNote', label: 'Appointment note for the student', type: 'textarea', required: true, defaultValue: item.studentNote || '' }] : []),
      ],
      onSubmit: values => axios.patch(`/api/concerns/${concernId}/follow-ups/${item.id}`, {
        assignedOwnerId: Number(values.assignedOwnerId || item.assignedOwnerId || assignees[0]?.id),
        dueAt: new Date(values.dueAt || item.dueAt).toISOString(), status, reason: values.reason,
        contactType: item.contactType || 'Guidance session', nextAction: item.nextAction || 'Review follow-up requirement.',
        studentVisible: item.studentVisible, studentNote: values.studentNote || item.studentNote,
      }),
    })
    if (!done) return
    await refreshAll(); showToast('Follow-up updated.', 'success')
  }

  return <section className="rounded-xl border border-cyan-200 bg-cyan-50/40 p-4">
    <h3 className="font-bold text-cyan-950">Follow-up schedule and chronology</h3>
    <p className="mt-1 text-xs text-gray-600">Every scheduled contact remains in the case history. Completing a follow-up requires an outcome, remaining-risk review, and next action.</p>
    <div className="mt-3 grid gap-2 md:grid-cols-2">
      {assignees.length === 1 ? <div className="rounded-lg border border-cyan-200 bg-cyan-50 px-3 py-2 text-sm text-cyan-900">Follow-up owner: <span className="font-bold">{assignees[0].firstName} {assignees[0].lastName}</span></div> : <select value={form.assignedOwnerId} onChange={e => setForm({ ...form, assignedOwnerId: e.target.value })} className="rounded-lg border px-3 py-2 text-sm"><option value="">Follow-up owner</option>{assignees.map(user => <option key={user.id} value={user.id}>{user.firstName} {user.lastName}</option>)}</select>}
      <input type="datetime-local" value={form.dueAt} onChange={e => setForm({ ...form, dueAt: e.target.value })} className="rounded-lg border px-3 py-2 text-sm" />
      <input value={form.contactType} onChange={e => setForm({ ...form, contactType: e.target.value })} placeholder="Contact/session type" className="rounded-lg border px-3 py-2 text-sm" />
      <input value={form.nextAction} onChange={e => setForm({ ...form, nextAction: e.target.value })} placeholder="Planned next action" className="rounded-lg border px-3 py-2 text-sm" />
      <label className="flex items-center gap-2 text-sm"><input type="checkbox" checked={form.studentVisible} onChange={e => setForm({ ...form, studentVisible: e.target.checked })} /> Share approved appointment details with the student</label>
      {form.studentVisible && <input value={form.studentNote} onChange={e => setForm({ ...form, studentNote: e.target.value })} placeholder="Student-safe appointment note" className="rounded-lg border px-3 py-2 text-sm" />}
    </div>
    <button disabled={busy || !form.assignedOwnerId || !form.dueAt || !form.contactType.trim() || !form.nextAction.trim() || (form.studentVisible && !form.studentNote.trim())} onClick={schedule} className="mt-2 rounded-lg bg-cyan-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Schedule follow-up</button>
    <div className="mt-4 space-y-2">{followUps.map(item => <article key={item.id} className={`rounded-lg border p-3 text-sm ${item.dueState === 'overdue' ? 'border-red-300 bg-red-50' : item.legacyRequirement ? 'border-amber-300 bg-amber-50' : 'bg-white'}`}>
      <div className="flex flex-wrap justify-between gap-2"><strong>{item.contactType || 'Unscheduled legacy requirement'}</strong><span className="font-bold">{label(item.dueState)}</span></div>
      <p className="text-xs text-gray-600">Owner: {item.assignedOwnerName || 'Needs assignment'} · Due: {item.dueAt ? new Date(item.dueAt).toLocaleString() : 'Needs scheduling'}</p>
      {item.studentVisible && item.studentResponse === 'confirmed' && <p className="mt-1 text-xs font-bold text-green-700">✓ Student confirmed attendance{item.studentRespondedAt ? ` (${new Date(item.studentRespondedAt).toLocaleString()})` : ''}</p>}
      {item.studentVisible && item.studentResponse === 'reschedule_requested' && <p className="mt-1 rounded bg-amber-100 px-2 py-1 text-xs font-bold text-amber-900">Student requested a new schedule: “{item.studentResponseNote}”</p>}
      {item.studentVisible && !item.studentResponse && ['scheduled', 'due'].includes(item.status) && <p className="mt-1 text-xs text-gray-500">Waiting for the student to confirm.</p>}
      {item.nextAction && <p className="mt-1"><b>Next action:</b> {item.nextAction}</p>}
      {item.progressOutcome && <p className="mt-1"><b>Outcome:</b> {item.progressOutcome}</p>}
      {item.remainingRisk && <p className="mt-1"><b>Remaining risk:</b> {item.remainingRisk}</p>}
      {['scheduled', 'due'].includes(item.status) && <div className="mt-2 flex flex-wrap gap-2"><button disabled={busy} onClick={() => complete(item)} className="rounded border px-2 py-1 text-xs">Complete</button><button disabled={busy} onClick={() => change(item)} className="rounded border px-2 py-1 text-xs">Reschedule</button><button disabled={busy} onClick={() => change(item, 'cancelled')} className="rounded border px-2 py-1 text-xs">Cancel</button><button disabled={busy} onClick={() => change(item, 'missed')} className="rounded border px-2 py-1 text-xs">Mark missed</button></div>}
    </article>)}</div>
  </section>
}

export default FollowUpSection
