import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { supabase, errorMessage } from '../lib/supabase'
import { accounts, canUseSystem } from '../lib/accounts'

const AuthContext = createContext()
// Pages outside the Supabase slices still call the Express API.
axios.defaults.baseURL = import.meta.env.VITE_API_BASE_URL || ''

export const useAuth = () => {
  const context = useContext(AuthContext)
  if (!context) {
    throw new Error('useAuth must be used within an AuthProvider')
  }
  return context
}

const SESSION_ENDED = 'Your session has ended. Please sign in again.'
const REGISTERED = 'Registration submitted and pending approval by the guidance counselor.'

export const AuthProvider = ({ children }) => {
  const [user, setUser] = useState(null)
  const [loading, setLoading] = useState(true)
  // Set when a signed-in session stops being valid (account removed, status
  // changed, or session expired) so the login page can explain what happened.
  const [sessionEndedNotice, setSessionEndedNotice] = useState(null)
  // While registering or signing in, this context drives the session itself
  // and ignores the auth events those steps cause.
  const busyRef = useRef(false)

  // Loads the profile for a session and decides whether it may stay.
  const applySession = useCallback(async (session, { endedNotice = SESSION_ENDED } = {}) => {
    if (!session?.user) {
      setUser(null)
      return null
    }
    // A password-reset link signs the user in so they can set a new password;
    // leave that session alone whatever the account status.
    const onResetPage = window.location.pathname === '/reset-password'
    let profileUser = null
    try {
      profileUser = await accounts.loadAccount(session.user.id)
    } catch (error) {
      console.error('Unable to load profile:', error)
    }
    if (canUseSystem(profileUser)) {
      setUser(profileUser)
      return profileUser
    }
    setUser(null)
    if (!onResetPage) {
      await supabase.auth.signOut({ scope: 'local' })
      setSessionEndedNotice(endedNotice)
    }
    return null
  }, [])

  useEffect(() => {
    let active = true

    supabase.auth.getSession()
      .then(({ data }) => (active ? applySession(data.session) : null))
      .finally(() => { if (active) setLoading(false) })

    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      if (event === 'SIGNED_OUT') {
        setUser(null)
        return
      }
      if (busyRef.current || event === 'INITIAL_SESSION') return
      if (event === 'SIGNED_IN' || event === 'USER_UPDATED') {
        // Supabase advises against awaiting its own calls inside this callback.
        setTimeout(() => { if (active) applySession(session) }, 0)
      }
    })

    // Express re-checked the account every hour; an account that was archived
    // or marked graduated in the meantime is signed out.
    const interval = setInterval(async () => {
      const { data } = await supabase.auth.getSession()
      if (data.session && !busyRef.current) applySession(data.session)
    }, 3600000)

    return () => {
      active = false
      listener.subscription.unsubscribe()
      clearInterval(interval)
    }
  }, [applySession])

  const login = async (identifier, password) => {
    busyRef.current = true
    try {
      const { data, error } = await supabase.functions.invoke('sign-in', {
        body: { identifier, password },
      })
      if (error) {
        // A non-2xx answer carries the Express-style { message } body.
        let message = 'Login failed'
        try {
          const body = await error.context.json()
          message = body?.message || message
        } catch {
          // Network failure: no body to read.
        }
        return { success: false, status: error.context?.status, message }
      }

      const { data: sessionData, error: sessionError } = await supabase.auth.setSession(data.session)
      if (sessionError) {
        return { success: false, message: errorMessage(sessionError, 'Login failed') }
      }
      const profileUser = await applySession(sessionData.session, {
        endedNotice: null,
      })
      if (!profileUser) {
        return { success: false, status: 403, message: 'Your account is not permitted to access the system.' }
      }
      setSessionEndedNotice(null)
      return { success: true, user: profileUser }
    } catch (error) {
      return { success: false, message: errorMessage(error, 'Login failed') }
    } finally {
      busyRef.current = false
    }
  }

  // Student sign-up (see accounts.register). The new account is signed out
  // afterwards, so this context ignores the auth events it causes.
  const register = async (form) => {
    busyRef.current = true
    try {
      await accounts.register(form)
      return { success: true, message: REGISTERED }
    } catch (error) {
      return { success: false, message: errorMessage(error, 'Registration failed'), fieldErrors: error.fieldErrors }
    } finally {
      setUser(null)
      busyRef.current = false
    }
  }

  const logout = async () => {
    setSessionEndedNotice(null)
    setUser(null)
    await supabase.auth.signOut({ scope: 'local' })
  }

  const updateUser = (updates) => {
    setUser((currentUser) => currentUser ? { ...currentUser, ...updates } : currentUser)
  }

  // Re-reads the profile (replaces GET /api/auth/me).
  const refreshUser = useCallback(async () => {
    const { data } = await supabase.auth.getSession()
    return applySession(data.session)
  }, [applySession])

  const value = {
    user,
    login,
    register,
    logout,
    updateUser,
    refreshUser,
    loading,
    sessionEndedNotice,
  }

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}
