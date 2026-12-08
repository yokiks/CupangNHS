import { useEffect, useMemo, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { supabase, rpc, errorMessage } from '../../lib/supabase'
import { openStoredFile } from '../../lib/storage'
import { loadRosterByLrn } from './rosterLookup'
import { useToast } from '../../context/ToastContext'
import { useFormDialog } from '../FormDialog'
import Pagination from '../Pagination'

const PAGE_SIZE = 6

const formatGradeSection = (gradeLevel, section) => {
  if (!gradeLevel && !section) return 'N/A'
  if (gradeLevel && section) return `Grade ${gradeLevel} - ${section}`
  if (gradeLevel) return `Grade ${gradeLevel}`
  return section
}

// Same rules as getExpectedNextGrade / mapRequestRow in revalidationController.js.
const gradeNumber = (grade) => {
  const match = String(grade || '').match(/\d{1,2}/)
  return match ? Number.parseInt(match[0], 10) : null
}
const expectedNextGrade = (grade) => {
  const number = gradeNumber(grade)
  return number >= 7 && number < 10 ? String(number + 1) : null
}
const reviewTypeFor = (previousGrade, submittedGrade) => {
  const expected = gradeNumber(expectedNextGrade(previousGrade))
  if (!expected) return 'guidance_manual'
  return gradeNumber(submittedGrade) > expected ? 'catch_up' : 'standard'
}

const loadPendingRequests = async () => {
  const { data, error } = await supabase
    .from('revalidation_requests')
    .select('id, user_id, school_year_id, grade_level, section, school_id_proof_original_name, school_id_proof_stored_name, submitted_at, school_year:school_years(id, label), student:profiles!user_id(id, first_name, last_name, username, lrn, email, role, account_status)')
    .eq('status', 'pending_review')
    .order('submitted_at', { ascending: false })
  if (error) throw error
  const rows = data.filter((row) => row.student?.role === 'student' && row.student?.account_status === 'pending_revalidation')
  const roster = await loadRosterByLrn(rows.map((row) => row.student.lrn))
  return rows.map((row) => {
    const previous = roster[row.student.lrn] || {}
    return {
      id: row.id,
      submittedAt: row.submitted_at,
      schoolYear: row.school_year ? { id: row.school_year.id, label: row.school_year.label } : null,
      student: {
        id: row.student.id,
        firstName: row.student.first_name,
        lastName: row.student.last_name,
        username: row.student.username,
        lrn: row.student.lrn,
        email: row.student.email,
      },
      previousGradeLevel: previous.grade_level || null,
      previousSection: previous.section || null,
      newGradeLevel: row.grade_level,
      newSection: row.section,
      expectedNextGrade: expectedNextGrade(previous.grade_level),
      reviewType: reviewTypeFor(previous.grade_level, row.grade_level),
      schoolIdProofName: row.school_id_proof_original_name,
      schoolIdProofPath: row.school_id_proof_stored_name,
    }
  })
}

const loadAwaitingStudents = async () => {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, first_name, last_name, username, lrn, rejection_reason')
    .eq('role', 'student')
    .eq('account_status', 'pending_revalidation')
    .order('created_at', { ascending: false })
  if (error) throw error
  return data.map((row) => ({
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    username: row.username,
    lrn: row.lrn,
    rejectionReason: row.rejection_reason,
  }))
}

const RevalidationReview = ({ refreshKey, onReviewed }) => {
  const [requests, setRequests] = useState([])
  const [awaitingStudents, setAwaitingStudents] = useState([])
  const [loadWarning, setLoadWarning] = useState('')
  const [loading, setLoading] = useState(false)
  const [actionLoading, setActionLoading] = useState(null)
  const [currentPage, setCurrentPage] = useState(1)
  const navigate = useNavigate()
  const { showToast } = useToast()
  const openDialog = useFormDialog()

  const fetchRequests = async () => {
    setLoading(true)
    setLoadWarning('')
    try {
      const [requestsResult, studentsResult] = await Promise.allSettled([
        loadPendingRequests(),
        loadAwaitingStudents(),
      ])

      if (requestsResult.status === 'fulfilled') {
        setRequests(requestsResult.value)
      } else {
        setRequests([])
        setLoadWarning(
          requestsResult.reason?.message ||
            'Submitted revalidation requests are temporarily unavailable.'
        )
      }

      if (studentsResult.status === 'fulfilled') {
        setAwaitingStudents(studentsResult.value)
      } else {
        setAwaitingStudents([])
        setLoadWarning(
          studentsResult.reason?.message ||
            'Students awaiting revalidation are temporarily unavailable.'
        )
      }
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setCurrentPage(1)
    fetchRequests()
  }, [refreshKey])

  // key identifies the button that shows a busy label while this runs.
  const executeAction = async (key, fn, params) => {
    setActionLoading(key)
    try {
      await rpc(fn, params)
      showToast('Action completed successfully.', 'success')
      fetchRequests()
      onReviewed?.()
    } catch (error) {
      showToast(errorMessage(error, 'Unable to complete action.'), 'error')
    } finally {
      setActionLoading(null)
    }
  }

  const handleApprove = async (id) => {
    const confirmed = await openDialog({ title: 'Approve revalidation?', description: 'The student will be active for the current school year.', submitLabel: 'Approve' })
    if (!confirmed) return
    executeAction(`approve-${id}`, 'approve_revalidation', { p_request_id: id })
  }

  const handleReject = async (id) => {
    const values = await openDialog({
      title: 'Reject revalidation',
      submitLabel: 'Reject',
      tone: 'danger',
      fields: [{ name: 'reason', label: 'Reason for rejection', type: 'textarea', help: 'Shared with the student so they know what to resubmit.' }],
    })
    if (!values) return
    executeAction(`reject-${id}`, 'reject_revalidation', { p_request_id: id, p_reason: values.reason || null })
  }

  const pagedRequests = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE
    return requests.slice(start, start + PAGE_SIZE)
  }, [requests, currentPage])

  const totalPages = Math.max(1, Math.ceil(requests.length / PAGE_SIZE))
  const submittedStudentIds = useMemo(
    () => new Set(requests.map((request) => request.student.id)),
    [requests]
  )
  const studentsAwaitingSubmission = useMemo(
    () => awaitingStudents.filter((student) => !submittedStudentIds.has(student.id)),
    [awaitingStudents, submittedStudentIds]
  )

  return (
    <div className="panel">
      <div className="mb-6">
        <h2 className="panel-title">Enrollment Revalidation Review</h2>
        <p className="text-gray-600 mt-1">
          Review submitted revalidation requirements and approve or reject enrollment updates.
        </p>
      </div>

      {loadWarning && (
        <div className="mb-6 rounded-2xl border border-yellow-200 bg-yellow-50 p-4 text-sm text-yellow-800">
          {loadWarning}
        </div>
      )}

      {studentsAwaitingSubmission.length > 0 && (
        <div className="mb-6 rounded-2xl border border-yellow-200 bg-yellow-50 p-5">
          <h3 className="font-semibold text-yellow-900">Awaiting Student Submission</h3>
          <p className="mt-1 text-sm text-yellow-800">
            These students are marked for revalidation but have not uploaded their updated enrollment details yet.
          </p>
          <div className="mt-4 grid gap-3 md:grid-cols-2">
            {studentsAwaitingSubmission.map((student) => (
              <div
                key={student.id}
                className="rounded-xl border border-yellow-200 bg-white p-4 transition hover:border-yellow-400 hover:shadow-sm"
              >
                <button
                  type="button"
                  onClick={() => navigate(`/dashboard/student/${student.id}`)}
                  className="block w-full text-left"
                >
                  <p className="font-semibold text-gray-900">{student.firstName} {student.lastName}</p>
                  <p className="text-sm text-gray-500">Username: {student.username}</p>
                  <p className="text-sm text-gray-500">LRN: {student.lrn || 'N/A'}</p>
                  <p className="mt-2 text-sm font-semibold text-primary-700">View Account</p>
                </button>
                {student.rejectionReason && (
                  <p className="mt-2 text-sm text-red-600">Reason: {student.rejectionReason}</p>
                )}
              </div>
            ))}
          </div>
        </div>
      )}

      {loading ? (
        <div className="empty-state">Loading revalidation requests...</div>
      ) : requests.length === 0 && studentsAwaitingSubmission.length === 0 ? (
        <div className="empty-state">No pending revalidation requests.</div>
      ) : requests.length > 0 ? (
        <>
          <div className="mb-4">
            <h3 className="text-lg font-bold text-gray-900">Pending Revalidation Review</h3>
          </div>
          <div className="space-y-4">
            {pagedRequests.map((request) => (
              <div key={request.id} className="rounded-2xl border border-gray-200 p-4 shadow-sm sm:rounded-3xl sm:p-5">
                <div className="flex flex-col lg:flex-row lg:items-start lg:justify-between gap-4">
                  <div className="space-y-2">
                    <p className="text-sm text-gray-500">Username: {request.student.username}</p>
                    <button
                      type="button"
                      onClick={() => navigate(`/dashboard/student/${request.student.id}`)}
                      className="text-left text-xl font-semibold text-gray-900 hover:text-primary-700"
                    >
                      {request.student.firstName} {request.student.lastName}
                    </button>
                    <p className="text-sm text-gray-500">LRN: {request.student.lrn || 'N/A'}</p>
                    <p className="text-sm text-gray-500">Email: {request.student.email || 'N/A'}</p>
                    {request.schoolYear?.label && (
                      <p className="text-sm text-gray-500">School Year: {request.schoolYear.label}</p>
                    )}
                    {(request.reviewType === 'catch_up' || request.reviewType === 'guidance_manual') && (
                      <span className="inline-flex rounded-full bg-orange-100 px-3 py-1 text-xs font-semibold text-orange-700">
                        {request.reviewType === 'guidance_manual' ? 'Guidance-Enabled Manual Review' : 'Catch-up / Manual Review'}
                      </span>
                    )}
                    <p className="text-xs text-gray-500">
                      Submitted: {new Date(request.submittedAt).toLocaleString()}
                    </p>
                  </div>

                  <div className="flex flex-col gap-3 lg:items-end">
                    {request.schoolIdProofPath ? (
                      <button
                        type="button"
                        onClick={() => openStoredFile('school-id-proofs', request.schoolIdProofPath, request.schoolIdProofName || 'enrollment-document')
                          .catch((error) => showToast(error.message, 'error'))}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-primary-600 text-primary-700 hover:bg-primary-50"
                      >
                        View Updated School ID / Enrollment Proof
                      </button>
                    ) : (
                      <span className="inline-flex px-4 py-2 rounded-xl bg-yellow-100 text-yellow-700">
                        No document uploaded
                      </span>
                    )}
                    {request.schoolIdProofName && (
                      <p className="text-xs text-gray-500">{request.schoolIdProofName}</p>
                    )}
                  </div>
                </div>

                <div className="mt-4 grid grid-cols-1 md:grid-cols-2 gap-4">
                  <div className="rounded-2xl border border-gray-200 bg-gray-50 p-4">
                    <p className="text-sm font-semibold text-gray-700 mb-1">Previous Enrollment</p>
                    <p className="text-gray-900">
                      {formatGradeSection(request.previousGradeLevel, request.previousSection)}
                    </p>
                  </div>
                  <div className="rounded-2xl border border-primary-200 bg-primary-50 p-4">
                    <p className="text-sm font-semibold text-primary-700 mb-1">
                      Updated Grade Level / Section
                    </p>
                    <p className="text-xs text-primary-700 mb-2">
                      {request.reviewType === 'catch_up' || request.reviewType === 'guidance_manual'
                        ? 'Submitted by student for guidance verification'
                        : 'Submitted by student'}
                    </p>
                    <p className="text-primary-900">
                      {formatGradeSection(request.newGradeLevel, request.newSection)}
                    </p>
                  </div>
                </div>

                {(request.reviewType === 'catch_up' || request.reviewType === 'guidance_manual') && (
                  <div className="mt-4 rounded-2xl border border-orange-200 bg-orange-50 p-4 text-sm text-orange-800">
                    {request.reviewType === 'guidance_manual'
                      ? 'Guidance enabled this manual revalidation. Verify the uploaded proof before approval.'
                      : 'This request includes a grade catch-up. Verify the uploaded proof before approval.'}
                  </div>
                )}

                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => handleApprove(request.id)}
                    disabled={actionLoading === `approve-${request.id}`}
                    className="px-4 py-2 bg-green-600 text-white rounded-xl hover:bg-green-700 disabled:opacity-50"
                  >
                    {actionLoading === `approve-${request.id}` ? 'Approving...' : 'Approve'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReject(request.id)}
                    disabled={actionLoading === `reject-${request.id}`}
                    className="px-4 py-2 bg-red-600 text-white rounded-xl hover:bg-red-700 disabled:opacity-50"
                  >
                    {actionLoading === `reject-${request.id}` ? 'Rejecting...' : 'Reject'}
                  </button>
                </div>
              </div>
            ))}
          </div>
          <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
        </>
      ) : studentsAwaitingSubmission.length === 0 ? (
        <div className="empty-state">
          No submitted revalidation requests awaiting review.
        </div>
      ) : (
        null
      )}
    </div>
  )
}

export default RevalidationReview
