import { createContext, useCallback, useContext, useEffect, useState } from 'react'

// The notification bell lives in the root layout (App.jsx), so it stays
// mounted across page changes. It shows only while a page asks for it with
// useShowBell(); PageBackground does.
const BellContext = createContext(null)

export const BellProvider = ({ children }) => {
  const [requests, setRequests] = useState(0)
  const request = useCallback(() => {
    setRequests((count) => count + 1)
    return () => setRequests((count) => count - 1)
  }, [])
  return <BellContext.Provider value={{ request, wanted: requests > 0 }}>{children}</BellContext.Provider>
}

export const useShowBell = () => {
  const bell = useContext(BellContext)
  const request = bell?.request
  useEffect(() => request?.(), [request])
}

export const useBellWanted = () => Boolean(useContext(BellContext)?.wanted)
