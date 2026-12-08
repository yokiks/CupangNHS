import { useState, useEffect, useRef } from 'react'
import { useNavigate } from 'react-router-dom'
import { errorMessage } from '../../lib/supabase'
import { openConcernAttachment } from '../../lib/concerns'
import { acknowledgeUrgentAlert, getCaseReport, saveCaseReport } from '../../lib/caseWork'
import { useToast } from '../../context/ToastContext'
import Spinner from '../Spinner'
import AssessmentSection from './AssessmentSection'
import AssignmentSection from './AssignmentSection'
import SpecialClassificationSection from './SpecialClassificationSection'
import ApplicableProceduresSection from './ApplicableProceduresSection'
import CaseActionWorkspace from './CaseActionWorkspace'
import FollowUpSection from './FollowUpSection'
import MessageThread from './MessageThread'
import { displayStage, historyLabel, stageLabel } from '../../utils/caseStages'
import CaseDispositionSection from './CaseDispositionSection'
import CaseGovernanceSection from './CaseGovernanceSection'


const SAFETY_RESPONSE_LABELS = {
  yes: 'Yes',
  no: 'No',
  unsure: 'I am not sure',
  prefer_to_explain: 'Prefer to explain in the description',
}

const SAFETY_QUESTION_LABELS = {
  immediateDanger: 'Immediate danger',
  selfHarm: 'Self-harm or suicide risk',
  violenceThreat: 'Violence or serious threat',
  suspectedAbuse: 'Suspected abuse or serious harm',
  urgentHelp: 'Urgent help before the next school day',
  otherUrgentSafety: 'Other urgent safety issue',
}

const CounselorReviewPanel = ({ concernId, onClose, onPrint, onChanged, unreadMessages = 0 }) => {
  const navigate = useNavigate()
  const { showToast } = useToast()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [saving, setSaving] = useState(false)
  const [acknowledgingAlert, setAcknowledgingAlert] = useState(false)
  const [initialAction, setInitialAction] = useState('')
  const [workflowRefreshKey, setWorkflowRefreshKey] = useState(0)
  const [activeTab, setActiveTab] = useState('overview')
  const [messagesSeen, setMessagesSeen] = useState(false)
  useEffect(() => { if (activeTab === 'messages') setMessagesSeen(true) }, [activeTab])
  const unreadBadge = !messagesSeen && unreadMessages > 0 ? unreadMessages : 0
  const dialogRef = useRef(null)
  const closeButtonRef = useRef(null)
  const tabNavRef = useRef(null)

  // Keep the active workflow tab visible in the horizontally scrolling tab strip (phones).
  useEffect(() => {
    const nav = tabNavRef.current
    const tab = nav?.querySelector(`[data-tab="${activeTab}"]`)
    if (!nav || !tab) return
    const navBox = nav.getBoundingClientRect()
    const tabBox = tab.getBoundingClientRect()
    const left = nav.scrollLeft + (tabBox.left - navBox.left) - (navBox.width - tabBox.width) / 2
    nav.scrollTo({ left: Math.max(0, left), behavior: 'smooth' })
  }, [activeTab])

  useEffect(() => {
    if (!data || !dialogRef.current) return undefined

    closeButtonRef.current?.focus()
    const handleKeyDown = (event) => {
      if (event.key === 'Escape') {
        event.preventDefault()
        onClose?.()
        return
      }
      if (event.key !== 'Tab') return

      const focusable = Array.from(dialogRef.current.querySelectorAll(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
      ))
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }

    document.addEventListener('keydown', handleKeyDown)
    return () => document.removeEventListener('keydown', handleKeyDown)
  }, [data])

  const handleWorkflowChanged = () => {
    setWorkflowRefreshKey(key => key + 1)
    onChanged?.()
  }

  const [adminNotes, setAdminNotes] = useState('')
  const [findings, setFindings] = useState('')
  const [recommendations, setRecommendations] = useState('')
  const [closingRemarks, setClosingRemarks] = useState('')
  const [followUpRequired, setFollowUpRequired] = useState(false)

  useEffect(() => {
    if (!concernId) return
    setLoading(true)
    getCaseReport(concernId)
      .then((result) => {
        const res = { data: result }
        setData(res.data)
        if (res.data.report) {
          setAdminNotes(res.data.report.adminNotes || '')
          setFindings(res.data.report.findings || '')
          setRecommendations(res.data.report.recommendations || '')
          setClosingRemarks(res.data.report.closingRemarks || '')
          setFollowUpRequired(res.data.report.followUpRequired || false)
        }
        setInitialAction(res.data.urgentAlert?.initialAction || '')
      })
      .catch((err) => {
        console.error('Failed to load report data:', err)
        showToast('Failed to load concern details.', 'error')
        onClose?.()
      })
      .finally(() => setLoading(false))
  }, [concernId, onClose])

  const handleSave = async () => {
    setSaving(true)
    try {
      await saveCaseReport(concernId, {
        adminNotes,
        findings,
        recommendations,
        closingRemarks,
        followUpRequired,
      })
      onChanged?.()
      showToast('Report saved successfully!', 'success')
    } catch {
      showToast('Failed to save report. Please try again.', 'error')
    } finally {
      setSaving(false)
    }
  }

  const handlePrintReport = () => {
    onPrint?.({
      ...data,
      report: {
        adminNotes,
        findings,
        recommendations,
        closingRemarks,
        followUpRequired,
      },
    })
  }

  const handleAcknowledgeAlert = async () => {
    if (!data?.urgentAlert?.id || !initialAction.trim()) {
      showToast('Record the initial action taken before acknowledging the alert.', 'error')
      return
    }
    setAcknowledgingAlert(true)
    try {
      const res = { data: await acknowledgeUrgentAlert(data.urgentAlert.id, initialAction.trim()) }
      setData(current => ({
        ...current,
        urgentAlert: {
          ...current.urgentAlert,
          ...res.data,
          acknowledgedBy: { id: res.data.acknowledgedBy, name: 'Current guidance counselor' },
        },
      }))
      window.dispatchEvent(new CustomEvent('notifications:refresh'))
      showToast('Urgent alert acknowledged and initial action recorded.', 'success')
    } catch (error) {
      showToast(errorMessage(error, 'Unable to acknowledge urgent alert.'), 'error')
    } finally {
      setAcknowledgingAlert(false)
    }
  }

  if (loading) {
    return (
      <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center">
        <div className="bg-white rounded-xl p-8">
          <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600 mx-auto"></div>
          <p className="mt-4 text-gray-600">Loading concern details...</p>
        </div>
      </div>
    )
  }

  if (!data) return null

  const { concern, student, statusHistory, files, involvedStudents, urgentAlert } = data
  const intakeDetails = concern.intakeDetails
  const studentLanguage = /\b(ang|mga|ng|sa|para|hindi|may|ako|ikaw|kami|namin|niya|ito|iyon|dahil|pero|kung|kapag|gusto|kailangan|tulong|problema|paaralan|klase|aral)\b/i.test(`${concern.title || ''} ${concern.description || ''} ${intakeDetails?.additionalInformation || ''}`) ? 'Tagalog' : 'English'
  const assessment = data.assessment
  const hasStructuredAction = (data.interventions || []).length > 0 || (data.referrals || []).length > 0 || (data.coordination || []).length > 0
  const hasFollowUp = (data.followUps || []).length > 0
  const nextStep = urgentAlert && !urgentAlert.acknowledged
    ? { key: 'overview', title: 'Acknowledge the urgent alert', detail: 'Record the immediate action taken before continuing the case review.' }
    : !assessment
      ? { key: 'assessment', title: 'Complete the initial assessment', detail: 'Set severity, rationale, confidentiality, and response deadline.' }
      : assessment.severity === 'high_risk' && !hasStructuredAction
        ? { key: 'actions', title: 'Add an intervention or referral', detail: 'High-risk cases need a documented structured response.' }
        : data.report?.followUpRequired && !hasFollowUp
          ? { key: 'followup', title: 'Plan the next follow-up', detail: 'Schedule the next contact or record why follow-up is not required.' }
          : { key: 'closure', title: 'Review closure readiness', detail: 'Run the closure review when interventions, procedures, and follow-ups are complete.' }
  const workflowSteps = [
    ['overview', '1', 'Review intake'],
    ['assessment', '2', 'Assess and classify'],
    ['actions', '3', 'Plan response'],
    ['followup', '4', 'Follow up'],
    ['closure', '5', 'Close or reopen'],
    ['messages', '✉', 'Messages'],
  ]

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 z-50 flex items-center justify-center sm:p-4">
      <div ref={dialogRef} role="dialog" aria-modal="true" aria-labelledby="concern-review-title" className="bg-white shadow-2xl w-full max-w-4xl h-[100dvh] overflow-y-auto overscroll-contain sm:h-auto sm:max-h-[90vh] sm:rounded-xl">
        {/* Header */}
        <div className="sticky top-0 bg-white border-b border-gray-200 p-4 sm:p-6 flex flex-col gap-3 sm:flex-row sm:justify-between sm:items-center z-10">
          <div className="min-w-0">
            <h2 id="concern-review-title" className="text-lg sm:text-xl font-bold text-primary-600">Concern Review</h2>
            <p className="mt-1 max-w-xl truncate text-sm text-gray-600" title={concern.title}>{concern.title}</p>
          </div>
          <div className="grid grid-cols-3 gap-2 sm:flex sm:shrink-0">
            <button
              onClick={handleSave}
              disabled={saving}
              className="px-3 sm:px-4 py-2 bg-amber-500 text-white rounded-lg hover:bg-amber-600 transition font-semibold disabled:opacity-50 flex items-center justify-center gap-2"
            >
              {saving && <Spinner />}
              {saving ? 'Saving...' : 'Save'}
            </button>
            <button
              onClick={handlePrintReport}
              aria-label="Print Report"
              className="px-3 sm:px-4 py-2 bg-primary-600 text-white rounded-lg hover:bg-primary-700 transition font-semibold"
            >
              Print<span className="hidden sm:inline"> Report</span>
            </button>
            <button
              onClick={onClose}
              ref={closeButtonRef}
              className="btn-secondary px-3 sm:px-4"
            >
              Close
            </button>
          </div>
        </div>

        <div className="p-4 sm:p-6 space-y-5 sm:space-y-6">
          {urgentAlert && (
            <section className={`rounded-xl border-2 p-4 ${urgentAlert.acknowledged ? 'border-gray-300 bg-gray-50' : 'border-red-500 bg-red-50'}`}>
              <h3 className={`font-bold ${urgentAlert.acknowledged ? 'text-gray-900' : 'text-red-900'}`}>
                {urgentAlert.acknowledged ? 'Urgent alert acknowledged' : 'Urgent alert — immediate review required'}
              </h3>
              <p className="mt-1 text-sm text-gray-700">
                This alert was triggered by the student&apos;s intake answers. It does not determine severity, diagnosis, or a final professional classification.
              </p>
              {urgentAlert.acknowledged ? (
                <div className="mt-3 rounded-lg border border-gray-200 bg-white p-3 text-sm">
                  <p><span className="font-semibold">Initial action:</span> {urgentAlert.initialAction}</p>
                  <p className="mt-1 text-xs text-gray-600">
                    Acknowledged {urgentAlert.acknowledgedAt ? new Date(urgentAlert.acknowledgedAt).toLocaleString() : ''}
                    {urgentAlert.acknowledgedBy?.name ? ` by ${urgentAlert.acknowledgedBy.name}` : ''}
                  </p>
                </div>
              ) : (
                <div className="mt-3">
                  <label htmlFor="urgentInitialAction" className="block text-sm font-semibold text-red-900">Initial action taken *</label>
                  <textarea
                    id="urgentInitialAction"
                    value={initialAction}
                    onChange={(event) => setInitialAction(event.target.value)}
                    rows="3"
                    maxLength="5000"
                    placeholder="Record the immediate contact, safeguarding step, or referral action already taken."
                    className="mt-2 w-full rounded-lg border border-red-300 bg-white px-3 py-2 text-sm focus:ring-2 focus:ring-red-500"
                  />
                  <button
                    type="button"
                    onClick={handleAcknowledgeAlert}
                    disabled={acknowledgingAlert || !initialAction.trim()}
                    className="mt-2 inline-flex items-center gap-2 rounded-lg bg-red-600 px-4 py-2 text-sm font-bold text-white hover:bg-red-700 disabled:opacity-50"
                  >
                    {acknowledgingAlert && <Spinner />}
                    {acknowledgingAlert ? 'Acknowledging...' : 'Acknowledge urgent alert'}
                  </button>
                </div>
              )}
            </section>
          )}

          <section className="rounded-xl border border-primary-100 bg-primary-50/40 p-4">
            <div className="grid grid-cols-2 gap-3 text-sm md:grid-cols-6">
              <div><span className="block text-xs font-semibold uppercase text-gray-500">Student</span><span className="font-bold text-primary-900">{student.firstName} {student.lastName}</span></div>
              <div><span className="block text-xs font-semibold uppercase text-gray-500">Category</span><span className="font-semibold text-gray-800">{concern.categoryLabel || concern.category}</span></div>
              <div><span className="block text-xs font-semibold uppercase text-gray-500">Stage</span><span className="font-semibold text-gray-800">{stageLabel(displayStage(concern, { includeArchive: true }))}</span></div>
              <div><span className="block text-xs font-semibold uppercase text-gray-500">Severity</span><span className="font-semibold text-gray-800">{data.assessment?.severity ? data.assessment.severity.replaceAll('_', ' ') : 'Not assessed'}</span></div>
              <div><span className="block text-xs font-semibold uppercase text-gray-500">Submitted</span><span className="font-semibold text-gray-800">{new Date(concern.createdAt).toLocaleDateString()}</span></div>
              <div><span className="block text-xs font-semibold uppercase text-gray-500">Case ID</span><span className="font-semibold text-gray-800">#{concern.id}</span></div>
            </div>
          </section>

          <section className="rounded-xl border border-slate-200 bg-slate-50 p-4" aria-label="Recommended next step">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Recommended next step</p>
                <h3 className="mt-1 text-base font-bold text-slate-900">{nextStep.title}</h3>
                <p className="mt-1 text-sm text-slate-600">{nextStep.detail}</p>
              </div>
              <button type="button" onClick={() => setActiveTab(nextStep.key)} className="shrink-0 rounded-lg bg-primary-700 px-4 py-2 text-sm font-bold text-white transition hover:bg-primary-800">Open {nextStep.key === 'overview' ? 'overview' : nextStep.key}</button>
            </div>
          </section>

          <details className="rounded-xl border border-gray-200 bg-white px-4 py-3 text-sm">
            <summary className="cursor-pointer font-bold text-gray-800">Quick guide for counselors</summary>
            <div className="mt-3 grid gap-3 text-gray-600 md:grid-cols-2">
              <p><strong className="text-gray-900">1. Review intake:</strong> Check the student narrative, involved students, attachments, and safety answers.</p>
              <p><strong className="text-gray-900">2. Assess:</strong> Confirm severity, confidentiality, assignment, and any special procedure.</p>
              <p><strong className="text-gray-900">3. Plan response:</strong> Record the intervention, referral, or coordination that will happen.</p>
              <p><strong className="text-gray-900">4. Follow up:</strong> Schedule the next contact and record progress or remaining risk.</p>
              <p className="md:col-span-2"><strong className="text-gray-900">5. Close:</strong> Run the closure review only after required procedures, actions, and follow-ups are complete.</p>
            </div>
          </details>

          <nav ref={tabNavRef} className="z-10 -mx-2 flex sm:sticky sm:top-[76px] gap-1 overflow-x-auto rounded-xl border border-gray-200 bg-white p-1 shadow-sm" aria-label="Concern review sections">
            {workflowSteps.map(([key, number, label]) => (
              <button key={key} type="button" data-tab={key} aria-current={activeTab === key ? 'step' : undefined} onClick={() => setActiveTab(key)} className={`flex min-w-max items-center gap-2 whitespace-nowrap rounded-lg px-3 py-2 text-sm font-bold transition ${activeTab === key ? 'bg-primary-600 text-white shadow' : nextStep.key === key ? 'bg-primary-50 text-primary-800 ring-1 ring-primary-200' : 'text-gray-600 hover:bg-gray-100'}`}>
                <span className={`flex h-5 w-5 items-center justify-center rounded-full text-xs ${activeTab === key ? 'bg-white/20' : 'bg-gray-100'}`}>{number}</span>
                {label}
                {key === 'messages' && unreadBadge > 0 && <span className="rounded-full bg-blue-600 px-1.5 text-xs text-white" aria-label={`${unreadBadge} new`}>{unreadBadge}</span>}
              </button>
            ))}
          </nav>

          {activeTab === 'overview' && <>
          {/* Section I: Student Information */}
          <section>
            <h3 className="text-sm font-bold text-white bg-primary-600 px-3 py-2 mb-3">Student information</h3>
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-sm">
              <div className="flex gap-2 border-b border-gray-100 pb-2">
                <span className="font-semibold text-primary-700 min-w-[140px]">Student Name:</span>
                <button
                  onClick={() => { onClose?.(); navigate(`/dashboard/student/${student.id}`) }}
                  className="text-primary-600 hover:underline font-medium"
                >
                  {student.firstName} {student.lastName}
                </button>
              </div>
              <div className="flex gap-2 border-b border-gray-100 pb-2">
                <span className="font-semibold text-primary-700 min-w-[140px]">Student ID/LRN:</span>
                <span>{student.lrn || 'N/A'}</span>
              </div>
              <div className="flex gap-2 border-b border-gray-100 pb-2">
                <span className="font-semibold text-primary-700 min-w-[140px]">Grade/Section:</span>
                <span>{student.gradeLevel && student.section ? `${student.gradeLevel} - ${student.section}` : 'N/A'}</span>
              </div>
              <div className="flex gap-2 border-b border-gray-100 pb-2">
                <span className="font-semibold text-primary-700 min-w-[140px]">Date Submitted:</span>
                <span>{new Date(concern.createdAt).toLocaleDateString()}</span>
              </div>
            </div>
          </section>

          {/* Section: Involved Students */}
          {involvedStudents && involvedStudents.length > 0 && (
            <section>
              <h3 className="text-sm font-bold text-white bg-orange-600 px-3 py-2 mb-3">INVOLVED STUDENTS</h3>
              <div className="flex flex-wrap gap-2">
                {involvedStudents.map((s) => (
                  <button
                    key={s.id}
                    onClick={() => { onClose?.(); navigate(`/dashboard/student/${s.id}`) }}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-orange-50 text-orange-800 border border-orange-200 rounded-full text-sm font-medium hover:bg-orange-100 transition"
                  >
                    <svg className="w-3.5 h-3.5" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M16 7a4 4 0 11-8 0 4 4 0 018 0zM12 14a7 7 0 00-7 7h14a7 7 0 00-7-7z" /></svg>
                    {s.firstName} {s.lastName}
                    {s.lrn && <span className="text-orange-500 text-xs">({s.lrn})</span>}
                    {s.submittedRole && <span className="text-xs capitalize">— {s.submittedRole.replaceAll('_', ' ')}</span>}
                  </button>
                ))}
              </div>
            </section>
          )}

          {/* Section II: Concern Details */}
          <section>
            <h3 className="text-sm font-bold text-white bg-primary-600 px-3 py-2 mb-3">Concern details</h3>
            <div className="space-y-2 text-sm">
              <div className="flex gap-2 border-b border-gray-100 pb-2">
                <span className="font-semibold text-primary-700 min-w-[140px]">Title:</span>
                <span className="font-bold">{concern.title}</span>
              </div>
              {concern.otherCategoryDetail && (
                <div className="flex gap-2 border-b border-gray-100 pb-2">
                  <span className="font-semibold text-primary-700 min-w-[140px]">Specified as:</span>
                  <span>{concern.otherCategoryDetail}</span>
                </div>
              )}
              <div>
                <span className="font-semibold text-primary-700 block mb-1">Description:</span>
                <div className="bg-gray-50 border border-gray-200 rounded p-3 whitespace-pre-wrap">
                  {concern.description}
                </div>
              </div>
            </div>

            {files && files.length > 0 && (
              <div className="mt-3">
                <span className="font-semibold text-sm text-primary-700">Attached Files ({files.length}):</span>
                <div className="mt-1 space-y-1">
                  {files.map((f) => (
                    <button
                      type="button"
                      key={f.id}
                      onClick={() => openConcernAttachment(f.id).catch(error => showToast(errorMessage(error, 'Unable to open the file.'), 'error'))}
                      className="block w-full text-left text-sm text-blue-600 hover:underline bg-gray-50 px-3 py-1 rounded"
                    >
                      {f.name} ({(f.size / 1024).toFixed(1)} KB)
                    </button>
                  ))}
                </div>
              </div>
            )}
          </section>

          {intakeDetails && (
            <section>
            <h3 className="text-sm font-bold text-white bg-amber-600 px-3 py-2 mb-3">Intake and safety review</h3>
              <div className="grid grid-cols-1 gap-3 text-sm md:grid-cols-2">
                <div><span className="font-semibold text-amber-800">Incident date/time:</span> {intakeDetails.incidentOccurredAt ? new Date(intakeDetails.incidentOccurredAt).toLocaleString() : 'Not provided'}</div>
                <div><span className="font-semibold text-amber-800">Location:</span> {intakeDetails.incidentLocation || 'Not provided'}</div>
              </div>
              {intakeDetails.additionalInformation && (
                <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm whitespace-pre-wrap">
                  <span className="font-semibold text-amber-900">Additional information:</span><br />
                  {intakeDetails.additionalInformation}
                </div>
              )}
              <dl className="mt-3 space-y-2">
                {Object.entries(intakeDetails.safetyResponses || {}).map(([key, value]) => (
                  <div key={key} className="flex flex-col justify-between gap-1 rounded-lg border border-gray-200 px-3 py-2 text-sm sm:flex-row">
                    <dt className="font-medium text-gray-700">{SAFETY_QUESTION_LABELS[key] || key}</dt>
                    <dd className={`font-bold ${value === 'yes' ? 'text-red-700' : value === 'unsure' ? 'text-amber-700' : 'text-gray-700'}`}>
                      {SAFETY_RESPONSE_LABELS[value] || value}
                    </dd>
                  </div>
                ))}
              </dl>
            </section>
          )}
          </>}

          {activeTab === 'assessment' && <>
          <AssignmentSection
            concernId={concernId}
            onChanged={handleWorkflowChanged}
          />

          <AssessmentSection
            concernId={concernId}
            onChanged={handleWorkflowChanged}
          />

          <SpecialClassificationSection
            concernId={concernId}
            onChanged={handleWorkflowChanged}
          />

          <ApplicableProceduresSection
            concernId={concernId}
            refreshKey={workflowRefreshKey}
            onChanged={handleWorkflowChanged}
          />

          <CaseGovernanceSection
            concernId={concernId}
            onChanged={handleWorkflowChanged}
          />
          </>}

          {activeTab === 'actions' && <>
          <CaseActionWorkspace
            concernId={concernId}
            onChanged={handleWorkflowChanged}
          />
          </>}

          {activeTab === 'messages' && <MessageThread concernId={concernId} isCounselor />}

          {activeTab === 'followup' && <>
          <FollowUpSection
            concernId={concernId}
            onChanged={handleWorkflowChanged}
          />
          </>}

          {activeTab === 'closure' && <>
          <CaseDispositionSection
            concernId={concernId}
            refreshKey={workflowRefreshKey}
            onChanged={handleWorkflowChanged}
            onNavigate={setActiveTab}
            studentLanguage={studentLanguage}
          />

          {/* Section III: Status Timeline */}
          <section>
            <h3 className="text-sm font-bold text-white bg-primary-600 px-3 py-2 mb-3">Case history</h3>
            {statusHistory.length > 0 ? (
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
          </>}

          {activeTab === 'actions' && <>
          {/* Section IV: Counselor Notes */}
          <section>
            <h3 className="text-sm font-bold text-white bg-primary-600 px-3 py-2 mb-3">Counselor notes</h3>
            <textarea
              value={adminNotes}
              onChange={(e) => setAdminNotes(e.target.value)}
              placeholder="Add your notes and remarks here..."
              className="w-full px-4 py-3 border-2 border-dashed border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 min-h-[80px] text-sm"
              rows="3"
            />
          </section>

          {/* Section V: Summary of Findings */}
          <section>
            <h3 className="text-sm font-bold text-white bg-primary-600 px-3 py-2 mb-3">Summary of findings</h3>
            <textarea
              value={findings}
              onChange={(e) => setFindings(e.target.value)}
              placeholder="Document your findings and observations..."
              className="w-full px-4 py-3 border-2 border-dashed border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 min-h-[80px] text-sm"
              rows="3"
            />
          </section>

          {/* Section VI: Recommendations */}
          <section>
            <h3 className="text-sm font-bold text-white bg-primary-600 px-3 py-2 mb-3">Additional narrative context</h3>
            <textarea
              value={recommendations}
              onChange={(e) => setRecommendations(e.target.value)}
              placeholder="Add context that is not already captured in the structured Actions tab..."
              className="w-full px-4 py-3 border-2 border-dashed border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 min-h-[80px] text-sm"
              rows="3"
            />
          </section>
          </>}

          {activeTab === 'closure' && <>

          {/* Closing note */}
          <section>
            <h3 className="text-sm font-bold text-white bg-primary-600 px-3 py-2 mb-3">Closing note</h3>
            <textarea
              value={closingRemarks}
              onChange={(e) => setClosingRemarks(e.target.value)}
              placeholder="Add final summary and closing remarks..."
              className="w-full px-4 py-3 border-2 border-dashed border-gray-300 rounded-lg focus:ring-2 focus:ring-primary-500 focus:border-primary-500 min-h-[80px] text-sm"
              rows="3"
            />
          </section>

          </>}
        </div>
      </div>
    </div>
  )
}

export default CounselorReviewPanel
