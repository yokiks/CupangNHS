import { useState, useEffect, useCallback, useRef, useMemo } from 'react'
import { useNavigate } from 'react-router-dom'
import axios from 'axios'
import { useToast } from '../../context/ToastContext'
import { useFormDialog } from '../FormDialog'
import Spinner from '../Spinner'
import ConcernFilters from './ConcernFilters'
import ConcernCard from './ConcernCard'
import Pagination from '../Pagination'
import { subscribeToAuthenticatedEvents } from '../../utils/secureFiles'
import FollowUpQueue from './FollowUpQueue'
import { displayStage, isFinalStage } from '../../utils/caseStages'
import { listMyConcerns } from '../../lib/concerns'

const STAGE_FILTERS = ['triage', 'assessed', 'active_intervention', 'referred', 'follow_up', 'closure_review', 'closed', 'withdrawn']

const ConcernList = ({ isCounselor, onViewReport, onGenerateOverallReport, generatingReport, refreshKey }) => {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const openDialog = useFormDialog()
  const [concerns, setConcerns] = useState([])
  const [filteredConcerns, setFilteredConcerns] = useState([])
  const [loading, setLoading] = useState(true)
  const [loadError, setLoadError] = useState('')
  const [studentActivity, setStudentActivity] = useState({
    frequentReporters: [],
    frequentlyInvolved: [],
  })
  const [schoolYears, setSchoolYears] = useState([])
  const [activitySchoolYearId, setActivitySchoolYearId] = useState('')
  const [showFlagged, setShowFlagged] = useState(false)
  const [updatingId, setUpdatingId] = useState(null)
  const [deletingId, setDeletingId] = useState(null)
  const [restoringId, setRestoringId] = useState(null)
  const eventSourceRef = useRef(null)

  const [statusFilter, setStatusFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [severityFilter, setSeverityFilter] = useState('all')
  const [classificationFilter, setClassificationFilter] = useState('all')
  const [assigneeFilter, setAssigneeFilter] = useState('all')
  const [dueStatusFilter, setDueStatusFilter] = useState('all')
  const [sortBy, setSortBy] = useState('created_at')
  const [sortOrder, setSortOrder] = useState('DESC')
  const [searchQuery, setSearchQuery] = useState('')
  const [currentPage, setCurrentPage] = useState(1)
  const PAGE_SIZE = 6

  const fetchConcerns = useCallback(async (overrideStatus = null) => {
    setLoadError('')
    setLoading(true)
    try {
      const params = new URLSearchParams()
      const currentStatus = overrideStatus ?? statusFilter
      if (['pending', 'in_progress', 'resolved'].includes(currentStatus)) params.append('status', currentStatus)
      if (STAGE_FILTERS.includes(currentStatus)) params.append('lifecycleStage', currentStatus)
      if (currentStatus === 'archived' || currentStatus === 'deleted') params.append('archiveState', 'archived')
      if (categoryFilter !== 'all') params.append('category', categoryFilter)
      if (isCounselor && severityFilter !== 'all') params.append('severity', severityFilter)
      if (isCounselor && classificationFilter !== 'all') params.append('classification', classificationFilter)
      if (isCounselor && assigneeFilter !== 'all') params.append('assigneeId', assigneeFilter)
      if (isCounselor && dueStatusFilter !== 'all') params.append('dueStatus', dueStatusFilter)
      params.append('sortBy', sortBy)
      params.append('sortOrder', sortOrder)

      // Students read their own list from Supabase; the counselor queue still
      // uses the Express API until slice 4.
      const concernsFromServer = isCounselor
        ? (await axios.get(`/api/concerns?${params.toString()}`)).data
        : await listMyConcerns(Object.fromEntries(params))
      const visibleConcerns = concernsFromServer

      setConcerns(visibleConcerns)
      setFilteredConcerns(visibleConcerns)
    } catch (error) {
      console.error('Error fetching concerns:', error)
      setLoadError(error.response?.data?.message || (!isCounselor && error.message) || 'Unable to load the concern queue. Check the connection and try again.')
    } finally {
      setLoading(false)
    }
  }, [statusFilter, categoryFilter, severityFilter, classificationFilter, assigneeFilter, dueStatusFilter, sortBy, sortOrder, isCounselor])

  useEffect(() => {
    fetchConcerns()
  }, [fetchConcerns, refreshKey])

  useEffect(() => {
    if (isCounselor) {
      axios.get('/api/school-years')
        .then(({ data }) => {
          setSchoolYears(data)
          setActivitySchoolYearId(current => current || String(data.find(year => year.status === 'active')?.id || data[0]?.id || ''))
        })
        .catch(() => {})
    }
  }, [isCounselor])

  useEffect(() => {
    if (!isCounselor || !activitySchoolYearId) return

    axios.get('/api/concerns/flagged-students', {
      params: { schoolYearId: activitySchoolYearId },
    })
      .then(({ data }) => setStudentActivity(data))
      .catch(() => setStudentActivity({ frequentReporters: [], frequentlyInvolved: [] }))
  }, [isCounselor, activitySchoolYearId, refreshKey, concerns])

  useEffect(() => {
    const unsubscribe = subscribeToAuthenticatedEvents({
      handlers: {
        'concern:statusUpdate': (data) => {
        setConcerns(prev => prev.map(c =>
          c.id === data.concernId ? { ...c, status: data.newStatus, updatedAt: data.updatedAt } : c
        ))
        },
        'concern:new': () => fetchConcerns(),
        'concern:message': () => fetchConcerns(),
        'urgent-alert:acknowledged': () => fetchConcerns(),
        'concern:deleted': (data) => {
          setConcerns(prev => prev.filter(c => c.id !== data.concernId))
        },
        'concern:archived': (data) => {
          setConcerns(prev => prev.filter(c => c.id !== data.concernId))
        },
      },
    })
    eventSourceRef.current = unsubscribe

    return () => {
      unsubscribe()
      eventSourceRef.current = null
    }
  }, [fetchConcerns])

  useEffect(() => {
    const refresh = () => fetchConcerns()
    window.addEventListener('concerns:refresh', refresh)
    return () => window.removeEventListener('concerns:refresh', refresh)
  }, [fetchConcerns])

  useEffect(() => {
    const markRead = (event) => {
      const concernId = Number(event.detail?.concernId)
      setConcerns(prev => prev.map(c => c.id === concernId ? { ...c, unreadMessages: 0 } : c))
    }
    window.addEventListener('concern:messages-read', markRead)
    return () => window.removeEventListener('concern:messages-read', markRead)
  }, [])

  useEffect(() => {
    // The stage shown can differ from the stored stage for concerns nobody has
    // opened yet, so stage filters are checked against the displayed stage.
    let filtered = STAGE_FILTERS.includes(statusFilter)
      ? concerns.filter(c => displayStage(c) === statusFilter)
      : concerns
    if (searchQuery.trim()) {
      const q = searchQuery.toLowerCase()
      filtered = filtered.filter(c =>
        c.title.toLowerCase().includes(q) ||
        c.description.toLowerCase().includes(q) ||
        (isCounselor && (
          `${c.firstName} ${c.lastName}`.toLowerCase().includes(q) ||
          c.studentId?.toLowerCase().includes(q)
        ))
      )
    }
    
    setFilteredConcerns(filtered)
  }, [searchQuery, concerns, isCounselor, statusFilter])

  useEffect(() => {
    setCurrentPage(1)
  }, [searchQuery, statusFilter, categoryFilter, severityFilter, classificationFilter, assigneeFilter, dueStatusFilter, sortBy, sortOrder, concerns])

  const handleStatusUpdate = async (concernId, newStatus) => {
    setUpdatingId(concernId)
    try {
      setConcerns(prev => prev.map(c =>
        c.id === concernId ? { ...c, status: newStatus, updatedAt: new Date().toISOString() } : c
      ))
      await axios.patch(`/api/concerns/${concernId}`, { status: newStatus })
      fetchConcerns()
      window.dispatchEvent(new CustomEvent('notifications:refresh'))
    } catch {
      showToast('Failed to update status. Please try again.', 'error')
      fetchConcerns()
    } finally {
      setUpdatingId(null)
    }
  }

  const handleDelete = async (concernId) => {
    const values = await openDialog({
      title: 'Move to records archive',
      description: 'The case leaves the active queue but stays in the records archive. The student keeps read-only access.',
      submitLabel: 'Archive',
      fields: [{ name: 'reason', label: 'Archive reason', type: 'textarea', required: true }],
    })
    if (!values) return
    const { reason } = values
    setDeletingId(concernId)
    setConcerns(prev => prev.filter(c => c.id !== concernId))
    setFilteredConcerns(prev => prev.filter(c => c.id !== concernId))
    try {
      await axios.post(`/api/concerns/${concernId}/archive`, { reason })
      setCurrentPage(1)
      await fetchConcerns()
      showToast('Concern archived successfully.', 'success')
    } catch {
      showToast('Failed to archive concern. Please try again.', 'error')
      fetchConcerns()
    } finally {
      setDeletingId(null)
    }
  }

  const handleRestore = async (concernId) => {
    const values = await openDialog({
      title: 'Return case from archive',
      submitLabel: 'Return from archive',
      fields: [{ name: 'reason', label: 'Reason for returning this case', type: 'textarea', required: true }],
    })
    if (!values) return
    const { reason } = values
    setRestoringId(concernId)
    try {
      const res = await axios.post(`/api/concerns/${concernId}/unarchive`, { reason })
      showToast(res.data?.message || 'Concern restored.', 'success')
      setCurrentPage(1)
      await fetchConcerns(statusFilter)
      window.dispatchEvent(new CustomEvent('notifications:refresh'))
    } catch (error) {
      showToast(error.response?.data?.message || 'Failed to restore concern. Please try again.', 'error')
    } finally {
      setRestoringId(null)
    }
  }

  const frequentReporters = studentActivity.frequentReporters || []
  const frequentlyInvolved = studentActivity.frequentlyInvolved || []
  const activityStudentCount = new Set([
    ...frequentReporters.map(student => student.id),
    ...frequentlyInvolved.map(student => student.id),
  ]).size
  const selectedActivitySchoolYear = schoolYears.find(year => String(year.id) === String(activitySchoolYearId))
  const activityTitle = selectedActivitySchoolYear?.status === 'active'
    ? 'Student Concern Activity'
    : 'Historical Concern Activity'

  const formatAccountStatus = (status) => String(status || '')
    .replaceAll('_', ' ')
    .replace(/\b\w/g, letter => letter.toUpperCase())

  const pagedConcerns = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE
    return filteredConcerns.slice(start, start + PAGE_SIZE)
  }, [filteredConcerns, currentPage])

  const totalPages = Math.max(1, Math.ceil(filteredConcerns.length / PAGE_SIZE))
  const unacknowledgedUrgentConcerns = useMemo(() => concerns.filter(concern => (
    concern.immediateActionRequired && concern.urgentAlert && !concern.urgentAlert.acknowledged && concern.status !== 'deleted'
  )), [concerns])
  const dashboardMetrics = useMemo(() => ({
    total: concerns.length,
    pending: concerns.filter(concern => displayStage(concern) === 'submitted').length,
    inProgress: concerns.filter(concern => !['submitted'].includes(displayStage(concern)) && !isFinalStage(displayStage(concern))).length,
    resolved: concerns.filter(concern => isFinalStage(displayStage(concern))).length,
    urgent: unacknowledgedUrgentConcerns.length,
    due: concerns.filter(concern => ['due', 'overdue'].includes(concern.nextFollowUp?.dueState)).length,
    unassessed: concerns.filter(concern => !concern.assessment).length,
  }), [concerns, unacknowledgedUrgentConcerns])

  const focusMetric = (metricKey) => {
    setShowFlagged(false)
    setSearchQuery('')
    setCategoryFilter('all')
    setSeverityFilter('all')
    setClassificationFilter('all')
    setAssigneeFilter('all')
    setDueStatusFilter('all')
    if (metricKey === 'pending') {
      setStatusFilter('pending')
    } else if (metricKey === 'inProgress') {
      setStatusFilter('in_progress')
    } else if (metricKey === 'resolved') {
      setStatusFilter('resolved')
    } else {
      setStatusFilter('all')
    }
  }

  return (
    <div className="bg-white rounded-xl shadow-lg p-6 md:p-8">
      <section className="mb-6 rounded-2xl border border-primary-100 bg-gradient-to-br from-primary-50 via-white to-slate-50 p-4 md:p-5" aria-label="Concern dashboard summary">
        <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary-700">Workspace overview</p>
            <h3 className="mt-1 text-lg font-bold text-gray-900">{isCounselor ? 'Case workload at a glance' : 'Your concern activity'}</h3>
          </div>
          <p className="text-xs text-gray-500">Counts reflect the current concern view.</p>
        </div>
        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {[
            { key: 'total', label: 'Total', value: dashboardMetrics.total, tone: 'border-slate-200 bg-white text-slate-900' },
            { key: 'pending', label: 'New (not opened)', value: dashboardMetrics.pending, tone: 'border-amber-200 bg-amber-50 text-amber-900' },
            { key: 'inProgress', label: 'In progress', value: dashboardMetrics.inProgress, tone: 'border-blue-200 bg-blue-50 text-blue-900' },
            { key: 'resolved', label: 'Resolved', value: dashboardMetrics.resolved, tone: 'border-emerald-200 bg-emerald-50 text-emerald-900' },
            ...(isCounselor ? [
              { key: 'urgent', label: 'Urgent alerts', value: dashboardMetrics.urgent, tone: 'border-red-200 bg-red-50 text-red-900' },
              { key: 'due', label: 'Follow-ups due', value: dashboardMetrics.due, tone: 'border-cyan-200 bg-cyan-50 text-cyan-900' },
            ] : []),
          ].map(metric => {
            const canFocus = ['total', 'pending', 'inProgress', 'resolved'].includes(metric.key)
            const content = <>
              <span className="block text-2xl font-black leading-none">{metric.value}</span>
              <span className="mt-1 block text-xs font-semibold">{metric.label}</span>
              {canFocus && <span className="mt-1 block text-[11px] font-medium opacity-70">View cases →</span>}
            </>
            return canFocus ? (
              <button
                key={metric.key}
                type="button"
                onClick={() => focusMetric(metric.key)}
                title={`Show ${metric.label.toLowerCase()}`}
                className={`rounded-xl border p-3 text-left transition hover:-translate-y-0.5 hover:shadow-sm focus:outline-none focus:ring-2 focus:ring-primary-500 ${metric.tone}`}
              >
                {content}
              </button>
            ) : (
              <div key={metric.key} className={`rounded-xl border p-3 ${metric.tone}`}>
                {content}
              </div>
            )
          })}
        </div>
      </section>
      {isCounselor && <FollowUpQueue onOpenConcern={onViewReport} />}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
        <div className="flex flex-col gap-3">
          <h2 className="text-xl sm:text-2xl font-bold text-primary-600">
            {isCounselor ? 'Concern queue' : 'My concerns'}
            <span className="ml-2 align-middle text-sm font-semibold text-gray-500">{filteredConcerns.length} shown</span>
          </h2>
        </div>
        <div className="flex flex-wrap gap-2">
          {isCounselor && (
            <button
              onClick={() => setShowFlagged(v => !v)}
              className="px-4 py-2 bg-amber-500 text-white rounded-lg hover:bg-amber-600 transition font-semibold text-sm flex items-center gap-1"
            >
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20"><path d="M3 6a3 3 0 013-3h10l-4 4 4 4H6a3 3 0 01-3-3V6z" /></svg>
              {activityTitle} ({activityStudentCount})
            </button>
          )}
          {isCounselor && (
            <button
              type="button"
              onClick={() => {
                setShowFlagged(false)
                setStatusFilter((current) => current === 'archived' ? 'all' : 'archived')
              }}
              className={`px-4 py-2 rounded-lg transition font-semibold text-sm flex items-center gap-2 ${
                statusFilter === 'archived'
                  ? 'bg-red-600 text-white hover:bg-red-700'
                  : 'bg-red-100 text-red-700 hover:bg-red-200'
              }`}
            >
              <svg className="w-4 h-4" fill="currentColor" viewBox="0 0 20 20">
                <path fillRule="evenodd" d="M8.5 2a1 1 0 00-.894.553L7.118 3.5H4a1 1 0 000 2h.293l.853 10.24A2.5 2.5 0 007.638 18h4.724a2.5 2.5 0 002.492-2.26l.853-10.24H16a1 1 0 100-2h-3.118l-.488-.947A1 1 0 0011.5 2h-3zM7.5 7a.75.75 0 01.75.75v6.5a.75.75 0 01-1.5 0v-6.5A.75.75 0 017.5 7zm5 0a.75.75 0 01.75.75v6.5a.75.75 0 01-1.5 0v-6.5A.75.75 0 0112.5 7z" clipRule="evenodd" />
              </svg>
              {statusFilter === 'archived' ? 'Back to Active Concerns' : 'Records Archive'}
            </button>
          )}
          {isCounselor && (
            <button
              onClick={onGenerateOverallReport}
              disabled={generatingReport}
              className="px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-semibold text-sm disabled:opacity-50 flex items-center gap-2"
            >
              {generatingReport && <Spinner />}
              {generatingReport ? 'Generating...' : 'Generate Overall Report'}
            </button>
          )}
        </div>
      </div>

      {isCounselor && showFlagged && (
        <div className="mb-6 p-4 bg-amber-50 border border-amber-200 rounded-xl">
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 mb-4">
            <div>
              <h3 className="font-bold text-amber-900 text-sm">{activityTitle}</h3>
              <p className="text-xs text-amber-800">Students appearing in at least two concerns. Archived records remain included for audit history.</p>
            </div>
            <label className="flex items-center gap-2 text-xs font-semibold text-amber-900">
              School Year
              <select
                value={activitySchoolYearId}
                onChange={event => setActivitySchoolYearId(event.target.value)}
                className="rounded-lg border border-amber-300 bg-white px-3 py-2 text-sm text-gray-800 focus:outline-none focus:ring-2 focus:ring-amber-400"
              >
                {schoolYears.map(year => (
                  <option key={year.id} value={year.id}>
                    {year.label}{year.status === 'active' ? ' (Active)' : ''}
                  </option>
                ))}
              </select>
            </label>
          </div>

          <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {[
              { title: 'Frequent Reporters', students: frequentReporters, countKey: 'reportCount', suffix: 'raised' },
              { title: 'Frequently Involved', students: frequentlyInvolved, countKey: 'involvedCount', suffix: 'involved' },
            ].map(group => (
              <section key={group.title} className="rounded-lg border border-amber-200 bg-white/70 p-3">
                <h4 className="mb-2 text-sm font-bold text-gray-800">{group.title}</h4>
                {group.students.length === 0 ? (
                  <p className="text-xs text-gray-600">No students reached the two-concern threshold for this school year.</p>
                ) : (
                  <div className="space-y-2">
                    {group.students.map(student => (
                      <button
                        key={student.id}
                        onClick={() => navigate(`/dashboard/student/${student.id}`)}
                        className="flex w-full items-center justify-between rounded-lg border border-amber-200 bg-amber-100 p-2 text-left text-sm text-amber-900 transition hover:shadow-sm"
                      >
                        <span>
                          <span className="block font-medium">{student.firstName} {student.lastName}</span>
                          {student.accountStatus && student.accountStatus !== 'active' && (
                            <span className="block text-xs text-gray-600">{formatAccountStatus(student.accountStatus)}</span>
                          )}
                        </span>
                        <span className="ml-2 text-right">
                          <span className="block font-bold">{student[group.countKey]} {group.suffix}</span>
                          <span className="block text-xs font-medium text-amber-800">
                            {student.currentCount} non-archived · {student.archivedCount} archived
                          </span>
                        </span>
                      </button>
                    ))}
                  </div>
                )}
              </section>
            ))}
          </div>
        </div>
      )}

      {isCounselor && unacknowledgedUrgentConcerns.length > 0 && (
        <section className="mb-6 rounded-xl border-2 border-red-400 bg-red-50 p-4" aria-labelledby="urgent-alerts-heading">
          <div className="flex items-start gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-red-600 font-bold text-white" aria-hidden="true">!</div>
            <div className="min-w-0 flex-1">
              <h3 id="urgent-alerts-heading" className="font-bold text-red-900">
                Urgent alerts awaiting acknowledgment ({unacknowledgedUrgentConcerns.length})
              </h3>
              <p className="mt-1 text-xs text-red-800">Open each concern, record the initial action, and acknowledge the alert. Acknowledgment does not replace assessment.</p>
              <div className="mt-3 grid grid-cols-1 gap-2 md:grid-cols-2">
                {unacknowledgedUrgentConcerns.map(concern => (
                  <button
                    key={concern.id}
                    type="button"
                    onClick={() => onViewReport?.(concern)}
                    className="rounded-lg border border-red-300 bg-white p-3 text-left transition hover:bg-red-100"
                  >
                    <span className="block truncate text-sm font-bold text-red-900">{concern.title}</span>
                    <span className="mt-1 block text-xs text-red-700">Submitted by {concern.firstName} {concern.lastName}</span>
                  </button>
                ))}
              </div>
            </div>
          </div>
        </section>
      )}

        <ConcernFilters
        searchQuery={searchQuery}
        onSearchChange={setSearchQuery}
        statusFilter={statusFilter}
        onStatusChange={setStatusFilter}
        categoryFilter={categoryFilter}
        onCategoryChange={setCategoryFilter}
        sortBy={sortBy}
        onSortByChange={setSortBy}
        sortOrder={sortOrder}
        onSortOrderChange={setSortOrder}
        includeArchived={isCounselor}
        isCounselor={isCounselor}
        severityFilter={severityFilter}
        onSeverityChange={setSeverityFilter}
        classificationFilter={classificationFilter}
        onClassificationChange={setClassificationFilter}
        assigneeFilter={assigneeFilter}
        onAssigneeChange={setAssigneeFilter}
        dueStatusFilter={dueStatusFilter}
        onDueStatusChange={setDueStatusFilter}
        quickViewCounts={{
          triage: dashboardMetrics.pending,
          high: concerns.filter(concern => concern.assessment?.severity === 'high_risk').length,
          overdue: concerns.filter(concern => concern.nextFollowUp?.dueState === 'overdue').length,
          unassessed: dashboardMetrics.unassessed,
        }}
      />

      {loading ? (
        <div className="text-center py-8">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600 mx-auto"></div>
          <p className="mt-3 text-sm text-gray-500">Loading concern queue...</p>
        </div>
      ) : loadError ? (
        <div role="alert" className="rounded-xl border border-red-200 bg-red-50 p-5 text-center">
          <p className="font-semibold text-red-900">The concern queue could not be loaded.</p>
          <p className="mt-1 text-sm text-red-800">{loadError}</p>
          <button
            type="button"
            onClick={() => fetchConcerns()}
            className="mt-3 rounded-lg bg-red-700 px-4 py-2 text-sm font-bold text-white transition hover:bg-red-800"
          >
            Try again
          </button>
        </div>
      ) : filteredConcerns.length === 0 ? (
        <div className="empty-state">
          <p className="font-semibold text-gray-700">
            {isCounselor ? 'No concerns match this view.' : 'You have not submitted any concerns yet.'}
          </p>
          <p className="mt-1">
            {isCounselor
              ? 'Try a different filter or check the Records Archive.'
              : 'Concerns you submit to the Guidance Office will appear here so you can track their progress.'}
          </p>
        </div>
      ) : (
        <>
          <div className="space-y-4">
            {pagedConcerns.map((concern) => (
              <ConcernCard
                key={concern.id}
                concern={concern}
                isCounselor={isCounselor}
                onStatusUpdate={handleStatusUpdate}
                onDelete={handleDelete}
                onRestore={handleRestore}
                onViewReport={onViewReport}
                isUpdating={updatingId === concern.id}
                isDeleting={deletingId === concern.id}
                isRestoring={restoringId === concern.id}
              />
            ))}
          </div>
          <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
        </>
      )}
    </div>
  )
}

export default ConcernList
