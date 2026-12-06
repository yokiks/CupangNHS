import { useEffect, useState } from 'react'
import axios from 'axios'

const QUEUES = [
  ['all', 'My follow-ups'], ['today', 'Due today'], ['due_soon', 'Due soon'], ['overdue', 'Overdue'], ['high_risk', 'High-Risk'], ['legacy', 'Legacy review'],
]

const FollowUpQueue = ({ onOpenConcern }) => {
  const [queue, setQueue] = useState('all')
  const [data, setData] = useState({ followUps: [], counts: {} })
  const [loading, setLoading] = useState(true)
  const load = async () => {
    try { const result = await axios.get('/api/follow-ups/my', { params: { queue } }); setData(result.data) }
    catch { setData({ followUps: [], counts: {} }) }
    finally { setLoading(false) }
  }
  useEffect(() => { setLoading(true); load() }, [queue])
  useEffect(() => { const refresh = () => load(); window.addEventListener('followups:refresh', refresh); return () => window.removeEventListener('followups:refresh', refresh) }, [queue])

  const countFor = key => key === 'all' ? data.followUps.length : ({ today: data.counts.due_today, legacy: data.counts.legacy_unscheduled }[key] ?? data.counts[key] ?? 0)
  return <section className="mb-6 rounded-xl border border-cyan-200 bg-cyan-50 p-4">
    <div className="flex flex-wrap items-center justify-between gap-2"><div><h3 className="font-bold text-cyan-950">Follow-up work queue</h3><p className="text-xs text-cyan-900">Due states and authorized reminders are calculated by the server.</p></div><button onClick={load} className="rounded border border-cyan-300 bg-white px-3 py-1 text-xs font-semibold">Refresh</button></div>
    <div className="mt-3 flex flex-wrap gap-2">{QUEUES.map(([key, text]) => <button key={key} onClick={() => setQueue(key)} className={`rounded-full px-3 py-1 text-xs font-bold ${queue === key ? 'bg-cyan-700 text-white' : 'bg-white text-cyan-900'}`}>{text}{key !== 'all' ? ` (${countFor(key)})` : ''}</button>)}</div>
    {loading ? <p className="mt-3 text-sm text-gray-600">Loading follow-ups...</p> : data.followUps.length === 0 ? <p className="mt-3 text-sm text-gray-600">No follow-ups in this queue.</p> : <div className="mt-3 grid gap-2 md:grid-cols-2">{data.followUps.map(item => <button key={item.id} onClick={() => onOpenConcern({ id: item.concernId, status: 'in_review' })} className={`rounded-lg border bg-white p-3 text-left text-sm ${item.dueState === 'overdue' ? 'border-red-400' : 'border-cyan-200'}`}><span className="block font-bold text-gray-900">{item.concernTitle}</span><span className="block text-xs text-gray-600">{item.contactType || 'Legacy follow-up review'} · {item.dueAt ? new Date(item.dueAt).toLocaleString() : 'Unscheduled'}</span><span className={`mt-1 inline-block text-xs font-bold ${item.dueState === 'overdue' ? 'text-red-700' : 'text-cyan-800'}`}>{item.dueState.replaceAll('_', ' ')}</span>{item.studentResponse === 'reschedule_requested' && <span className="ml-2 inline-block rounded bg-amber-100 px-2 text-xs font-bold text-amber-900">Reschedule requested</span>}{item.studentResponse === 'confirmed' && <span className="ml-2 inline-block text-xs font-bold text-green-700">✓ Confirmed</span>}</button>)}</div>}
  </section>
}

export default FollowUpQueue
