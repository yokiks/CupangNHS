import { useEffect, useState } from 'react'
import { getClassifications, listSpecialClassifications } from '../../lib/caseWork'
import { caseActions } from '../../lib/caseWorkspace'
import { useCase } from '../../context/CaseContext'
import { useToast } from '../../context/ToastContext'

const SpecialClassificationSection = () => {
  const { showToast } = useToast()
  const { concernId, run, busy } = useCase()
  const [catalog, setCatalog] = useState([])
  const [selections, setSelections] = useState({})
  const saving = busy === 'save-classifications'

  // Loaded once per case: later reloads leave the counselor's selections alone.
  useEffect(() => {
    Promise.all([
      listSpecialClassifications(),
      getClassifications(concernId),
    ]).then(([metadata, current]) => {
      setCatalog(metadata.classifications || [])
      setSelections(Object.fromEntries((current.classifications || []).map(item => [item.key, item.reason || ''])))
    }).catch(() => showToast('Unable to load special classifications.', 'error'))
  }, [concernId, showToast])

  const toggle = key => setSelections(current => {
    const next = { ...current }
    if (Object.hasOwn(next, key)) delete next[key]
    else next[key] = ''
    return next
  })

  const save = async () => {
    const classifications = Object.entries(selections).map(([key, reason]) => ({ key, reason }))
    if (classifications.some(item => !item.reason.trim())) {
      showToast('Record a reason for every selected classification.', 'error')
      return
    }
    // Classifications feed the procedure suggestions, which reload after this.
    run(caseActions.saveClassifications(classifications), { success: 'Special classifications saved.', error: 'Unable to save classifications.' })
      .catch(() => {})
  }

  return (
    <section className="rounded-xl border border-purple-200 bg-purple-50/40 p-4">
      <h3 className="font-bold text-purple-900">Case type and routing</h3>
      <p className="mt-1 text-xs text-purple-800">Select only the procedures that apply. These classifications add routing information; they do not replace the student&apos;s original category.</p>
      <div className="mt-3 space-y-3">
        {catalog.map(item => {
          const selected = Object.hasOwn(selections, item.key)
          return (
            <div key={item.key} className="rounded-lg border border-purple-100 bg-white p-3">
              <label className="flex items-start gap-2 text-sm font-semibold text-gray-800">
                <input type="checkbox" checked={selected} onChange={() => toggle(item.key)} className="mt-0.5" />
                <span>{item.label}<span className="mt-0.5 block text-xs font-normal text-gray-600">{item.description}</span></span>
              </label>
              {selected && <textarea value={selections[item.key]} onChange={e => setSelections({ ...selections, [item.key]: e.target.value })} rows="2" maxLength="5000" placeholder="Classification reason *" className="mt-2 w-full rounded-lg border border-purple-200 px-3 py-2 text-sm" />}
            </div>
          )
        })}
      </div>
      <button type="button" onClick={save} disabled={saving} className="mt-4 rounded-lg bg-purple-700 px-4 py-2 text-sm font-bold text-white disabled:opacity-50">{saving ? 'Saving...' : 'Save classifications'}</button>
    </section>
  )
}

export default SpecialClassificationSection
