import { useEffect, useState } from 'react'
import axios from 'axios'
import { getMyAssignedCases, getCaseWorkspace } from '../../lib/governance'
import { errorMessage } from '../../lib/supabase'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'

const ROLE_LABELS = {
  adviser: 'Adviser coordination', administrator: 'System administration', cpc_member: 'Child Protection Committee',
  school_head: 'School protection oversight', mental_health_personnel: 'Mental-health/Care Center', records_auditor: 'Records audit',
}

const SpecializedOperationsDashboard = () => {
  const { user } = useAuth()
  const { showToast } = useToast()
  const [cases, setCases] = useState([])
  const [workspace, setWorkspace] = useState(null)
  const [reports, setReports] = useState(null)

  useEffect(() => {
    getMyAssignedCases().then(result => setCases(result?.cases || [])).catch(error => showToast(errorMessage(error, 'Unable to load assigned cases.'), 'error'))
    if (['administrator', 'school_head', 'records_auditor'].includes(user?.role)) {
      Promise.all([
        user.role !== 'records_auditor' ? axios.get('/api/governance/reports/operational') : Promise.resolve({ data: null }),
        axios.get('/api/governance/reports/trends'),
      ]).then(([operational, trends]) => setReports({ operational: operational.data, trends: trends.data })).catch(() => {})
    }
  }, [showToast, user?.role])

  const openCase = async id => {
    try {
      setWorkspace(await getCaseWorkspace(id))
    } catch (error) {
      showToast(errorMessage(error, 'Unable to open the assigned case workspace.'), 'error')
    }
  }

  return (
    <div className="space-y-6">
      <section className="rounded-2xl border border-primary-100 bg-white p-5 shadow-lg">
        <h2 className="text-xl font-bold text-primary-800">{ROLE_LABELS[user?.role] || 'Authorized operations'}</h2>
        <p className="mt-1 text-sm text-gray-600">Only explicitly assigned cases and approved data sections are shown.</p>
        <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-3">
          {cases.map(item => (
            <button key={item.id} type="button" onClick={() => openCase(item.id)} className="rounded-xl border border-gray-200 p-4 text-left hover:border-primary-400 hover:bg-primary-50">
              <div className="font-bold text-gray-900">Case #{item.id}</div>
              <div className="mt-1 text-sm text-gray-700">{item.categoryLabel || 'Concern'}</div>
              <div className="mt-2 text-xs capitalize text-gray-500">{item.lifecycleStage.replaceAll('_', ' ')} · {item.confidentialityCeiling.replaceAll('_', ' ')}</div>
              <div className="mt-2 text-xs text-primary-700">{item.scopes.join(', ')}</div>
            </button>
          ))}
          {!cases.length && <p className="text-sm text-gray-600">No active case assignment is available for this account.</p>}
        </div>
      </section>

      {workspace && (
        <section className="rounded-2xl border border-primary-100 bg-white p-5 shadow-lg">
          <div className="flex items-center justify-between"><h2 className="text-lg font-bold text-primary-800">Scoped case #{workspace.case.id}</h2><button onClick={() => setWorkspace(null)} className="text-sm font-semibold text-gray-600">Close</button></div>
          <div className="mt-3 grid gap-2 text-sm sm:grid-cols-3"><div><b>Category:</b> {workspace.case.categoryLabel}</div><div><b>Stage:</b> {workspace.case.lifecycleStage}</div>{workspace.case.severity && <div><b>Severity:</b> {workspace.case.severity}</div>}</div>
          {workspace.coordination && <ScopedList title="Coordination" items={workspace.coordination} />}
          {workspace.referrals && <ScopedList title="Referrals" items={workspace.referrals} />}
          {workspace.followUps && <ScopedList title="Follow-ups" items={workspace.followUps} />}
        </section>
      )}

      {reports && (
        <section className="rounded-2xl border border-emerald-100 bg-white p-5 shadow-lg">
          <h2 className="text-lg font-bold text-emerald-800">Authorized aggregate reporting</h2>
          <p className="mt-1 text-sm text-gray-600">Trend data is de-identified and contains no student names, LRNs, titles, or narratives.</p>
          <div className="mt-4 grid gap-4 md:grid-cols-2">
            <MetricList title="Category trends" items={reports.trends?.categories} />
            <MetricList title="Lifecycle stages" items={reports.operational?.lifecycleStages} />
          </div>
        </section>
      )}
    </div>
  )
}

const ScopedList = ({ title, items }) => <div className="mt-4"><h3 className="text-sm font-bold uppercase text-gray-700">{title}</h3><div className="mt-2 space-y-2">{items.map(item => <div key={item.id} className="rounded-lg border border-gray-200 bg-gray-50 p-3 text-sm">{Object.entries(item).filter(([key, value]) => key !== 'id' && value).map(([key, value]) => <div key={key}><b className="capitalize">{key.replaceAll('_', ' ')}:</b> {String(value)}</div>)}</div>)}</div></div>
const MetricList = ({ title, items = [] }) => <div><h3 className="text-sm font-bold text-gray-800">{title}</h3><div className="mt-2 space-y-1">{items?.map(item => <div key={item.label} className="flex justify-between rounded bg-gray-50 px-3 py-2 text-sm"><span>{item.label}</span><b>{item.count}</b></div>)}</div></div>

export default SpecializedOperationsDashboard

