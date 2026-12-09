import { useNavigate } from 'react-router-dom'
import Spinner from '../Spinner'

import { STAGE_COLORS, displayStage, stageLabel } from '../../utils/caseStages'

const SEVERITY_STYLES = {
  general: 'bg-green-100 text-green-800',
  moderate: 'bg-amber-100 text-amber-800',
  high_risk: 'bg-red-600 text-white',
}

const ConcernCard = ({ concern, isCounselor, onStatusUpdate, onDelete, onRestore, onViewReport, isUpdating, isDeleting, isRestoring }) => {
  const isDeleted = concern.recordState === 'archived' || concern.status === 'deleted'
  const canArchive = ['closed', 'withdrawn'].includes(concern.lifecycleStage) && !isDeleted
  const stage = displayStage(concern, { includeArchive: true })
  const navigate = useNavigate()

  const goToProfile = (e, studentId) => {
    e.stopPropagation()
    navigate(`/dashboard/student/${studentId}`)
  }

  return (
    <div
      className={`border rounded-xl p-4 hover:shadow-md transition cursor-pointer ${
        concern.immediateActionRequired && !concern.urgentAlert?.acknowledged
          ? 'border-red-400 bg-red-50/30'
          : 'border-gray-200'
      }`}
      onClick={() => onViewReport?.(concern)}
    >
      <div className="flex justify-between items-start gap-3 mb-2">
        <div className="min-w-0 flex-1">
          <h3 className="break-words text-lg font-bold text-gray-900 mb-1">{concern.title}</h3>
          {concern.unreadMessages > 0 && (
            <span className="mb-2 mr-2 inline-flex items-center gap-1 rounded-full bg-blue-600 px-2.5 py-1 text-xs font-bold text-white" aria-label={`${concern.unreadMessages} new message${concern.unreadMessages > 1 ? 's' : ''}`}>
              ✉ {concern.unreadMessages} new message{concern.unreadMessages > 1 ? 's' : ''}
            </span>
          )}
          {isCounselor && concern.immediateActionRequired && (
            <span className={`mb-2 inline-flex rounded-full px-2.5 py-1 text-xs font-bold ${
              concern.urgentAlert?.acknowledged
                ? 'bg-gray-100 text-gray-700'
                : 'bg-red-600 text-white'
            }`}>
              {concern.urgentAlert?.acknowledged ? 'Urgent alert acknowledged' : 'Urgent — awaiting acknowledgment'}
            </span>
          )}
          {isCounselor && (
            <div className="mb-2 flex flex-wrap gap-1.5">
              <span className={`rounded-full px-2.5 py-1 text-xs font-bold ${concern.assessment ? SEVERITY_STYLES[concern.assessment.severity] : 'bg-gray-100 text-gray-700'}`}>
                {concern.assessment ? concern.assessment.severity.replaceAll('_', ' ') : 'Unassessed'}
              </span>
              {(concern.classifications || []).map(item => <span key={item.key} className="rounded-full bg-purple-100 px-2.5 py-1 text-xs font-semibold text-purple-800">{item.label}</span>)}
            </div>
          )}
          {isCounselor && (
            <p className="text-sm text-gray-600 flex items-center gap-2 flex-wrap">
              <span>
                Submitted by:{' '}
                <button
                  onClick={(e) => goToProfile(e, concern.userId)}
                  className="text-primary-600 hover:underline font-medium"
                >
                  {concern.firstName} {concern.lastName}
                </button>
                {concern.studentId && ` (LRN: ${concern.studentId})`}
              </span>
              {concern.concernCount != null && concern.concernCount >= 2 && (
                <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-xs font-bold ${
                  concern.concernCount >= 4 ? 'bg-red-100 text-red-700' :
                  concern.concernCount >= 2 ? 'bg-amber-100 text-amber-700' :
                  'bg-gray-100 text-gray-600'
                }`}>
                  <svg className="w-3 h-3" fill="currentColor" viewBox="0 0 20 20"><path d="M3 6a3 3 0 013-3h10l-4 4 4 4H6a3 3 0 01-3-3V6z" /></svg>
                  {concern.concernCount} reports
                </span>
              )}
            </p>
          )}
          {isCounselor && concern.involvedStudents && concern.involvedStudents.length > 0 && (
            <div className="mt-1 flex items-center gap-1 flex-wrap text-xs">
              <span className="text-gray-500 font-medium">Involved:</span>
              {concern.involvedStudents.map(s => (
                <button
                  key={s.id}
                  onClick={(e) => goToProfile(e, s.id)}
                  className="px-2 py-0.5 bg-orange-50 text-orange-700 border border-orange-200 rounded-full hover:bg-orange-100 transition"
                >
                  {s.firstName} {s.lastName}{s.submittedRole ? ` — ${s.submittedRole.replaceAll('_', ' ')}` : ''}
                </button>
              ))}
            </div>
          )}
          {isCounselor && concern.activeAssignment && (
            <p className="mt-1 text-xs text-blue-800"><span className="font-semibold">Assigned to:</span> {concern.activeAssignment.assignedUserName}</p>
          )}
          {isCounselor && concern.assessment?.responseDueAt && (
            <p className={`mt-1 text-xs font-semibold ${new Date(concern.assessment.responseDueAt) < new Date() ? 'text-red-700' : 'text-gray-600'}`}>
              Response due: {new Date(concern.assessment.responseDueAt).toLocaleString()}
            </p>
          )}
          {isCounselor && concern.nextFollowUp && (
            <p className={`mt-1 text-xs font-semibold ${concern.nextFollowUp.dueState === 'overdue' ? 'text-red-700' : concern.nextFollowUp.legacyRequirement ? 'text-amber-700' : 'text-cyan-800'}`}>
              Follow-up: {concern.nextFollowUp.dueAt ? new Date(concern.nextFollowUp.dueAt).toLocaleString() : 'legacy requirement needs scheduling'} · {concern.nextFollowUp.dueState.replaceAll('_', ' ')}
            </p>
          )}
        </div>
        <span className={`shrink-0 px-3 py-1 rounded-full text-xs font-semibold ${STAGE_COLORS[stage] || STAGE_COLORS.submitted}`} data-testid="concern-stage">
          {stageLabel(stage)}
        </span>
      </div>

      {!isCounselor && ['closed', 'archived'].includes(stage) && (
        <p className="mb-2 text-xs font-semibold text-primary-700">Your case remains available for your records.</p>
      )}

      <p className="mb-3 line-clamp-2 text-sm leading-6 text-gray-600">{concern.description}</p>

      <div className="flex flex-col md:flex-row justify-between items-start md:items-center gap-3">
        <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500">
          <span>Category: <span className="font-semibold">{concern.categoryLabel || concern.category}</span></span>
          <span>Created: {new Date(concern.createdAt).toLocaleDateString()}</span>
        </div>

        {isCounselor && (
          <div className="flex flex-wrap gap-2" onClick={(e) => e.stopPropagation()}>
            {!isDeleted ? (
              <>
                <button
                  onClick={() => onViewReport?.(concern)}
                  className="px-3 py-1 text-xs bg-green-600 text-white rounded-lg hover:bg-green-700 transition font-semibold"
                >
                  View / Review
                </button>
                {canArchive && <button
                    onClick={() => onDelete?.(concern.id)}
                    disabled={isDeleting}
                    className="px-3 py-1 text-xs bg-gray-800 text-white rounded-lg hover:bg-gray-900 transition disabled:opacity-50 flex items-center gap-1"
                  >
                    {isDeleting && <Spinner className="h-3 w-3" />}
                    {isDeleting ? 'Archiving...' : 'Archive record'}
                  </button>}
              </>
            ) : (
              <>
                <span className="px-3 py-1 text-xs bg-red-100 text-red-700 rounded-full font-semibold">Archived</span>
                <button
                  onClick={() => onRestore?.(concern.id)}
                  disabled={isRestoring}
                  className="px-3 py-1 text-xs bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition disabled:opacity-50 flex items-center gap-1"
                >
                  {isRestoring && <Spinner className="h-3 w-3" />}
                  {isRestoring ? 'Restoring...' : 'Restore'}
                </button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  )
}

export default ConcernCard
