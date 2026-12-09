import { useCallback, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import { useToast } from '../../context/ToastContext'
import { useAnnounce } from '../../context/LiveUpdatesContext'
import ConcernList from '../../components/concerns/ConcernList'
import CounselorReviewPanel from '../../components/concerns/CounselorReviewPanel'
import PendingRegistrations from '../../components/registrations/PendingRegistrations'
import RevalidationReview from '../../components/registrations/RevalidationReview'
import StudentAccountManager from '../../components/registrations/StudentAccountManager'
import { openPrintableReport, openOverallReport } from '../../components/concerns/ConcernReport'
import { generateConcernReport, updateConcernStatus } from '../../lib/caseWork'
import { recordCaseClientEvent } from '../../lib/governance'
import DashboardHeading from './DashboardHeading'

const CounselorDashboard = () => {
  const { user } = useAuth()
  const { showToast } = useToast()
  const announce = useAnnounce()
  const [refreshKey, setRefreshKey] = useState(0)
  const [pendingRegistrationRefreshKey, setPendingRegistrationRefreshKey] = useState(0)
  const [revalidationRefreshKey, setRevalidationRefreshKey] = useState(0)
  const [reviewConcernId, setReviewConcernId] = useState(null)
  const [reviewUnreadMessages, setReviewUnreadMessages] = useState(0)
  const [generatingReport, setGeneratingReport] = useState(false)

  const handleViewReport = useCallback((concern) => {
    setReviewConcernId(concern.id)
    setReviewUnreadMessages(concern.unreadMessages || 0)
    // Opening a new concern tells the student it has been seen, replacing the
    // old manual "Mark as Read" button.
    if (concern.status === 'pending') {
      updateConcernStatus(concern.id, 'read')
        .then(() => announce('concerns'))
        .catch(() => {})
    }
  }, [announce])

  // Stable, so a Dashboard re-render never looks like a new panel to the
  // review panel's effects.
  const handleCloseCounselorReview = useCallback(() => {
    setReviewConcernId(null)
    setRefreshKey((key) => key + 1)
  }, [])

  const handleGenerateOverallReport = useCallback(async () => {
    setGeneratingReport(true)
    try {
      const report = await generateConcernReport()
      if (!openOverallReport(report)) {
        showToast('The report window was blocked. Allow pop-ups for this site and try again.', 'error')
      }
    } catch {
      showToast('Failed to generate report. Please try again.', 'error')
    } finally {
      setGeneratingReport(false)
    }
  }, [showToast])

  const handlePrintReport = useCallback(async (data) => {
    try {
      await recordCaseClientEvent(data.concern.id, 'case_print')
    } catch {
      showToast('The report could not be opened because its audit event was not recorded.', 'error')
      return
    }
    if (!openPrintableReport(data, `${user?.firstName || ''} ${user?.lastName || ''}`)) {
      showToast('The report window was blocked. Allow pop-ups for this site and try again.', 'error')
    }
  }, [showToast, user])

  return (
    <>
      <main className="page-main">
        <DashboardHeading title={`Welcome, ${user?.firstName} ${user?.lastName}!`} subtitle="Manage student concerns" />

        <div className="mb-4 flex flex-wrap items-end justify-between gap-3 border-b border-gray-200 pb-3">
          <div>
            <p className="text-xs font-bold uppercase tracking-[0.16em] text-primary-700">Administration</p>
            <h2 className="mt-1 text-xl font-bold text-gray-900">Account and enrollment review</h2>
          </div>
          <p className="hidden max-w-sm text-right text-xs text-gray-500 md:block">Review access requests here before working through the concern queue.</p>
          <a href="#concern-queue" className="shrink-0 rounded-full bg-primary-50 px-3 py-1.5 text-xs font-semibold text-primary-700 ring-1 ring-primary-100 md:hidden">Jump to concern queue ↓</a>
        </div>
        <div className="mb-5 sm:mb-8">
          <PendingRegistrations refreshKey={pendingRegistrationRefreshKey} />
        </div>
        <div className="mb-5 sm:mb-8">
          <RevalidationReview
            refreshKey={revalidationRefreshKey}
            onReviewed={() => {
              setRevalidationRefreshKey((key) => key + 1)
              setPendingRegistrationRefreshKey((key) => key + 1)
            }}
          />
        </div>
        <div className="mb-5 sm:mb-8">
          <StudentAccountManager
            onStatusUpdated={() => {
              setPendingRegistrationRefreshKey((key) => key + 1)
              setRevalidationRefreshKey((key) => key + 1)
            }}
          />
        </div>

        <div id="concern-queue" className="scroll-mt-20">
          <ConcernList
            isCounselor
            onViewReport={handleViewReport}
            onGenerateOverallReport={handleGenerateOverallReport}
            generatingReport={generatingReport}
            refreshKey={refreshKey}
          />
        </div>
      </main>

      {reviewConcernId && (
        <CounselorReviewPanel
          concernId={reviewConcernId}
          unreadMessages={reviewUnreadMessages}
          onClose={handleCloseCounselorReview}
          onPrint={handlePrintReport}
        />
      )}
    </>
  )
}

export default CounselorDashboard
