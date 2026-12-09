import { useCallback, useEffect, useState } from 'react'
import { useAuth } from '../../context/AuthContext'
import ConcernForm from '../../components/concerns/ConcernForm'
import ConcernList from '../../components/concerns/ConcernList'
import StudentConcernDetail from '../../components/concerns/StudentConcernDetail'
import DashboardHeading from './DashboardHeading'
import StudentProfileCard from './StudentProfileCard'
import { useConcernFromLink } from './useConcernFromLink'

const StudentDashboard = () => {
  const { user, refreshUser } = useAuth()
  const [showForm, setShowForm] = useState(false)
  const [refreshKey, setRefreshKey] = useState(0)
  const [openConcernId, setOpenConcernId] = useState(null)

  // Picks up an account status the counselor changed since sign-in.
  useEffect(() => {
    refreshUser().catch(() => {})
  }, [refreshUser])

  const triggerRefresh = useCallback(() => {
    setRefreshKey(k => k + 1)
    setShowForm(false)
  }, [])

  // Archived concerns open the same read-only detail as active ones.
  const openConcern = useCallback(concern => setOpenConcernId(concern.id), [])
  // A notification link opens its concern.
  useConcernFromLink(setOpenConcernId)

  return (
    <>
      <main className="page-main">
        <DashboardHeading title="Submit and track your concerns" subtitle="Manage your student profile and concern submissions" />

        <div className="mb-8">
          <StudentProfileCard />

          {(user.accountStatus === 'active') ? (
            <>
              <button
                onClick={() => setShowForm(!showForm)}
                className="w-full sm:w-auto px-6 py-3 bg-gradient-to-r from-primary-600 to-primary-700 text-white font-bold rounded-lg shadow-lg hover:shadow-xl transform hover:-translate-y-0.5 transition-all duration-300 focus:outline-none focus-visible:ring-4 focus-visible:ring-primary-300"
              >
                {showForm ? 'Cancel' : '+ Submit New Concern'}
              </button>

              {showForm && (
                <div className="mt-6">
                  <ConcernForm onSubmitted={triggerRefresh} />
                </div>
              )}
            </>
          ) : (
            <div className="rounded-2xl border border-yellow-200 bg-yellow-50 p-6 text-yellow-800">
              {user.accountStatus === 'pending_revalidation' && (
                <p>Your account requires enrollment revalidation before you can submit concerns. Please update your school ID or enrollment information.</p>
              )}
              {user.accountStatus === 'inactive' && (
                <p>Your account is inactive. You cannot submit concerns at this time.</p>
              )}
              {user.accountStatus === 'graduated' && (
                <p>Your account is graduated. You cannot submit new concerns.</p>
              )}
              {user.accountStatus === 'pending_approval' && (
                <p>Your account is pending guidance counselor approval and cannot submit concerns yet.</p>
              )}
              {user.accountStatus === 'transferred' && (
                <p>Your account is transferred and cannot access the system.</p>
              )}
            </div>
          )}
        </div>

        <div id="concern-queue" className="scroll-mt-20">
          <ConcernList isCounselor={false} onViewReport={openConcern} refreshKey={refreshKey} />
        </div>
      </main>

      {openConcernId && (
        <StudentConcernDetail concernId={openConcernId} onClose={() => setOpenConcernId(null)} />
      )}
    </>
  )
}

export default StudentDashboard
