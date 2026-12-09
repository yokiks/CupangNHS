import { Outlet } from 'react-router-dom'
import { useAuth } from './context/AuthContext'
import { BellProvider, useBellWanted } from './context/BellContext'
import NotificationFab from './components/NotificationFab'

// The root layout. The bell is rendered here, not in each page, so it stays
// mounted across page changes instead of reloading on every one.
const Bell = () => {
  const { user } = useAuth()
  const wanted = useBellWanted()
  return user ? <NotificationFab visible={wanted} /> : null
}

const App = () => (
  <BellProvider>
    <Outlet />
    <Bell />
  </BellProvider>
)

export default App
