import { useState, useEffect } from 'react'
import { errorMessage } from '../../lib/supabase'
import { getMyConcernDetail, openConcernAttachment, requestConcernWithdrawal, respondToFollowUp as sendFollowUpResponse } from '../../lib/concerns'
import MessageThread from './MessageThread'
import { STAGE_ORDER, STAGE_LABELS, STAGE_COLORS, displayStage, historyLabel, stageLabel } from '../../utils/caseStages'
import { useToast } from '../../context/ToastContext'
import { useFormDialog } from '../FormDialog'

const LIFECYCLE_STAGES = STAGE_ORDER.map(key => [key, STAGE_LABELS[key]])

const NEXT_STEPS = {
  submitted: 'The Guidance Office will review your concern.',
  triage: 'The Guidance Office is checking the concern and deciding the next support step.',
  assessed: 'The Guidance Office will arrange or record the appropriate support.',
  active_intervention: 'Support actions are in progress. Check this concern for follow-up updates.',
  referred: 'A referral or support handoff is being monitored by the Guidance Office.',
  follow_up: 'A follow-up contact or appointment is scheduled or being arranged.',
  closure_review: 'The Guidance Office is completing the final case review.',
  closed: 'This concern has been resolved. You may contact the Guidance Office again if you need support.',
  withdrawn: 'This concern was withdrawn after an authorized review. The school record remains preserved.',
}

const formatLabel = value => String(value || '').replaceAll('_', ' ').replace(/\b\w/g, letter => letter.toUpperCase())

const StudentConcernDetail = ({ concernId, onClose }) => {
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [followUps, setFollowUps] = useState([])
  const [disposition, setDisposition] = useState(null)
  const { showToast } = useToast()
  const openDialog = useFormDialog()

  useEffect(() => {
    if (!concernId) return
    setLoading(true)
    getMyConcernDetail(concernId)
      .then((detail) => { setData(detail); setFollowUps(detail.followUps || []); setDisposition(detail.disposition) })
      .catch((err) => {
        console.error('Failed to load concern details:', err)
        showToast(errorMessage(err, 'Unable to load concern details.'), 'error')
        onClose?.()
      })
      .finally(() => setLoading(false))
  }, [concernId, onClose, showToast])

  if (loading) {
    return (
      <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center">
        <div className="bg-white rounded-xl p-8 text-center">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading concern details...</p>
        </div>
      </div>
    )
  }

  if (!data) return null

  const { concern, student, statusHistory, files } = data
  const currentStage = displayStage({ ...concern, lifecycleStage: disposition?.lifecycleStage || concern.lifecycleStage })
  const currentStageIndex = LIFECYCLE_STAGES.findIndex(([key]) => key === currentStage)

  const requestWithdrawal = async () => {
    const done = await openDialog({
      title: 'Request withdrawal',
      description: 'Tell the Guidance Office why you want to withdraw this concern. Your request will be reviewed, and the school record is kept.',
      submitLabel: 'Submit request',
      fields: [{ name: 'reason', label: 'Reason', type: 'textarea', required: true }],
      onSubmit: values => requestConcernWithdrawal(concernId, values.reason),
    })
    if (!done) return
    try {
      const detail = await getMyConcernDetail(concernId)
      setDisposition(detail.disposition)
    } catch { /* the request was saved; the history refreshes next time */ }
    showToast('Withdrawal request sent.', 'success')
  }

  const respondToFollowUp = async (item, response) => {
    const send = async note => {
      const result = await sendFollowUpResponse(concernId, item.id, response, note)
      setFollowUps(current => current.map(entry => entry.id === item.id ? result.followUp : entry))
    }
    if (response === 'confirmed') {
      try { await send(''); showToast('Thank you. The Guidance Office will expect you.', 'success') }
      catch (error) { showToast(errorMessage(error, 'Unable to send your response.'), 'error') }
      return
    }
    const done = await openDialog({
      title: 'Request another schedule',
      description: `Current schedule: ${item.dueAt ? new Date(item.dueAt).toLocaleString() : 'not set'}`,
      submitLabel: 'Send request',
      fields: [{ name: 'note', label: 'When are you available?', type: 'textarea', required: true, placeholder: 'Example: Tuesday or Wednesday afternoon, after 3:00 PM' }],
      onSubmit: values => send(values.note),
    })
    if (done) showToast('Your request was sent to the Guidance Office.', 'success')
  }

  return (
    <div className="fixed inset-0 bg-black/50 z-50 flex items-center justify-center pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:p-4">
      <div role="dialog" aria-modal="true" aria-label="Concern details" className="bg-white shadow-2xl w-full max-w-3xl h-full overflow-y-auto overscroll-contain sm:h-auto sm:max-h-[90vh] sm:rounded-2xl">
        <div className="sticky top-0 bg-white border-b border-gray-200 px-4 py-3 sm:p-6 flex justify-between items-center gap-3 z-10">
          <h2 className="text-lg sm:text-xl font-bold text-primary-600">Concern Details</h2>
          <button
            onClick={onClose}
            className="btn-secondary"
          >
            Close
          </button>
        </div>

        <div className="p-4 sm:p-6 space-y-5 sm:space-y-6">
          {/* Title & Status */}
          <div className="flex justify-between items-start gap-3">
            <h3 className="min-w-0 break-words text-xl sm:text-2xl font-bold text-gray-800">{concern.title}</h3>
            <span className={`px-3 py-1 rounded-full text-xs font-semibold shrink-0 ${STAGE_COLORS[currentStage] || STAGE_COLORS.submitted}`}>
              {stageLabel(currentStage)}
            </span>
          </div>

          <section className="rounded-xl border border-primary-100 bg-primary-50/50 p-4" aria-label="Concern progress">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <div><h4 className="font-bold text-primary-900">Your concern progress</h4><p className="mt-1 text-sm text-gray-700">{NEXT_STEPS[currentStage] || 'The Guidance Office is reviewing your concern.'}</p></div>
              <span className="rounded-full bg-white px-3 py-1 text-xs font-bold text-primary-800">{stageLabel(currentStage)}</span>
            </div>
            <div className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
              {LIFECYCLE_STAGES.map(([key, label], index) => {
                const reached = currentStage === 'withdrawn' ? false : currentStageIndex >= index
                const current = key === currentStage
                return <div key={key} className={`rounded-lg border px-2 py-2 text-center text-xs ${current ? 'border-primary-500 bg-primary-600 font-bold text-white' : reached ? 'border-green-200 bg-green-50 font-semibold text-green-800' : 'border-gray-200 bg-white text-gray-500'}`}><span className="block text-[10px] font-bold">{index + 1}</span>{label}</div>
              })}
            </div>
          </section>

          {/* Info Grid */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-sm">
            <div className="flex flex-col gap-0.5 border-b border-gray-100 pb-2 sm:flex-row sm:gap-2">
              <span className="font-semibold text-primary-700 sm:min-w-[120px] sm:shrink-0">Category:</span>
              <span>{concern.categoryLabel || concern.category}</span>
            </div>
            {concern.otherCategoryDetail && (
              <div className="flex flex-col gap-0.5 border-b border-gray-100 pb-2 sm:flex-row sm:gap-2">
                <span className="font-semibold text-primary-700 sm:min-w-[120px] sm:shrink-0">Specified as:</span>
                <span>{concern.otherCategoryDetail}</span>
              </div>
            )}
            <div className="flex flex-col gap-0.5 border-b border-gray-100 pb-2 sm:flex-row sm:gap-2">
              <span className="font-semibold text-primary-700 sm:min-w-[120px] sm:shrink-0">Date Submitted:</span>
              <span>{new Date(concern.createdAt).toLocaleDateString()}</span>
            </div>
            {concern.updatedAt && (
              <div className="flex flex-col gap-0.5 border-b border-gray-100 pb-2 sm:flex-row sm:gap-2">
                <span className="font-semibold text-primary-700 sm:min-w-[120px] sm:shrink-0">Last Updated:</span>
                <span>{new Date(concern.updatedAt).toLocaleDateString()}</span>
              </div>
            )}
          </div>

          {/* Description */}
          <section>
            <h4 className="text-sm font-bold text-white bg-primary-600 px-3 py-2 mb-3">DESCRIPTION</h4>
            <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 whitespace-pre-wrap text-sm">
              {concern.description}
            </div>
          </section>

          {disposition?.closure && <section className="rounded-xl border border-green-200 bg-green-50 p-4 text-sm"><h4 className="font-bold text-green-900">Case closing summary</h4><p className="mt-2 whitespace-pre-wrap">{disposition.closure.studentSafeSummary}</p><p className="mt-1 text-xs text-gray-600">Closed {new Date(disposition.closure.closedAt).toLocaleString()}</p></section>}

          {disposition && !['closed', 'withdrawn'].includes(disposition.lifecycleStage) && !disposition.withdrawalRequests?.some(item => item.decision === 'pending') && <section className="rounded-lg border border-violet-200 bg-violet-50 p-4 text-sm"><h4 className="font-bold text-violet-900">Request withdrawal</h4><p className="mt-1 text-gray-700">A request does not delete the school case history. Authorized Guidance Office personnel will review it.</p><button onClick={requestWithdrawal} className="mt-2 rounded-lg bg-violet-700 px-3 py-2 text-xs font-bold text-white">Submit withdrawal request</button></section>}

          {disposition?.withdrawalRequests?.length > 0 && <section className="rounded-xl border border-violet-200 bg-white p-4 text-sm"><h4 className="font-bold text-violet-900">Withdrawal request history</h4>{disposition.withdrawalRequests.map(item => <div key={item.id} className="mt-2 border-t pt-2"><p>{item.reason}</p><p className="text-xs font-bold">Decision: {formatLabel(item.decision)}</p>{item.studentDecisionNote && <p className="text-xs text-gray-600">{item.studentDecisionNote}</p>}</div>)}</section>}

          {/* Attachments */}
          {files && files.length > 0 && (
            <section>
              <h4 className="text-sm font-bold text-white bg-primary-600 px-3 py-2 mb-3">ATTACHMENTS ({files.length})</h4>
              <div className="space-y-1">
                {files.map((f) => (
                  <button
                    type="button"
                    key={f.id}
                    onClick={() => openConcernAttachment(f.id).catch(error => showToast(errorMessage(error, 'Unable to download attachment.'), 'error'))}
                    className="block w-full text-left text-sm text-blue-600 hover:underline bg-gray-50 px-3 py-2 rounded-lg"
                  >
                    {f.name} ({(f.size / 1024).toFixed(1)} KB)
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Status Timeline */}
          {followUps.length > 0 && <section>
            <h4 className="text-sm font-bold text-white bg-cyan-700 px-3 py-2 mb-3">GUIDANCE FOLLOW-UP APPOINTMENTS</h4>
            <div className="space-y-2">{followUps.map(item => {
              const active = ['scheduled', 'due'].includes(item.status)
              return <div key={item.id} className="rounded-xl border border-cyan-200 bg-cyan-50 p-3 text-sm">
                <p className="font-bold">{item.contactType}</p>
                <p>{item.studentNote}</p>
                <p className="mt-1 text-xs text-gray-600">{item.dueAt ? new Date(item.dueAt).toLocaleString() : 'Schedule pending'} · {formatLabel(item.status)}</p>
                {item.studentResponse === 'confirmed' && <p className="mt-2 text-xs font-bold text-green-700">✓ You confirmed this appointment.</p>}
                {item.studentResponse === 'reschedule_requested' && <p className="mt-2 text-xs font-bold text-amber-700">You asked for a new schedule: “{item.studentResponseNote}”. The Guidance Office will update the appointment.</p>}
                {active && item.dueAt && <div className="mt-2 flex flex-wrap gap-2">
                  {item.studentResponse !== 'confirmed' && <button type="button" onClick={() => respondToFollowUp(item, 'confirmed')} className="rounded-lg bg-green-600 px-3 py-1 text-xs font-bold text-white">I will attend</button>}
                  <button type="button" onClick={() => respondToFollowUp(item, 'reschedule_requested')} className="rounded-lg border border-amber-500 bg-white px-3 py-1 text-xs font-bold text-amber-800">Request another schedule</button>
                </div>}
              </div>
            })}</div>
          </section>}

          <MessageThread concernId={concernId} />

          {/* Status Timeline */}
          <section>
            <h4 className="text-sm font-bold text-white bg-primary-600 px-3 py-2 mb-3">CASE HISTORY</h4>
            {statusHistory && statusHistory.length > 0 ? (
              <div className="space-y-2">
                {statusHistory.map((h) => (
                  <div key={h.id} className="border-l-4 border-primary-500 pl-3 py-1 text-sm">
                    <span className="font-semibold">{historyLabel(h.newStatus)}</span>
                    <br />
                    <span className="text-gray-500">
                      {new Date(h.timestamp).toLocaleString()}{h.changedBy ? <> &mdash; by {h.changedBy}</> : null}
                    </span>
                  </div>
                ))}
              </div>
            ) : (
              <div className="border-l-4 border-primary-500 pl-3 py-1 text-sm">
                <span className="font-semibold">Submitted</span><br />
                <span className="text-gray-500">{new Date(concern.createdAt).toLocaleString()}</span>
              </div>
            )}
          </section>

          {/* Counselor Notes (read-only, only if they exist) */}
          {data.report && (
            <section>
              <h4 className="text-sm font-bold text-white bg-primary-600 px-3 py-2 mb-3">COUNSELOR FEEDBACK</h4>
              <div className="space-y-3 text-sm">
                {data.report.adminNotes && (
                  <div>
                    <span className="font-semibold text-primary-700 block mb-1">Notes:</span>
                    <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 whitespace-pre-wrap">{data.report.adminNotes}</div>
                  </div>
                )}
                {data.report.recommendations && (
                  <div>
                    <span className="font-semibold text-primary-700 block mb-1">Recommendations:</span>
                    <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 whitespace-pre-wrap">{data.report.recommendations}</div>
                  </div>
                )}
                {data.report.closingRemarks && (
                  <div>
                    <span className="font-semibold text-primary-700 block mb-1">Closing Remarks:</span>
                    <div className="bg-gray-50 border border-gray-200 rounded-xl p-3 whitespace-pre-wrap">{data.report.closingRemarks}</div>
                  </div>
                )}
                <div className="flex flex-col gap-0.5 border-b border-gray-100 pb-2 sm:flex-row sm:gap-2">
                  <span className="font-semibold text-primary-700 sm:min-w-[140px] sm:shrink-0">Follow-up Required:</span>
                  <span>{data.report.followUpRequired ? 'Yes' : 'No'}</span>
                </div>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

export default StudentConcernDetail
