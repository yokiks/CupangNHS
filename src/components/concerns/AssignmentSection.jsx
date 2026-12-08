import { useEffect, useRef, useState } from 'react'
import { getAssignments } from '../../lib/caseWork'
import { caseActions } from '../../lib/caseWorkspace'
import { useAssignees, useCase } from '../../context/CaseContext'
import { useToast } from '../../context/ToastContext'

const AssignmentSection = () => {
  const { showToast } = useToast()
  const { concernId, caseData, run, busy } = useCase()
  const assignees = useAssignees()
  // null until the history loads, so the automatic assignment below waits for it.
  const [assignments, setAssignments] = useState(null)
  const [chosenUserId, setChosenUserId] = useState('')
  const [reason, setReason] = useState('')
  const saving = busy === 'assign-case'
  const onlyAssignee = assignees.length === 1 ? assignees[0] : null
  const assignedUserId = onlyAssignee ? String(onlyAssignee.id) : chosenUserId

  // The history reloads whenever the case does (after every save).
  useEffect(() => {
    getAssignments(concernId)
      .then(history => setAssignments(history.assignments || []))
      .catch(() => showToast('Unable to load assignments.', 'error'))
  }, [concernId, caseData, showToast])

  // Cupang NHS currently has one guidance counselor. Assign an unassigned case
  // to them automatically, once, keeping a normal assignment history record.
  const autoAssigned = useRef(false)
  useEffect(() => {
    if (!onlyAssignee || !assignments || autoAssigned.current) return
    if (assignments.some(item => !item.endedAt)) return
    autoAssigned.current = true
    run(caseActions.assignCase(onlyAssignee.id, 'Automatically assigned to the only active guidance counselor.'), { error: 'Unable to assign case.' })
      .catch(() => {})
  }, [onlyAssignee, assignments, run])

  const assign = () => run(caseActions.assignCase(assignedUserId, reason), { success: 'Case assignment recorded.', error: 'Unable to assign case.' })
    .then(() => setReason(''), () => {})

  const history = assignments || []
  const active = history.find(item => !item.endedAt)
  // One counselor who already owns the case: nothing to decide, so stay out of the way.
  if (onlyAssignee && active && history.length === 1) return null

  return (
    <section className="rounded-xl border border-blue-200 bg-blue-50/40 p-4">
      <h3 className="font-bold text-blue-900">Case owner</h3>
      {active && <p className="mt-2 text-sm text-blue-900"><span className="font-semibold">Current owner:</span> {active.assignedUserName}</p>}
      {!(onlyAssignee && active) && <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-[1fr_2fr_auto]">
        {onlyAssignee ? (
          <div className="rounded-lg border border-blue-200 bg-white px-3 py-2 text-sm text-blue-900">
            Automatically assigned to <span className="font-bold">{onlyAssignee.firstName} {onlyAssignee.lastName}</span>
          </div>
        ) : (
          <select value={chosenUserId} onChange={e => setChosenUserId(e.target.value)} className="rounded-lg border border-gray-300 px-3 py-2 text-sm">
            <option value="">Select guidance assignee</option>
            {assignees.map(user => <option key={user.id} value={user.id}>{user.firstName} {user.lastName}</option>)}
          </select>
        )}
        <input value={reason} onChange={e => setReason(e.target.value)} placeholder="Assignment or reassignment reason" maxLength="5000" className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
        <button type="button" onClick={assign} disabled={saving || !assignedUserId || !reason.trim()} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Assigning...' : 'Assign'}</button>
      </div>}
      {history.length > 0 && (
        <details className="mt-3 text-sm">
          <summary className="cursor-pointer font-semibold text-blue-900">Assignment history ({history.length})</summary>
          <ul className="mt-2 space-y-2">
            {history.map(item => <li key={item.id} className="rounded-lg border border-blue-100 bg-white p-2"><span className="font-semibold">{item.assignedUserName}</span> — {item.reason}<br /><span className="text-xs text-gray-500">{new Date(item.assignedAt).toLocaleString()}{item.endedAt ? ` to ${new Date(item.endedAt).toLocaleString()}` : ' — active'}</span></li>)}
          </ul>
        </details>
      )}
    </section>
  )
}

export default AssignmentSection
