import { useEffect, useState } from 'react'
import axios from 'axios'
import { useToast } from '../../context/ToastContext'

const ApplicableProceduresSection = ({ concernId, refreshKey, onChanged }) => {
  const { showToast } = useToast()
  const [workspace, setWorkspace] = useState({ procedures: [], availableProcedures: [] })
  const [reasons, setReasons] = useState({})
  const [manualKey, setManualKey] = useState('')
  const [manualReason, setManualReason] = useState('')
  const [savingKey, setSavingKey] = useState('')

  const load = () => axios.get(`/api/concerns/${concernId}/procedures`)
    .then(({ data }) => setWorkspace(data))
    .catch(() => showToast('Unable to load applicable procedures.', 'error'))

  useEffect(() => { load() }, [concernId, refreshKey])

  const decide = async (procedureKey, decision, reason = '') => {
    const currentProcedure = workspace.procedures.find(item => item.key === procedureKey)
    const reasonRequired = currentProcedure && (
      currentProcedure.source === 'manual' ||
      (decision === 'removed' && currentProcedure.source !== 'manual')
    )
    if (reasonRequired && !reason.trim()) {
      showToast(
        decision === 'removed'
          ? 'Add a reason before removing this suggested procedure.'
          : 'Add a reason before confirming this manually added procedure.',
        'error'
      )
      return
    }
    setSavingKey(procedureKey)
    try {
      if (decision === 'completed') {
        // Validate the required checkpoints before sending the decision. This
        // keeps the user in the procedure workspace instead of producing an
        // avoidable 409 response from the API.
        try {
          const checkpointResponse = await axios.get(`/api/governance/cases/${concernId}/procedures/${procedureKey}/checkpoints`)
          const incomplete = (checkpointResponse.data.checkpoints || []).filter(item => item.requiredForClosure && !item.completed)
          if (incomplete.length > 0) {
            showToast(`Complete the ${incomplete.length} required procedure checkpoint${incomplete.length === 1 ? '' : 's'} first.`, 'error')
            return
          }
        } catch (error) {
          showToast(error.response?.data?.message || 'Unable to verify procedure checkpoints.', 'error')
          return
        }
      }
      const { data } = await axios.put(`/api/concerns/${concernId}/procedures`, { procedureKey, decision, reason })
      setWorkspace(data)
      setReasons(current => ({ ...current, [procedureKey]: '' }))
      showToast('Procedure decision saved.', 'success')
      onChanged?.()
    } catch (error) {
      showToast(error.response?.data?.message || 'Unable to save procedure decision.', 'error')
    } finally { setSavingKey('') }
  }

  const activeKeys = new Set(workspace.procedures.map(item => item.key))
  const manualOptions = workspace.availableProcedures.filter(item => !activeKeys.has(item.key))

  return (
    <section className="rounded-xl border border-emerald-200 bg-emerald-50/40 p-4">
      <h3 className="font-bold text-emerald-900">Applicable procedures and references</h3>
      <p className="mt-1 text-xs text-emerald-800">Suggestions come from category and confirmed classifications. Authorized personnel must confirm or override them.</p>
      <div className="mt-3 space-y-3">
        {workspace.procedures.map(item => (
          <div key={item.key} className="rounded-lg border border-emerald-100 bg-white p-3">
            <div className="flex flex-col justify-between gap-2 sm:flex-row">
              <div><p className="text-sm font-bold text-gray-900">{item.name}</p><p className="text-xs text-gray-600">{item.referenceCode || item.type} · {item.source.replaceAll('_', ' ')}{item.suggestionType ? ` · ${item.suggestionType}` : ''}</p></div>
              <span className="self-start rounded-full bg-gray-100 px-2 py-1 text-xs font-semibold capitalize">{item.decision}</span>
            </div>
            {item.internalDescription && <p className="mt-2 text-xs text-gray-700">{item.internalDescription}</p>}
            {item.decisionReason && <p className="mt-2 text-xs"><span className="font-semibold">Recorded reason:</span> {item.decisionReason}</p>}
            <input value={reasons[item.key] || ''} onChange={e => setReasons({ ...reasons, [item.key]: e.target.value })} placeholder={item.source === 'manual' ? 'Reason required for this manual procedure' : 'Reason required when removing this suggestion'} className="mt-2 w-full rounded-lg border border-gray-300 px-3 py-2 text-xs" />
            <div className="mt-2 flex flex-wrap gap-2">
              <button type="button" onClick={() => decide(item.key, 'confirmed', reasons[item.key])} disabled={savingKey === item.key} className="rounded bg-emerald-700 px-3 py-1.5 text-xs font-bold text-white">Confirm</button>
              <button type="button" onClick={() => decide(item.key, 'completed', reasons[item.key])} disabled={savingKey === item.key} title="Complete all required procedure checkpoints first" className="rounded bg-blue-700 px-3 py-1.5 text-xs font-bold text-white">Complete</button>
              <button type="button" onClick={() => decide(item.key, 'removed', reasons[item.key])} disabled={savingKey === item.key} className="rounded bg-red-100 px-3 py-1.5 text-xs font-bold text-red-800">Remove</button>
            </div>
          </div>
        ))}
      </div>
      <div className="mt-4 rounded-lg border border-emerald-200 bg-white p-3">
        <p className="text-sm font-bold text-emerald-900">Add manual procedure/reference</p>
        <div className="mt-2 grid grid-cols-1 gap-2 md:grid-cols-[1fr_2fr_auto]">
          <select value={manualKey} onChange={e => setManualKey(e.target.value)} className="rounded-lg border border-gray-300 px-3 py-2 text-sm"><option value="">Select item</option>{manualOptions.map(item => <option key={item.key} value={item.key}>{item.name}</option>)}</select>
          <input value={manualReason} onChange={e => setManualReason(e.target.value)} placeholder="Reason for manual addition *" className="rounded-lg border border-gray-300 px-3 py-2 text-sm" />
          <button type="button" onClick={() => decide(manualKey, 'confirmed', manualReason)} disabled={!manualKey || !manualReason.trim() || savingKey === manualKey} className="rounded-lg bg-emerald-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">Add</button>
        </div>
      </div>
    </section>
  )
}

export default ApplicableProceduresSection
