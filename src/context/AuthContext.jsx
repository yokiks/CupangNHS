import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import axios from 'axios'
import { supabase, errorMessage, rpc } from '../lib/supabase'
import { signedUrl, uploadSchoolIdProof } from '../lib/storage'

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

// Same rule as can_use_system() in the database and canAccountUseSystem in
// the Express app.
const SESSION_STATUSES = new Set(['active', 'pending_revalidation', 'inactive'])
export const canAccountUseSystem = (role, status) =>
  role === 'guidance_counselor' || SESSION_STATUSES.has(status || 'active')

const SESSION_ENDED = 'Your session has ended. Please sign in again.'
const REGISTERED = 'Registration submitted and pending approval by the guidance counselor.'

// Reads the signed-in user's profile and shapes it like the Express /me
// response, so the rest of the app keeps working unchanged.
const loadProfileUser = async (userId) => {
  const { data: profile, error } = await supabase
    .from('profiles')
    .select('*, last_validated_school_year:school_years!last_validated_school_year_id(id, label)')
    .eq('id', userId)
    .maybeSingle()
  if (error) throw error
  if (!profile) return null

  let gradeLevel = null
  let section = null
  let schoolYear = profile.last_validated_school_year || null

  if (profile.lrn) {
    const { data: roster } = await supabase
      .from('student_records')
      .select('grade_level, section')
      .eq('lrn', profile.lrn)
      .maybeSingle()
    gradeLevel = roster?.grade_level || null
    section = roster?.section || null
  }

  // Same fallback as applyEnrollmentHistoryFallback in Express.
  if (profile.role === 'student' && !(gradeLevel && section && schoolYear?.label)) {
    const { data: history } = await supabase
      .from('enrollment_validation_history')
      .select('school_year_id, school_year_label, grade_level, section')
      .eq('student_id', userId)
      .order('validated_at', { ascending: false })
      .order('id', { ascending: false })
      .limit(1)
      .maybeSingle()
    if (history) {
      gradeLevel = gradeLevel || history.grade_level
      section = section || history.section
      if (!schoolYear?.label && history.school_year_id) {
        schoolYear = { id: history.school_year_id, label: history.school_year_label }
      }
    }
  }

  return {
    id: profile.id,
    firstName: profile.first_name,
    lastName: profile.last_name,
    username: profile.username,
    lrn: profile.lrn,
    role: profile.role,
    email: profile.email || null,
    parentName: profile.parent_name || null,
    parentEmail: profile.parent_email || null,
    parentContact: profile.parent_contact || null,
    gradeLevel,
    section,
    lastValidatedSchoolYear: schoolYear?.id ? { id: schoolYear.id, label: schoolYear.label } : null,
    accountStatus: profile.account_status || 'active',
    rejectionReason: profile.rejection_reason || null,
    profilePhotoPath: profile.profile_photo_stored_name || null,
    profilePhotoUrl: await signedUrl('profile-photos', profile.profile_photo_stored_name),
  }
}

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
      profileUser = await loadProfileUser(session.user.id)
    } catch (error) {
      console.error('Unable to load profile:', error)
    }
    if (profileUser && canAccountUseSystem(profileUser.role, profileUser.accountStatus)) {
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

  // Student sign-up. Mirrors registerUser in Express, in four steps:
  //   1. check the username, LRN and email are free (same messages as Express)
  //   2. create the Auth user; a trigger creates the pending profile
  //   3. shrink and upload the school ID, then record it on the profile
  //   4. save grade and section to the LRN roster
  // The new account then signs out: it can't log in until a counselor approves.
  // If step 3 or 4 fails, sending the same form again resumes from step 3.
  const register = async (form) => {
    busyRef.current = true
    let signedIn = false
    try {
      const conflict = await rpc('registration_conflict', {
        p_username: form.username,
        p_lrn: form.lrn,
        p_email: form.email,
      })
      if (conflict) return { success: false, message: conflict }

      const { data: signUpData, error: signUpError } = await supabase.auth.signUp({
        email: form.email,
        password: form.password,
        options: {
          data: {
            first_name: form.firstName,
            last_name: form.lastName,
            username: form.username,
            lrn: form.lrn,
            parent_name: form.parentName,
            parent_email: form.parentEmail,
            parent_contact: form.parentContact,
          },
        },
      })

      let session = signUpData?.session || null
      if (signUpError) {
        const alreadyExists = signUpError.code === 'user_already_exists' || /already registered/i.test(signUpError.message || '')
        if (!alreadyExists) {
          return {
            success: false,
            message: /database error/i.test(signUpError.message || '')
              ? 'Unable to create your account. Please check your details and try again.'
              : errorMessage(signUpError, 'Registration failed'),
          }
        }
        // registration_conflict allowed this, so it is the same person's
        // unfinished sign-up: continue it if the password matches.
        const { data: resumed, error: resumeError } = await supabase.auth.signInWithPassword({
          email: form.email,
          password: form.password,
        })
        if (resumeError) return { success: false, message: 'Username, LRN, or email already exists.' }
        session = resumed.session
      }
      if (!session) {
        return {
          success: false,
          message: 'Your account was created, but sign-up could not continue. Please ask the guidance office to check that email confirmation is turned off.',
        }
      }
      signedIn = true

      const proof = await uploadSchoolIdProof(session.user.id, form.schoolIdProof)
      await rpc('record_school_id_proof', {
        p_path: proof.path,
        p_original_name: proof.originalName,
        p_mime: proof.mime,
        p_size: proof.size,
      })
      await rpc('upsert_my_student_record', {
        p_grade_level: form.gradeLevel,
        p_section: form.section,
      })
      return { success: true, message: REGISTERED }
    } catch (error) {
      return {
        success: false,
        message: signedIn
          ? `${errorMessage(error, 'Unable to upload your school ID.')} Your account was created; submit this form again with the same details to finish registering.`
          : errorMessage(error, 'Registration failed'),
      }
    } finally {
      if (signedIn) await supabase.auth.signOut({ scope: 'local' })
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
