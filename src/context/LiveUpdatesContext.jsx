import { createContext, useContext, useEffect, useMemo, useRef } from 'react'
import { supabase } from '../lib/supabase'
import { createLiveUpdates } from '../lib/liveUpdates'
import { useAuth } from './AuthContext'

// Live updates for the signed-in user: one Realtime channel, shared by every
// screen. See docs/architecture/2026-12-09-live-updates-module.md.
const LiveUpdatesContext = createContext(null)

// Goes inside AuthProvider. Keyed on the user's id: a sign-out or a different
// user gets a fresh module and channel, and every useLiveTopic moves to it.
// The app below is not remounted.
export const LiveUpdatesProvider = ({ children }) => {
  const { user } = useAuth()
  const userId = user?.id || null
  const live = useMemo(() => createLiveUpdates({ db: supabase }), [userId])

  useEffect(() => {
    if (!userId) return undefined
    live.connect(userId)
    return () => live.disconnect()
  }, [live, userId])

  return <LiveUpdatesContext.Provider value={live}>{children}</LiveUpdatesContext.Provider>
}

const useLiveUpdates = () => {
  const live = useContext(LiveUpdatesContext)
  if (!live) throw new Error('Live updates must be used within a LiveUpdatesProvider')
  return live
}

// Calls handler() whenever topic's data changes: notifications, concerns,
// followups or messages:<concernId>. Always calls the latest handler. A falsy
// topic subscribes to nothing.
export const useLiveTopic = (topic, handler) => {
  const live = useLiveUpdates()
  const latest = useRef(handler)
  useEffect(() => {
    latest.current = handler
  })
  useEffect(() => {
    if (!topic) return undefined
    return live.subscribe(topic, () => latest.current())
  }, [live, topic])
}

// announce(topic): tells every screen showing topic's data to reload it.
export const useAnnounce = () => useLiveUpdates().announce
