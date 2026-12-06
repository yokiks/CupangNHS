// One status for every screen: the case lifecycle stage.
// The older status column (pending / read / in_review / resolved) is still
// stored for history and notifications, but it is no longer shown as a
// separate status. The only thing it adds is whether the Guidance Office has
// opened the concern yet, which is folded into the "Submitted" stage below.

export const STAGE_ORDER = [
  'submitted', 'triage', 'assessed', 'active_intervention', 'referred', 'follow_up', 'closure_review', 'closed',
]

export const STAGE_LABELS = {
  submitted: 'Submitted',
  triage: 'Under review',
  assessed: 'Assessed',
  active_intervention: 'Support in progress',
  referred: 'Referred',
  follow_up: 'Follow-up',
  closure_review: 'Closure review',
  closed: 'Resolved',
  withdrawn: 'Withdrawn',
  archived: 'Archived',
}

export const STAGE_COLORS = {
  submitted: 'bg-gray-100 text-gray-800',
  triage: 'bg-blue-100 text-blue-800',
  assessed: 'bg-indigo-100 text-indigo-800',
  active_intervention: 'bg-yellow-100 text-yellow-800',
  referred: 'bg-orange-100 text-orange-800',
  follow_up: 'bg-cyan-100 text-cyan-800',
  closure_review: 'bg-purple-100 text-purple-800',
  closed: 'bg-green-100 text-green-800',
  withdrawn: 'bg-violet-100 text-violet-800',
  archived: 'bg-slate-200 text-slate-800',
}

const LEGACY_STATUS_STAGE = { pending: 'submitted', read: 'triage', in_review: 'triage', resolved: 'closed' }

/**
 * The stage to show for a concern. A concern the Guidance Office has not opened
 * yet stays "Submitted" even though it is auto-assigned to triage on arrival.
 * Pass { includeArchive: true } where archived records should say "Archived".
 */
export const displayStage = (concern, { includeArchive = false } = {}) => {
  if (!concern) return 'submitted'
  if (includeArchive && (concern.recordState === 'archived' || concern.status === 'deleted')) return 'archived'
  const stage = concern.lifecycleStage || LEGACY_STATUS_STAGE[concern.status] || 'submitted'
  if (concern.status === 'pending' && ['submitted', 'triage'].includes(stage)) return 'submitted'
  // Once the Guidance Office has opened it, a concern is under review even if
  // it was never auto-assigned (more than one counselor on record).
  if (stage === 'submitted') return 'triage'
  return stage
}

export const stageLabel = stage => STAGE_LABELS[stage] || String(stage || '').replaceAll('_', ' ')

// Labels for entries in the stored history of the older status column.
export const HISTORY_LABELS = {
  pending: 'Submitted',
  read: 'Opened by the Guidance Office',
  in_review: 'Being handled',
  resolved: 'Closed',
  deleted: 'Moved to records archive',
}

export const historyLabel = status => HISTORY_LABELS[status] || String(status || '').replaceAll('_', ' ')

export const isFinalStage = stage => ['closed', 'withdrawn'].includes(stage)
