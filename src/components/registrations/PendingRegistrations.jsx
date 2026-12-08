import { useEffect, useMemo, useState } from 'react'
import { accounts, accountStatusLabel, formatGradeSection } from '../../lib/accounts'
import { openStoredFile } from '../../lib/storage'
import { useToast } from '../../context/ToastContext'
import { useFormDialog } from '../FormDialog'
import Pagination from '../Pagination'

const PAGE_SIZE = 6

const PendingRegistrations = ({ refreshKey }) => {
  const [registrations, setRegistrations] = useState([])
  const [loading, setLoading] = useState(false)
  const [actionLoading, setActionLoading] = useState(null)
  const [currentPage, setCurrentPage] = useState(1)
  const { showToast } = useToast()
  const openDialog = useFormDialog()

  const fetchRegistrations = async () => {
    setLoading(true)
    try {
      setRegistrations(await accounts.listPendingRegistrations())
    } catch (error) {
      showToast(error.message, 'error')
    } finally {
      setLoading(false)
    }
  }

  useEffect(() => {
    setCurrentPage(1)
    fetchRegistrations()
  }, [refreshKey])

  // key identifies the button that shows a busy label while this runs.
  const review = async (key, id, decision) => {
    setActionLoading(key)
    try {
      await accounts.reviewRegistration(id, decision)
      showToast('Action completed successfully.', 'success')
      fetchRegistrations()
    } catch (error) {
      showToast(error.message, 'error')
    } finally {
      setActionLoading(null)
    }
  }

  const handleApprove = (id) => review(`approve-${id}`, id, { type: 'approve' })

  const handleReject = async (id) => {
    const values = await openDialog({
      title: 'Reject registration',
      description: 'The student will not be able to log in. They can contact the Guidance Office for help.',
      submitLabel: 'Reject',
      tone: 'danger',
      fields: [{ name: 'reason', label: 'Reason for rejection', type: 'textarea', required: true, help: 'Shared with the student so they know what to fix.' }],
    })
    if (!values) return
    review(`reject-${id}`, id, { type: 'reject', reason: values.reason })
  }

  const pagedRegistrations = useMemo(() => {
    const start = (currentPage - 1) * PAGE_SIZE
    return registrations.slice(start, start + PAGE_SIZE)
  }, [registrations, currentPage])

  const totalPages = Math.max(1, Math.ceil(registrations.length / PAGE_SIZE))

  return (
    <div className="panel">
      <div className="flex flex-col md:flex-row md:items-center md:justify-between gap-4 mb-6">
        <div>
          <h2 className="panel-title">Student Registration Review</h2>
          <p className="text-gray-600 mt-1">
            Review newly submitted student registrations. Annual enrollment revalidation is handled separately.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="empty-state">Loading registrations...</div>
      ) : registrations.length === 0 ? (
        <div className="empty-state">No pending registrations found.</div>
      ) : (
        <>
          <div className="space-y-4">
            {pagedRegistrations.map((registration) => (
              <div key={registration.id} className="rounded-2xl border border-gray-200 p-4 shadow-sm sm:rounded-3xl sm:p-5">
                <div className="flex flex-col md:flex-row md:items-start md:justify-between gap-4">
                  <div>
                    <p className="text-sm text-gray-500">Username: {registration.username}</p>
                    <h3 className="text-xl font-semibold text-gray-900">{registration.firstName} {registration.lastName}</h3>
                    <p className="text-sm text-gray-500">LRN: {registration.lrn}</p>
                    <p className="text-sm text-gray-500">Email: {registration.email}</p>
                    <p className="text-sm text-gray-500">
                      Submitted Grade / Section: {formatGradeSection(registration.gradeLevel, registration.section)}
                    </p>
                    <p className="text-sm text-gray-500">Parent: {registration.parentName || 'N/A'}</p>
                    <p className="text-sm text-gray-500">Parent Email: {registration.parentEmail || 'N/A'}</p>
                    <p className="text-sm text-gray-500">Status: <span className="font-semibold">{accountStatusLabel(registration.accountStatus)}</span></p>
                    {registration.rejectionReason && (
                      <p className="mt-2 text-sm text-red-600">Rejected reason: {registration.rejectionReason}</p>
                    )}
                  </div>
                  <div className="flex flex-col gap-3 md:items-end">
                    {registration.schoolIdProofPath ? (
                      <button
                        type="button"
                        onClick={() => openStoredFile('school-id-proofs', registration.schoolIdProofPath, registration.schoolIdProofName || 'enrollment-document')
                          .catch((error) => showToast(error.message, 'error'))}
                        className="inline-flex items-center gap-2 px-4 py-2 rounded-xl border border-primary-600 text-primary-700 hover:bg-primary-50"
                      >
                        View Registration School ID / Enrollment Proof
                      </button>
                    ) : (
                      <span className="inline-flex px-4 py-2 rounded-xl bg-yellow-100 text-yellow-700">No document uploaded</span>
                    )}
                    {registration.schoolIdProofName && (
                      <p className="text-xs text-gray-500">{registration.schoolIdProofName}</p>
                    )}
                    <p className="text-xs text-gray-500">Submitted: {new Date(registration.createdAt).toLocaleString()}</p>
                  </div>
                </div>

                <div className="mt-4 flex flex-wrap gap-3">
                  <button
                    type="button"
                    onClick={() => handleApprove(registration.id)}
                    disabled={actionLoading === `approve-${registration.id}`}
                    className="px-4 py-2 bg-green-600 text-white rounded-xl hover:bg-green-700 disabled:opacity-50"
                  >
                    {actionLoading === `approve-${registration.id}` ? 'Approving...' : 'Approve'}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleReject(registration.id)}
                    disabled={actionLoading === `reject-${registration.id}`}
                    className="px-4 py-2 bg-red-600 text-white rounded-xl hover:bg-red-700 disabled:opacity-50"
                  >
                    {actionLoading === `reject-${registration.id}` ? 'Rejecting...' : 'Reject'}
                  </button>
                </div>
              </div>
            ))}
          </div>
          <Pagination currentPage={currentPage} totalPages={totalPages} onPageChange={setCurrentPage} />
        </>
      )}
    </div>
  )
}

export default PendingRegistrations
