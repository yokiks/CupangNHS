import { useAuth } from '../../context/AuthContext'
import SpecializedOperationsDashboard from '../../components/concerns/SpecializedOperationsDashboard'
import DashboardHeading from './DashboardHeading'

// Specialized staff (every role other than student and guidance counselor)
// see only the cases they have been given access to.
const StaffDashboard = () => {
  const { user } = useAuth()
  return (
    <main className="page-main">
      <DashboardHeading title={`Welcome, ${user?.firstName} ${user?.lastName}!`} subtitle="Work within your assigned role and case access" />
      <SpecializedOperationsDashboard />
    </main>
  )
}

export default StaffDashboard
