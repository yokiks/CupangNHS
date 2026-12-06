import { useEffect, useState } from 'react'
import axios from 'axios'
import { useToast } from '../../context/ToastContext'

const AssignmentSection = ({ concernId, onChanged }) => {
  const { showToast } = useToast()
  const [assignees, setAssignees] = useState([])
  const [assignments, setAssignments] = useState([])
  const [assignedUserId, setAssignedUserId] = useState('')
  const [reason, setReason] = useState('')
  const [saving, setSaving] = useState(false)

  const load = () => Promise.all([
    axios.get('/api/concerns/assignees'),
    axios.get(`/api/concerns/${concernId}/assignments`),
  ]).then(async ([users, history]) => {
    const availableAssignees = users.data.assignees || []
    const assignmentHistory = history.data.assignments || []
      setAssignees(availableAssignees)
      if (availableAssignees.length === 1) setAssignedUserId(String(availableAssignees[0].id))
    setAssignments(assignmentHistory)

    // Cupang NHS currently has one guidance counselor. Automatically assign
    // unassigned cases while preserving a normal assignment history record.
    if (availableAssignees.length === 1 && !assignmentHistory.some(item => !item.endedAt)) {
      await axios.post(`/api/concerns/${concernId}/assignments`, {
        assignedUserId: availableAssignees[0].id,
        reason: 'Automatically assigned to the only active guidance counselor.',
      })
      const refreshed = await axios.get(`/api/concerns/${concernId}/assignments`)
      setAssignments(refreshed.data.assignments || [])
      onChanged?.()
    }
  }).catch(() => showToast('Unable to load assignments.', 'error'))

  useEffect(() => { load() }, [concernId])

  const assign = async () => {
    setSaving(true)
    try {
      await axios.post(`/api/concerns/${concernId}/assignments`, { assignedUserId, reason })
      setReason('')
      await load()
      onChanged?.()
      showToast('Case assignment recorded.', 'success')
    } catch (error) {
      showToast(error.response?.data?.message || 'Unable to assign case.', 'error')
    } finally { setSaving(false) }
  }

  const active = assignments.find(item => !item.endedAt)
  // One counselor who already owns the case: nothing to decide, so stay out of the way.
  if (assignees.length === 1 && active && assignments.length === 1) return null

  return (
    <section className="rounded-xl border border-blue-200 bg-blue-50/40 p-4">
      <h3 className="font-bold text-blue-900">Case owner</h3>
      {active && <p className="mt-2 text-sm text-blue-900"><span className="font-semibold">Current owner:</span> {active.assignedUserName}</p>}
      {!(assignees.length === 1 && active) && <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[1fr_2fr_auto]">
        {assignees.length === 1 ? (
          <div className="rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm text-blue-900">
            Automatically assigned to <span className="font-bold">{assignees[0].firstName} {assignees[0].lastName}</span>
          </div>
        ) : (
          <select value={assignedUserId} onChange={e => setAssignedUserId(e.target.value)} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">
            <option value="">Select guidance assignee</option>
            {assignees.map(user => <option key={user.id} value={user.id}>{user.firstName} {user.lastName}</option>)}
          </select>
        )}
        <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Assignment or reassignment reason" maxLength="5000" className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
        <button type="button" onClick={assign} disabled={saving || !assignedUserId || !reason.trim()} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Assigning...' : 'Assign'}</button>
      </div>}
      {assignments.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-blue-900">Assignment history ({assignments.length})</summary>
          <ul className="mt-2 space-y-2">
            {assignments.map(item => <li key={item.id} className="rounded-lg border border-blue-100 bg-white p-2"><span className="font-semibold">{item.assignedUserName}</span> — {item.reason}<br /><span className="text-xs text-gray-500">{new Date(item.assignedAt).toLocaleString()}{item.endedAt ? ` to ${new Date(item.endedAt).toLocaleString()}` : ' — active'}</span></li>)}
          </ul>
        </details>
      )}
    </section>
  )
}

export default AssignmentSection
