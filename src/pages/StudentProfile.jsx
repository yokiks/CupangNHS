import { useState, useEffect, useRef } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { accounts, accountStatusLabel, gradeNumber } from '../lib/accounts'
import CounselorReviewPanel from '../components/concerns/CounselorReviewPanel'
import EnrollmentValidationHistory from '../components/registrations/EnrollmentValidationHistory'
import { useToast } from '../context/ToastContext'
import { useFormDialog } from '../components/FormDialog'
import PageBackground from '../components/PageBackground'
import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import { STAGE_COLORS, STAGE_LABELS, displayStage, stageLabel } from '../utils/concernVocabulary'

// Badge colours for profiles.account_status; the labels come from lib/accounts.
const ACCOUNT_STATUS_COLORS = {
  active: 'bg-green-100 text-green-800',
  pending_approval: 'bg-gray-100 text-gray-800',
  pending_revalidation: 'bg-yellow-100 text-yellow-800',
  inactive: 'bg-gray-200 text-gray-700',
  graduated: 'bg-blue-100 text-blue-800',
  transferred: 'bg-purple-100 text-purple-800',
  rejected: 'bg-red-100 text-red-800',
  deleted: 'bg-red-100 text-red-800',
}

const StudentProfile = () => {
  const { id } = useParams()
  const navigate = useNavigate()
  const { showToast } = useToast()
  const openDialog = useFormDialog()
  const [data, setData] = useState(null)
  const [loading, setLoading] = useState(true)
  const [actionLoading, setActionLoading] = useState(null)
  const [tab, setTab] = useState('reported')
  const [statusFilter, setStatusFilter] = useState('all')
  const [categoryFilter, setCategoryFilter] = useState('all')
  const [selectedConcernId, setSelectedConcernId] = useState(null)
  const [showPhotoModal, setShowPhotoModal] = useState(false)

  const fetchProfile = () => {
    setLoading(true)
    return accounts.getStudentProfile(id)
      .then(setData)
      .catch(err => {
        console.error('Failed to load student profile:', err)
        alert('Failed to load student profile.')
        navigate('/dashboard')
      })
      .finally(() => setLoading(false))
  }

  useEffect(() => {
    fetchProfile()
  }, [id, navigate])

  // Closing the case panel reloads the list quietly, so a stage changed in
  // the panel shows here without the full-page spinner. The panel's student
  // links close it and then navigate, so drop a reload for a profile we left.
  const currentId = useRef(id)
  useEffect(() => { currentId.current = id }, [id])
  const handleCloseConcern = () => {
    setSelectedConcernId(null)
    const closedOn = id
    accounts.getStudentProfile(closedOn)
      .then(profile => { if (currentId.current === closedOn) setData(profile) })
      .catch(() => {})
  }

  const handleAllowRevalidationSubmission = async () => {
    const confirmed = await openDialog({ title: 'Allow revalidation submission?', description: 'The student will be able to submit their enrollment revalidation.', submitLabel: 'Allow' })
    if (!confirmed) return

    setActionLoading('allow-revalidation')
    try {
      await accounts.allowRevalidation(id)
      showToast('Student can now proceed with enrollment revalidation.', 'success')
      fetchProfile()
    } catch (error) {
      showToast(error.message, 'error')
    } finally {
      setActionLoading(null)
    }
  }

  const handleMarkAsGraduated = async () => {
    const confirmed = await openDialog({ title: 'Mark student as graduated?', description: 'Graduated accounts can no longer log in or submit new concerns. Records are preserved.', submitLabel: 'Mark graduated', tone: 'danger' })
    if (!confirmed) return

    setActionLoading('mark-graduated')
    try {
      await accounts.markGraduated(id)
      showToast('Student account marked as graduated.', 'success')
      fetchProfile()
    } catch (error) {
      showToast(error.message, 'error')
    } finally {
      setActionLoading(null)
    }
  }

  if (loading) {
    return (
      <PageBackground>
        <Navbar />
        <main className="page-main-centered">
          <div className="rounded-2xl bg-white p-8 text-center shadow-lg">
            <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-primary-600 mx-auto"></div>
            <p className="mt-4 text-gray-600">Loading student profile...</p>
          </div>
        </main>
        <Footer />
      </PageBackground>
    )
  }

  if (!data) return null

  const { student, stats, reportedConcerns, involvedConcerns } = data
  const isGrade10PendingRevalidation = student.accountStatus === 'pending_revalidation' && (gradeNumber(student.gradeLevel) || 0) >= 10

  const activeConcerns = tab === 'reported' ? reportedConcerns : involvedConcerns
  const filtered = activeConcerns.filter(c => {
    if (statusFilter !== 'all' && displayStage(c, { includeArchive: true }) !== statusFilter) return false
    if (categoryFilter !== 'all' && c.category !== categoryFilter) return false
    return true
  })

  return (
    <PageBackground>
      <Navbar />
      <main className="page-main">
      <div className="max-w-5xl mx-auto">
        {/* Back Button */}
        <button
          onClick={() => navigate('/dashboard')}
          className="mb-4 inline-flex min-h-[40px] items-center gap-1 px-3 py-2 text-sm font-medium text-gray-600 bg-white rounded-lg shadow hover:bg-gray-50 transition"
        >
          <svg className="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M15 19l-7-7 7-7" /></svg>
          Back to Dashboard
        </button>

        {/* Student Info Header */}
        <div className="rounded-2xl bg-white shadow-lg p-4 sm:p-6 mb-6">
          <div className="flex flex-col md:flex-row md:items-center gap-4">
            <button
              type="button"
              onClick={() => setShowPhotoModal(true)}
              className="w-20 h-20 overflow-hidden rounded-full bg-primary-100 flex items-center justify-center text-primary-700 text-2xl font-bold shrink-0 ring-2 ring-transparent transition hover:ring-primary-300"
              aria-label="View student profile picture"
            >
              {student.profilePhotoUrl ? (
                <img
                  src={student.profilePhotoUrl}
                  alt={`${student.firstName} ${student.lastName}`}
                  className="h-full w-full object-cover"
                />
              ) : (
                <span>{student.firstName[0]}{student.lastName[0]}</span>
              )}
            </button>
            <div className="min-w-0 flex-1">
              <h1 className="break-words text-2xl font-bold text-gray-800">{student.firstName} {student.lastName}</h1>
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500 mt-1">
                {student.lrn && <span>LRN: <span className="font-medium text-gray-700">{student.lrn}</span></span>}
                {student.gradeLevel && student.section && (
                  <span>Grade/Section: <span className="font-medium text-gray-700">{student.gradeLevel} - {student.section}</span></span>
                )}
                {student.email && <span className="break-all">Email: <span className="font-medium text-gray-700">{student.email}</span></span>}
                {student.accountStatus && (
                  <span className={`px-3 py-1 rounded-full text-xs font-semibold ${ACCOUNT_STATUS_COLORS[student.accountStatus] || 'bg-gray-100 text-gray-800'}`}>{accountStatusLabel(student.accountStatus)}</span>
                )}
              </div>
              {(student.parentName || student.parentEmail) && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-sm text-gray-500 mt-1">
                  {student.parentName && <span>Parent: <span className="font-medium text-gray-700">{student.parentName}</span></span>}
                  {student.parentEmail && <span className="break-all">Parent Email: <span className="font-medium text-gray-700">{student.parentEmail}</span></span>}
                  {student.parentContact && <span>Parent Contact: <span className="font-medium text-gray-700">{student.parentContact}</span></span>}
                </div>
              )}
              {student.accountStatus === 'deleted' && (
                <div className="mt-3 rounded-xl border border-red-200 bg-red-50 p-4 text-sm text-red-700">
                  This account is archived and preserved for reference. Report history is still available below.
                </div>
              )}
              {student.accountStatus === 'pending_revalidation' && (
                <div className="mt-4 rounded-xl border border-yellow-200 bg-yellow-50 p-4">
                  <p className="text-sm text-yellow-800">
                    {isGrade10PendingRevalidation
                      ? 'This student is already Grade 10 based on the latest record. Mark as graduated instead of enabling revalidation.'
                      : 'This student is awaiting enrollment revalidation submission.'}
                  </p>
                  <p className="mt-1 text-xs text-yellow-700">
                    {isGrade10PendingRevalidation
                      ? 'Graduated accounts remain visible to guidance but cannot submit new concerns.'
                      : 'Use this only when the student cannot proceed because the account needs guidance-enabled manual review.'}
                  </p>
                  {isGrade10PendingRevalidation ? (
                    <button
                      type="button"
                      onClick={handleMarkAsGraduated}
                      disabled={Boolean(actionLoading)}
                      className="mt-3 rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700 disabled:opacity-50"
                    >
                      {actionLoading === 'mark-graduated' ? 'Marking...' : 'Mark as Graduated'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={handleAllowRevalidationSubmission}
                      disabled={Boolean(actionLoading)}
                      className="mt-3 rounded-lg bg-primary-600 px-4 py-2 text-sm font-semibold text-white hover:bg-primary-700 disabled:opacity-50"
                    >
                      {actionLoading === 'allow-revalidation' ? 'Enabling...' : 'Enable Revalidation Form'}
                    </button>
                  )}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Stat Widgets */}
        <div className="grid grid-cols-2 gap-3 sm:gap-4 mb-6">
          <div className="rounded-2xl bg-white shadow-lg p-4 sm:p-6 flex items-center gap-3 sm:gap-4">
            <div className="hidden sm:flex w-14 h-14 rounded-full bg-blue-100 items-center justify-center shrink-0">
              <svg className="w-7 h-7 text-blue-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M9 12h6m-6 4h6m2 5H7a2 2 0 01-2-2V5a2 2 0 012-2h5.586a1 1 0 01.707.293l5.414 5.414a1 1 0 01.293.707V19a2 2 0 01-2 2z" /></svg>
            </div>
            <div>
              <p className="text-xs sm:text-sm text-gray-500 font-medium">Concerns Reported</p>
              <p className="text-2xl sm:text-3xl font-bold text-blue-700">{stats.reportedCount}</p>
            </div>
          </div>
          <div className="rounded-2xl bg-white shadow-lg p-4 sm:p-6 flex items-center gap-3 sm:gap-4">
            <div className="hidden sm:flex w-14 h-14 rounded-full bg-orange-100 items-center justify-center shrink-0">
              <svg className="w-7 h-7 text-orange-600" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M12 9v2m0 4h.01m-6.938 4h13.856c1.54 0 2.502-1.667 1.732-2.5L13.732 4.5c-.77-.833-2.694-.833-3.464 0L3.34 16.5c-.77.833.192 2.5 1.732 2.5z" /></svg>
            </div>
            <div>
              <p className="text-xs sm:text-sm text-gray-500 font-medium">Times Involved</p>
              <p className="text-2xl sm:text-3xl font-bold text-orange-700">{stats.involvedCount}</p>
            </div>
          </div>
        </div>

        <div className="rounded-2xl bg-white shadow-lg p-4 sm:p-6 mb-6">
          <h2 className="text-xl font-bold text-gray-800 mb-1">Enrollment Validation History</h2>
          <p className="text-sm text-gray-500 mb-4">
            Approved annual enrollment validations for this student.
          </p>
          <EnrollmentValidationHistory studentId={student.id} />
        </div>

        {/* Tabs */}
        <div className="rounded-2xl bg-white shadow-lg overflow-hidden">
          <div className="flex border-b border-gray-200">
            <button
              onClick={() => setTab('reported')}
              className={`flex-1 px-4 py-3 text-sm font-semibold transition ${
                tab === 'reported'
                  ? 'text-primary-700 border-b-2 border-primary-600 bg-primary-50'
                  : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
              }`}
            >
              Concerns Reported ({reportedConcerns.length})
            </button>
            <button
              onClick={() => setTab('involved')}
              className={`flex-1 px-4 py-3 text-sm font-semibold transition ${
                tab === 'involved'
                  ? 'text-orange-700 border-b-2 border-orange-500 bg-orange-50'
                  : 'text-gray-500 hover:text-gray-700 hover:bg-gray-50'
              }`}
            >
              Involved In ({involvedConcerns.length})
            </button>
          </div>

          {/* Filters */}
          <div className="grid grid-cols-2 gap-3 p-4 bg-gray-50 border-b border-gray-100 sm:flex sm:flex-wrap">
            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value)}
              className="w-full min-w-0 px-3 py-2 border border-gray-300 rounded-lg text-sm sm:w-auto focus:ring-2 focus:ring-primary-500 focus:border-transparent"
            >
              <option value="all">All stages</option>
              {Object.entries(STAGE_LABELS).map(([value, text]) => <option key={value} value={value}>{text}</option>)}
            </select>
            <select
              value={categoryFilter}
              onChange={(e) => setCategoryFilter(e.target.value)}
              className="w-full min-w-0 px-3 py-2 border border-gray-300 rounded-lg text-sm sm:w-auto focus:ring-2 focus:ring-primary-500 focus:border-transparent"
            >
              <option value="all">All Categories</option>
              <option value="academic">Academic</option>
              <option value="behavioral">Behavioral</option>
              <option value="general">General</option>
              <option value="safety">Safety</option>
              <option value="other">Other</option>
            </select>
          </div>

          {/* Concern List */}
          <div className="p-4">
            {filtered.length === 0 ? (
              <p className="text-center text-gray-500 py-8">No concerns found for this filter.</p>
            ) : (
              <>
                <p className="text-sm text-gray-600 mb-4">Click a concern to open its case.</p>
                <div className="space-y-3">
                  {filtered.map(c => (
                    <button
                      type="button"
                      key={c.id}
                      onClick={() => setSelectedConcernId(c.id)}
                      className="w-full text-left border border-gray-200 rounded-xl p-4 hover:shadow-sm transition bg-white"
                    >
                      <div className="flex justify-between items-start gap-3 mb-1">
                        <h4 className="min-w-0 break-words font-semibold text-gray-800">{c.title}</h4>
                        <span className={`shrink-0 px-2.5 py-0.5 rounded-full text-xs font-semibold ${STAGE_COLORS[displayStage(c, { includeArchive: true })]}`}>
                          {stageLabel(displayStage(c, { includeArchive: true }))}
                        </span>
                      </div>
                      <div className="flex flex-wrap gap-3 text-xs text-gray-500 mt-1">
                        <span>Category: <span className="font-medium">{c.categoryLabel || c.category}</span></span>
                        <span>Created: {new Date(c.createdAt).toLocaleDateString()}</span>
                        {c.reportedBy && (
                          <span>Reported by: <span className="font-medium">{c.reportedBy}</span></span>
                        )}
                      </div>
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
        {selectedConcernId && (
          <CounselorReviewPanel concernId={selectedConcernId} onClose={handleCloseConcern} />
        )}

        {showPhotoModal && (
          <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 px-4">
            <div className="max-h-[92vh] w-full max-w-md overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-xl font-bold text-gray-900">Student Picture</h2>
                <button
                  type="button"
                  onClick={() => setShowPhotoModal(false)}
                  className="rounded-full p-2 text-gray-500 hover:bg-gray-100"
                  aria-label="Close student picture"
                >
                  <svg className="h-5 w-5" fill="none" stroke="currentColor" viewBox="0 0 24 24">
                    <path strokeLinecap="round" strokeLinejoin="round" strokeWidth={2} d="M6 18L18 6M6 6l12 12" />
                  </svg>
                </button>
              </div>
              <div className="mt-5 flex justify-center">
                <div className="aspect-square w-full max-w-64 overflow-hidden rounded-2xl bg-primary-100 flex items-center justify-center text-6xl font-bold text-primary-700">
                  {student.profilePhotoUrl ? (
                    <img
                      src={student.profilePhotoUrl}
                      alt={`${student.firstName} ${student.lastName}`}
                      className="h-full w-full object-cover"
                    />
                  ) : (
                    <span>{student.firstName[0]}{student.lastName[0]}</span>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
      </div>
      </main>
      <Footer />
    </PageBackground>
  )
}

export default StudentProfile
