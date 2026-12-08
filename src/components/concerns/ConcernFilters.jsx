import { useEffect, useMemo, useState } from 'react'
import { listAssignableUsers, listSpecialClassifications } from '../../lib/caseWork'
import { fetchCategoryCatalog } from '../../lib/concerns'

import { STAGE_LABELS } from '../../utils/caseStages'

const STATUS_FILTER_LABELS = {
  pending: 'New (not yet opened)',
  in_progress: 'All open cases',
  triage: STAGE_LABELS.triage,
  assessed: STAGE_LABELS.assessed,
  active_intervention: STAGE_LABELS.active_intervention,
  referred: STAGE_LABELS.referred,
  follow_up: STAGE_LABELS.follow_up,
  closure_review: STAGE_LABELS.closure_review,
  closed: STAGE_LABELS.closed,
  withdrawn: STAGE_LABELS.withdrawn,
  resolved: 'Resolved or withdrawn',
  archived: 'Records archive',
}

const ConcernFilters = ({
  searchQuery, onSearchChange,
  statusFilter, onStatusChange,
  categoryFilter, onCategoryChange,
  sortBy, onSortByChange,
  sortOrder, onSortOrderChange,
  hideStatusAndSort = false,
  includeArchived = false,
  isCounselor = false,
  severityFilter = 'all', onSeverityChange,
  classificationFilter = 'all', onClassificationChange,
  assigneeFilter = 'all', onAssigneeChange,
  dueStatusFilter = 'all', onDueStatusChange,
  quickViewCounts = {},
}) => {
  const [categories, setCategories] = useState([])
  const [classifications, setClassifications] = useState([])
  const [assignees, setAssignees] = useState([])
  const [filtersOpen, setFiltersOpen] = useState(false)

  useEffect(() => {
    fetchCategoryCatalog()
      .then((data) => setCategories([
        ...(data.categories || []),
        ...(data.legacyCategories || []),
      ]))
      .catch(() => setCategories([]))
  }, [])

  useEffect(() => {
    if (!isCounselor) return
    Promise.all([
      listSpecialClassifications(),
      listAssignableUsers(),
    ]).then(([classificationRes, assigneeRes]) => {
      setClassifications(classificationRes.classifications || [])
      setAssignees(assigneeRes.assignees || [])
    }).catch(() => {
      setClassifications([])
      setAssignees([])
    })
  }, [isCounselor])

  const resetFilters = () => {
    onSearchChange('')
    onStatusChange('all')
    onCategoryChange('all')
    onSortByChange('created_at')
    onSortOrderChange('DESC')
    if (isCounselor) {
      onSeverityChange('all')
      onClassificationChange('all')
      onAssigneeChange('all')
      onDueStatusChange('all')
    }
  }

  const hasActiveFilters = Boolean(
    searchQuery.trim() || statusFilter !== 'all' || categoryFilter !== 'all' ||
    sortBy !== 'created_at' || sortOrder !== 'DESC' ||
    (isCounselor && [severityFilter, classificationFilter, assigneeFilter, dueStatusFilter].some(value => value !== 'all'))
  )

  useEffect(() => {
    if (hasActiveFilters) setFiltersOpen(true)
  }, [hasActiveFilters])

  const activeQuickView = useMemo(() => {
    if (isCounselor && severityFilter === 'high_risk' && statusFilter === 'all') return 'high'
    if (isCounselor && dueStatusFilter === 'overdue' && statusFilter === 'all') return 'overdue'
    if (isCounselor && severityFilter === 'unassessed' && statusFilter === 'all') return 'unassessed'
    if (isCounselor && statusFilter === 'pending') return 'triage'
    if (isCounselor && [statusFilter, categoryFilter, severityFilter, classificationFilter, assigneeFilter, dueStatusFilter].every(value => value === 'all')) return 'all'
    return null
  }, [isCounselor, statusFilter, categoryFilter, severityFilter, classificationFilter, assigneeFilter, dueStatusFilter])

  const filterChips = [
    searchQuery.trim() && ['Search', searchQuery, () => onSearchChange('')],
    statusFilter !== 'all' && ['Stage', STATUS_FILTER_LABELS[statusFilter] || statusFilter, () => onStatusChange('all')],
    categoryFilter !== 'all' && ['Category', categories.find(item => item.key === categoryFilter)?.label || categoryFilter, () => onCategoryChange('all')],
    isCounselor && severityFilter !== 'all' && ['Severity', severityFilter === 'high_risk' ? 'High-risk' : severityFilter, () => onSeverityChange('all')],
    isCounselor && classificationFilter !== 'all' && ['Classification', classifications.find(item => item.key === classificationFilter)?.label || classificationFilter, () => onClassificationChange('all')],
    isCounselor && assigneeFilter !== 'all' && ['Assignee', assignees.find(item => String(item.id) === String(assigneeFilter)) ? `${assignees.find(item => String(item.id) === String(assigneeFilter)).firstName} ${assignees.find(item => String(item.id) === String(assigneeFilter)).lastName}` : assigneeFilter, () => onAssigneeChange('all')],
    isCounselor && dueStatusFilter !== 'all' && ['Deadline', dueStatusFilter.replaceAll('_', ' '), () => onDueStatusChange('all')],
  ].filter(Boolean)

  return (
    <>
      <div className="mb-6">
        <div className="flex flex-col gap-2 sm:flex-row">
          <div className="relative flex-1">
            <input
              type="search"
              placeholder="Search title, description, student, or ID..."
              value={searchQuery}
              onChange={(e) => onSearchChange(e.target.value)}
              className="w-full rounded-xl border border-gray-300 px-4 py-3 pr-10 focus:border-primary-500 focus:ring-2 focus:ring-primary-200"
              aria-label="Search concerns"
            />
            {searchQuery && <button type="button" onClick={() => onSearchChange('')} className="absolute right-3 top-1/2 -translate-y-1/2 rounded-full px-2 text-sm font-bold leading-none text-gray-400 hover:bg-gray-100 hover:text-gray-700" aria-label="Clear search">x</button>}
          </div>
          {hasActiveFilters && <button type="button" onClick={resetFilters} className="rounded-xl border border-gray-300 bg-white px-4 py-2 text-sm font-bold text-gray-700 hover:bg-gray-50">Clear filters</button>}
        </div>
      </div>

      {isCounselor && !hideStatusAndSort && <div className="mb-5 rounded-xl border border-primary-100 bg-primary-50/60 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-bold uppercase tracking-wide text-primary-800">Quick views</span>
          {[
            ['all', 'All active cases', () => { onSearchChange(''); onStatusChange('all'); onCategoryChange('all'); onDueStatusChange('all'); onSeverityChange('all'); onClassificationChange('all'); onAssigneeChange('all') }],
            ['triage', 'New (not opened)', () => { onSearchChange(''); onStatusChange('pending'); onCategoryChange('all'); onDueStatusChange('all'); onSeverityChange('all') }],
            ['high', 'High-risk', () => { onSearchChange(''); onStatusChange('all'); onCategoryChange('all'); onSeverityChange('high_risk'); onDueStatusChange('all') }],
            ['unassessed', 'Unassessed', () => { onSearchChange(''); onStatusChange('all'); onCategoryChange('all'); onSeverityChange('unassessed'); onDueStatusChange('all') }],
            ['overdue', 'Overdue follow-ups', () => { onSearchChange(''); onStatusChange('all'); onCategoryChange('all'); onDueStatusChange('overdue') }],
          ].map(([key, label, action]) => <button key={key} type="button" onClick={action} className={`rounded-full border px-3 py-1.5 text-xs font-bold transition ${activeQuickView === key ? 'border-primary-700 bg-primary-700 text-white' : 'border-primary-200 bg-white text-primary-800 hover:bg-primary-100'}`}>{label}{key !== 'all' && <span className="ml-1 opacity-80">({quickViewCounts[key] || 0})</span>}</button>)}
        </div>
      </div>}

      {filterChips.length > 0 && <div className="mb-4 flex flex-wrap items-center gap-2" aria-label="Active filters">
        <span className="text-xs font-bold uppercase tracking-wide text-gray-500">Active filters</span>
        {filterChips.map(([label, value, clear]) => <button key={`${label}-${value}`} type="button" onClick={clear} className="rounded-full border border-primary-200 bg-primary-50 px-3 py-1 text-xs font-semibold text-primary-800 hover:bg-primary-100">{label}: {value} <span className="ml-1">x</span></button>)}
      </div>}

      <details className="mb-6 rounded-xl border border-gray-200 bg-gray-50/70" open={filtersOpen} onToggle={event => setFiltersOpen(event.currentTarget.open)}>
        <summary className="cursor-pointer list-none px-4 py-3 text-sm font-bold text-gray-800 marker:hidden">
          <span className="mr-2 inline-block text-primary-700">+</span> Advanced filters and sorting
          <span className="ml-2 text-xs font-medium text-gray-500">Use these for precise case lists.</span>
        </summary>
        <div className="border-t border-gray-200 p-4">
      <div className={`grid grid-cols-1 ${hideStatusAndSort ? 'md:grid-cols-1' : 'md:grid-cols-4'} gap-4`}>
        {!hideStatusAndSort && (
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Filter by Stage</label>
            <select
              value={statusFilter}
              onChange={(e) => onStatusChange(e.target.value)}
              className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500"
            >
              <option value="all">All stages</option>
              {Object.entries(STATUS_FILTER_LABELS).filter(([value]) => value !== 'archived').map(([value, text]) => <option key={value} value={value}>{text}</option>)}
              {includeArchived && <option value="archived">Records Archive</option>}
            </select>
          </div>
        )}

        <div>
          <label className="block text-sm font-semibold text-gray-700 mb-2">Filter by Category</label>
          <select
            value={categoryFilter}
            onChange={(e) => onCategoryChange(e.target.value)}
            className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500"
          >
            <option value="all">All Categories</option>
            {categories.map(category => (
              <option key={category.key} value={category.key}>{category.label}</option>
            ))}
          </select>
        </div>

        {!hideStatusAndSort && (
          <>
            <div>
              <label className="block text-sm font-semibold text-gray-700 mb-2">Sort concerns</label>
              <select
                value={`${sortBy}:${sortOrder}`}
                onChange={(e) => { const [nextSort, nextOrder] = e.target.value.split(':'); onSortByChange(nextSort); onSortOrderChange(nextOrder) }}
                className="w-full px-3 py-2 border border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500"
              >
                <option value="created_at:DESC">Newest first</option>
                <option value="created_at:ASC">Oldest first</option>
                <option value="updated_at:DESC">Recently updated</option>
                <option value="status:ASC">Status</option>
                <option value="category:ASC">Category</option>
              </select>
            </div>
          </>
        )}
      </div>

      {isCounselor && !hideStatusAndSort && (
        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-4">
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Severity</label>
            <select value={severityFilter} onChange={e => onSeverityChange(e.target.value)} className="w-full rounded-lg border border-gray-300 px-3 py-2">
              <option value="all">All severities</option>
              <option value="unassessed">Unassessed</option>
              <option value="general">General</option>
              <option value="moderate">Moderate</option>
              <option value="high_risk">High-Risk</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Classification</label>
            <select value={classificationFilter} onChange={e => onClassificationChange(e.target.value)} className="w-full rounded-lg border border-gray-300 px-3 py-2">
              <option value="all">All classifications</option>
              {classifications.map(item => <option key={item.key} value={item.key}>{item.label}</option>)}
            </select>
          </div>
          {assignees.length > 1 && <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Assignee</label>
            <select value={assigneeFilter} onChange={e => onAssigneeChange(e.target.value)} className="w-full rounded-lg border border-gray-300 px-3 py-2">
              <option value="all">All assignees</option>
              {assignees.map(item => <option key={item.id} value={item.id}>{item.firstName} {item.lastName}</option>)}
            </select>
          </div>}
          <div>
            <label className="block text-sm font-semibold text-gray-700 mb-2">Deadline</label>
            <select value={dueStatusFilter} onChange={e => onDueStatusChange(e.target.value)} className="w-full rounded-lg border border-gray-300 px-3 py-2">
              <option value="all">All deadlines</option>
              <option value="overdue">Overdue</option>
              <option value="due_soon">Due within 7 days</option>
              <option value="no_deadline">No deadline</option>
            </select>
          </div>
        </div>
      )}
        </div>
      </details>
    </>
  )
}

export default ConcernFilters
