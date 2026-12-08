import { useCallback, useEffect, useState } from 'react'
import {
  listSpecializedStaff,
  getCaseGrants,
  grantCaseAccess,
  revokeCaseAccess,
  getProcedureCheckpoints,
  updateProcedureCheckpoint,
  getCaseAudit,
} from '../../lib/governance'
import { getProcedures } from '../../lib/caseWork'
import { errorMessage } from '../../lib/supabase'
import { useToast } from '../../context/ToastContext'
import { useFormDialog } from '../FormDialog'

const PROCEDURES = [
  ['anti_bullying', 'Anti-Bullying'],
  ['child_protection', 'Child Protection/CPC'],
  ['mental_health_support', 'Mental Health and Well-Being'],
  ['safety_response', 'Safety/Emergency'],
  ['car_cicl_management', 'CAR/CICL'],
  ['safeguarding', 'Harassment/Discrimination Safeguarding'],
]

const CaseGovernanceSection = ({ concernId, onChanged }) => {
  const { showToast } = useToast()
  const openDialog = useFormDialog()
  const [staff, setStaff] = useState([])
  const [grants, setGrants] = useState([])
  const [events, setEvents] = useState([])
  const [procedureKey, setProcedureKey] = useState('anti_bullying')
  const [routingSuggestion, setRoutingSuggestion] = useState(null)
  const [checkpoints, setCheckpoints] = useState([])
  const [selectedUserId, setSelectedUserId] = useState('')
  const [reason, setReason] = useState('')

  const selectedStaff = staff.find(item => String(item.id) === String(selectedUserId))
  const specializedStaffAvailable = staff.length > 0 || grants.some(item => !item.revokedAt)

  const loadGovernance = useCallback(async () => {
    try {
      const [audit, procedures] = await Promise.all([
        getCaseAudit(concernId),
        getProcedures(concernId),
      ])
      // Specialized-staff access is optional: it is switched off for a
      // single-counselor school, so a refusal here simply hides those controls.
      const [staffList, access] = await Promise.all([
        listSpecializedStaff().catch(() => null),
        getCaseGrants(concernId).catch(() => null),
      ])
      // The guidance counselor is already the automatic case owner. This
      // list is only for granting access to additional specialized staff.
      setStaff((staffList?.staff || []).filter(item => item.role !== 'guidance_counselor'))
      setGrants(access?.grants || [])
      setEvents(audit?.events || [])
      const suggested = (procedures?.procedures || []).find(item => ['confirmed', 'suggested'].includes(item.decision) && PROCEDURES.some(([key]) => key === item.key))
      if (suggested) {
        setProcedureKey(suggested.key)
        setRoutingSuggestion(suggested)
      }
    } catch (error) {
      showToast(errorMessage(error, 'Unable to load case governance records.'), 'error')
    }
  }, [concernId, showToast])

  const loadCheckpoints = useCallback(async () => {
    try {
      const result = await getProcedureCheckpoints(concernId, procedureKey)
      setCheckpoints(result?.checkpoints || [])
    } catch (error) {
      if (error?.code !== 'P0002') showToast(errorMessage(error, 'Unable to load procedure checkpoints.'), 'error')
      setCheckpoints([])
    }
  }, [concernId, procedureKey, showToast])

  useEffect(() => { loadGovernance() }, [loadGovernance])
  useEffect(() => { loadCheckpoints() }, [loadCheckpoints])

  const grantAccess = async () => {
    if (!selectedStaff || !reason.trim()) return
    try {
      await grantCaseAccess(concernId, {
        userId: selectedStaff.id,
        scopes: selectedStaff.allowedScopes,
        confidentialityCeiling: selectedStaff.role === 'adviser' ? 'standard' : 'restricted',
        reason: reason.trim(),
      })
      setSelectedUserId('')
      setReason('')
      await loadGovernance()
      showToast('Case access granted with the role-approved scope.', 'success')
    } catch (error) {
      showToast(errorMessage(error, 'Unable to grant access.'), 'error')
    }
  }

  const revokeAccess = async grantId => {
    const values = await openDialog({ title: 'Revoke case access', submitLabel: 'Revoke', tone: 'danger', fields: [{ name: 'reason', label: 'Reason for revoking', type: 'textarea', required: true }] })
    if (!values) return
    const revocationReason = values.reason
    try {
      await revokeCaseAccess(concernId, grantId, revocationReason)
      await loadGovernance()
      showToast('Case access revoked.', 'success')
    } catch (error) {
      showToast(errorMessage(error, 'Unable to revoke access.'), 'error')
    }
  }

  const toggleCheckpoint = async checkpoint => {
    const completed = !checkpoint.completed
    let note = 'Checkpoint reopened for further action.'
    if (completed) {
      const values = await openDialog({ title: 'Complete checkpoint', submitLabel: 'Mark complete', fields: [{ name: 'note', label: 'Completion note', type: 'textarea', required: true }] })
      if (!values) return
      note = values.note
    }
    try {
      await updateProcedureCheckpoint(concernId, procedureKey, checkpoint.template_id, { completed, note })
      await Promise.all([loadCheckpoints(), loadGovernance()])
      onChanged?.()
      showToast('Procedure checkpoint updated.', 'success')
    } catch (error) {
      showToast(errorMessage(error, 'Unable to update checkpoint.'), 'error')
    }
  }

  return (
    <section className="rounded-xl border border-indigo-200 bg-indigo-50 p-4">
      <h3 className="text-sm font-bold uppercase tracking-wide text-indigo-900">{specializedStaffAvailable ? 'Special access and procedure checkpoints' : 'Procedure checklist and audit trail'}</h3>
      <p className="mt-1 text-xs text-indigo-800">{specializedStaffAvailable ? 'Use this section only when a case needs a specialized staff member or a procedure checklist.' : 'Complete the required checklist items for confirmed procedures before closing the case.'}</p>
      {routingSuggestion && <div className="mt-3 rounded-lg border border-indigo-200 bg-white p-3 text-sm"><p className="font-semibold text-indigo-900">Automatic routing suggestion</p><p className="mt-1 text-xs text-gray-700">The system selected <b>{routingSuggestion.name}</b> from the case category/classification. Review the suggested reference and confirm the procedure in the Assessment tab before completing checkpoints.</p>{routingSuggestion.referenceCode && <p className="mt-1 text-xs text-gray-600">Reference: {routingSuggestion.referenceCode}</p>}{specializedStaffAvailable && <p className="mt-1 text-xs font-semibold text-amber-700">Specialized access is never granted automatically; approve only the minimum necessary staff access.</p>}</div>}

      {staff.length > 0 && <div className="mt-4 grid gap-3 md:grid-cols-3">
        <select disabled={!staff.length} value={selectedUserId} onChange={event => setSelectedUserId(event.target.value)} className="rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm disabled:bg-gray-100">
          <option value="">{staff.length ? 'Select additional specialized staff' : 'No additional specialized staff available'}</option>
          {staff.map(item => <option key={item.id} value={item.id}>{item.firstName} {item.lastName} — {item.role.replaceAll('_', ' ')}</option>)}
        </select>
        <input value={reason} onChange={event => setReason(event.target.value)} placeholder="Minimum-necessary access reason" className="rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm" />
        <button type="button" onClick={grantAccess} disabled={!selectedStaff || !reason.trim()} className="rounded-lg bg-indigo-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Grant scoped access</button>
      </div>}

      <div className="mt-3 space-y-2">
        {grants.filter(item => !item.revokedAt).map(item => (
          <div key={item.id} className="flex flex-col justify-between gap-2 rounded-lg border border-indigo-100 bg-white p-3 text-sm sm:flex-row sm:items-center">
            <div><span className="font-semibold">{item.userName}</span> <span className="text-gray-500">({item.accessRole.replaceAll('_', ' ')})</span><div className="text-xs text-gray-600">{item.scopes.join(', ')}</div></div>
            <button type="button" onClick={() => revokeAccess(item.id)} className="text-xs font-bold text-red-700">Revoke</button>
          </div>
        ))}
      </div>

      <div className="mt-5">
        <label className="text-xs font-bold uppercase tracking-wide text-indigo-900">Procedure workspace</label>
        <select value={procedureKey} onChange={event => setProcedureKey(event.target.value)} className="mt-1 w-full rounded-lg border border-indigo-200 bg-white px-3 py-2 text-sm md:w-auto">
          {PROCEDURES.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select>
        <div className="mt-2 space-y-2">
          {checkpoints.length ? checkpoints.map(item => (
            <label key={item.template_id} className="flex cursor-pointer gap-3 rounded-lg border border-indigo-100 bg-white p-3 text-sm">
              <input type="checkbox" checked={item.completed} onChange={() => toggleCheckpoint(item)} className="mt-1" />
              <span><span className="font-semibold text-gray-900">{item.label}</span>{item.completion_note && <span className="mt-1 block text-xs text-gray-600">{item.completion_note}</span>}</span>
            </label>
          )) : <p className="text-sm text-gray-600">No configured checkpoints for this procedure.</p>}
        </div>
      </div>

      <details className="mt-5">
        <summary className="cursor-pointer text-sm font-bold text-indigo-900">Audit timeline ({events.length})</summary>
        <div className="mt-2 max-h-64 space-y-2 overflow-y-auto">
          {events.map(event => <div key={event.id} className="rounded-lg border border-indigo-100 bg-white p-2 text-xs"><span className="font-bold">{event.eventType.replaceAll('_', ' ')}</span> — {event.actor?.name || 'System'} · {new Date(event.createdAt).toLocaleString()}</div>)}
        </div>
      </details>
    </section>
  )
}

export default CaseGovernanceSection
