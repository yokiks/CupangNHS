import { lazy, Suspense } from 'react'
import { useAuth } from '../context/AuthContext'
import Navbar from '../components/Navbar'
import Footer from '../components/Footer'
import PageBackground from '../components/PageBackground'
import Spinner from '../components/Spinner'
import { withStaleBuildReload } from '../lib/staleBuild'

// Each role downloads only its own dashboard: students never load the
// counselor's case workspace, registration reviews or reports.
const StudentDashboard = lazy(withStaleBuildReload(() => import('./dashboards/StudentDashboard')))
const CounselorDashboard = lazy(withStaleBuildReload(() => import('./dashboards/CounselorDashboard')))
const StaffDashboard = lazy(withStaleBuildReload(() => import('./dashboards/StaffDashboard')))

const dashboardFor = role => {
  if (role === 'student') return StudentDashboard
  if (role === 'guidance_counselor') return CounselorDashboard
  return StaffDashboard
}

const Loading = () => (
  <main className="page-main flex items-center justify-center gap-2 text-sm font-semibold text-primary-700">
    <Spinner /> Loading your dashboard…
  </main>
)

const Dashboard = () => {
  const { user } = useAuth()
  const RoleDashboard = dashboardFor(user?.role)
  return (
    <PageBackground>
      <Navbar />
      <Suspense fallback={<Loading />}>
        <RoleDashboard />
      </Suspense>
      <Footer />
    </PageBackground>
  )
}

export default Dashboard
