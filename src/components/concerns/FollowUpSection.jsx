import { useEffect, useState } from 'react'
import axios from 'axios'
import { useToast } from '../../context/ToastContext'

const emptyForm = { assignedOwnerId: '', dueAt: '', contactType: 'Guidance session', nextAction: '', studentVisible: false, studentNote: '' }
const label = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())

const FollowUpSection = ({ concernId, onChanged }) => {
  const { showToast } = useToast()
  const [assignees, setAssignees] = useState([])
  const [followUps, setFollowUps] = useState([])
  const [form, setForm] = useState(emptyForm)
  const [busy, setBusy] = useState(false)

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
    const progressOutcome = window.prompt('Progress and outcome:')
    if (!progressOutcome?.trim()) return
    const remainingRisk = window.prompt('Remaining risk or “None identified”:')
    if (!remainingRisk?.trim()) return
    const nextAction = window.prompt('Next action or disposition:')
    if (!nextAction?.trim()) return
    const nextDate = window.prompt('Next follow-up date/time (optional, YYYY-MM-DDTHH:mm):')
    setBusy(true)
    try {
      await axios.post(`/api/concerns/${concernId}/follow-ups/${item.id}/complete`, {
        progressOutcome, remainingRisk, nextAction,
        nextFollowUpAt: nextDate ? new Date(nextDate).toISOString() : null,
      })
      await refreshAll(); showToast('Follow-up completed and outcome recorded.', 'success')
    } catch (error) { showToast(error.response?.data?.message || 'Unable to complete follow-up.', 'error') }
    finally { setBusy(false) }
  }
  const change = async (item, status = 'scheduled') => {
    const owner = window.prompt('Assigned owner ID:', item.assignedOwnerId || assignees[0]?.id || '')
    const date = window.prompt('Due date/time (YYYY-MM-DDTHH:mm):', item.dueAt ? new Date(item.dueAt).toISOString().slice(0, 16) : '')
    const reason = window.prompt(status === 'scheduled' ? 'Reschedule/migration review reason:' : `Reason for ${status}:`)
    if (!owner || !date || !reason?.trim()) return
    setBusy(true)
    try {
      await axios.patch(`/api/concerns/${concernId}/follow-ups/${item.id}`, {
        assignedOwnerId: Number(owner), dueAt: new Date(date).toISOString(), status, reason,
        contactType: item.contactType || 'Guidance session', nextAction: item.nextAction || 'Review follow-up requirement.',
        studentVisible: item.studentVisible, studentNote: item.studentNote,
      })
      await refreshAll(); showToast('Follow-up updated.', 'success')
    } catch (error) { showToast(error.response?.data?.message || 'Unable to update follow-up.', 'error') }
    finally { setBusy(false) }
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
      {item.nextAction && <p className="mt-1"><b>Next action:</b> {item.nextAction}</p>}
      {item.progressOutcome && <p className="mt-1"><b>Outcome:</b> {item.progressOutcome}</p>}
      {item.remainingRisk && <p className="mt-1"><b>Remaining risk:</b> {item.remainingRisk}</p>}
      {['scheduled', 'due'].includes(item.status) && <div className="mt-2 flex flex-wrap gap-2"><button disabled={busy} onClick={() => complete(item)} className="rounded border px-2 py-1 text-xs">Complete</button><button disabled={busy} onClick={() => change(item)} className="rounded border px-2 py-1 text-xs">Reschedule / assign</button><button disabled={busy} onClick={() => change(item, 'cancelled')} className="rounded border px-2 py-1 text-xs">Cancel</button><button disabled={busy} onClick={() => change(item, 'missed')} className="rounded border px-2 py-1 text-xs">Mark missed</button></div>}
    </article>)}</div>
  </section>
}

export default FollowUpSection
