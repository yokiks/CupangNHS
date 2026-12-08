// The account & enrollment module. See
// docs/architecture/2026-12-08-account-enrollment-module.md.
//
// createAccounts({ db, storage }) takes its dependencies so tests can pass
// fakes; the app imports the ready-made instance from ./index.js.
//   db       a Supabase client (from, rpc, auth)
//   storage  { uploadSchoolIdProof(userId, file), uploadProfilePhoto(userId, blob),
//              removeFile(bucket, path), signedUrl(bucket, path) }
//
// Functions throw an Error whose message can be shown to the user.
import { formatProperName, normalizeRegistration, validateRegistration, validateRevalidation } from './rules'

// Thrown by register() and submitRevalidation() when the form fails
// validation; fieldErrors is the { field: message } map from the rules file.
export class AccountValidationError extends Error {
  constructor(fieldErrors) {
    super('Please correct the highlighted fields before continuing.')
    this.name = 'AccountValidationError'
    this.fieldErrors = fieldErrors
  }
}

const userError = (error, fallback) => {
  const wrapped = new Error(error?.message || fallback)
  wrapped.cause = error
  return wrapped
}

// The one Account shape every function returns.
const toAccount = (profile, { gradeLevel = null, section = null, schoolYear = null, photoUrl = null } = {}) => ({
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
  hasPhoto: Boolean(profile.profile_photo_stored_name),
  profilePhotoPath: profile.profile_photo_stored_name || null,
  profilePhotoUrl: photoUrl,
})

export const createAccounts = ({ db, storage }) => {
  const rpc = async (name, params) => {
    const { data, error } = await db.rpc(name, params)
    if (error) throw error
    return data
  }

  // The signed-in user's account, with grade and section from the LRN roster
  // and, for students missing any of them, from their latest validation.
  // Returns null when there is no profile. The photo URL is signed.
  const loadAccount = async (userId) => {
    const { data: profile, error } = await db
      .from('profiles')
      .select('*, last_validated_school_year:school_years!last_validated_school_year_id(id, label)')
      .eq('id', userId)
      .maybeSingle()
    if (error) throw userError(error, 'Unable to load your account.')
    if (!profile) return null

    let gradeLevel = null
    let section = null
    let schoolYear = profile.last_validated_school_year || null

    if (profile.lrn) {
      const { data: roster } = await db
        .from('student_records')
        .select('grade_level, section')
        .eq('lrn', profile.lrn)
        .maybeSingle()
      gradeLevel = roster?.grade_level || null
      section = roster?.section || null
    }

    if (profile.role === 'student' && !(gradeLevel && section && schoolYear?.label)) {
      const { data: history } = await db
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

    const photoUrl = await storage.signedUrl('profile-photos', profile.profile_photo_stored_name)
    return toAccount(profile, { gradeLevel, section, schoolYear, photoUrl })
  }

  // Student sign-up, in four steps:
  //   1. check the username, LRN and email are free
  //   2. create the Auth user; a database trigger creates the pending profile
  //   3. shrink and upload the school ID, then record it on the profile
  //   4. save grade and section to the LRN roster
  // The new account is then signed out: it can't log in until a counselor
  // approves it. If step 3 or 4 fails, sending the same form again resumes
  // from step 3.
  const register = async (input) => {
    const fieldErrors = validateRegistration(input)
    if (Object.keys(fieldErrors).length) throw new AccountValidationError(fieldErrors)
    const form = normalizeRegistration(input)

    let signedIn = false
    try {
      let conflict
      try {
        conflict = await rpc('registration_conflict', {
          p_username: form.username,
          p_lrn: form.lrn,
          p_email: form.email,
        })
      } catch (error) {
        throw userError(error, 'Registration failed')
      }
      if (conflict) throw new Error(conflict)

      const { data: signUpData, error: signUpError } = await db.auth.signUp({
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
          if (/database error/i.test(signUpError.message || '')) {
            throw new Error('Unable to create your account. Please check your details and try again.')
          }
          throw userError(signUpError, 'Registration failed')
        }
        // registration_conflict allowed this, so it is the same person's
        // unfinished sign-up: continue it if the password matches.
        const { data: resumed, error: resumeError } = await db.auth.signInWithPassword({
          email: form.email,
          password: form.password,
        })
        if (resumeError) throw new Error('Username, LRN, or email already exists.')
        session = resumed.session
      }
      if (!session) {
        throw new Error('Your account was created, but sign-up could not continue. Please ask the guidance office to check that email confirmation is turned off.')
      }
      signedIn = true

      try {
        const proof = await storage.uploadSchoolIdProof(session.user.id, form.schoolIdProof)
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
      } catch (error) {
        const reason = error?.message || 'Unable to upload your school ID.'
        throw new Error(`${reason} Your account was created; submit this form again with the same details to finish registering.`, { cause: error })
      }
    } finally {
      if (signedIn) await db.auth.signOut({ scope: 'local' })
    }
  }

  // The signed-in user's id, or an error asking them to sign in again.
  const currentUserId = async () => {
    const { data } = await db.auth.getSession()
    const id = data?.session?.user?.id
    if (!id) throw new Error('Your session has ended. Please sign in again.')
    return id
  }

  // What the signed-in student needs to revalidate: the previous enrollment,
  // the active school year, the expected next grade and whether they may
  // pick another grade (catch-up or a counselor-enabled manual review).
  const getRevalidationStatus = async () => {
    try {
      return await rpc('get_revalidation_summary')
    } catch (error) {
      throw userError(error, 'Unable to load your enrollment summary.')
    }
  }

  // form: { gradeLevel, section, proof }. Uploads the proof and files the
  // request. Returns { request, message } from the database.
  const submitRevalidation = async (form) => {
    const fieldErrors = validateRevalidation(form)
    if (Object.keys(fieldErrors).length) throw new AccountValidationError(fieldErrors)
    try {
      const userId = await currentUserId()
      const proof = await storage.uploadSchoolIdProof(userId, form.proof)
      const result = await rpc('submit_revalidation', {
        p_grade_level: String(form.gradeLevel).trim(),
        p_section: formatProperName(form.section),
        p_path: proof.path,
        p_original_name: proof.originalName,
        p_mime: proof.mime,
        p_size: proof.size,
      })
      return {
        request: result?.request || null,
        message: result?.message || 'Your revalidation request was submitted. Please wait for approval.',
      }
    } catch (error) {
      throw userError(error, 'Unable to submit revalidation documents.')
    }
  }

  const PHOTO_COLUMNS = ['profile_photo_original_name', 'profile_photo_stored_name', 'profile_photo_mime', 'profile_photo_size']

  // Points the profile at a new photo (or none) and deletes the old file.
  // Returns the reloaded Account.
  const replaceProfilePhoto = async (userId, photo) => {
    const { data: before } = await db.from('profiles').select('profile_photo_stored_name').eq('id', userId).maybeSingle()
    const oldPath = before?.profile_photo_stored_name
    const values = photo
      ? { profile_photo_original_name: photo.originalName, profile_photo_stored_name: photo.path, profile_photo_mime: photo.mime, profile_photo_size: photo.size }
      : Object.fromEntries(PHOTO_COLUMNS.map((column) => [column, null]))
    const { error } = await db.from('profiles').update(values).eq('id', userId)
    if (error) throw error
    if (oldPath && oldPath !== photo?.path) {
      // The profile no longer points at it; a leftover file only costs space.
      await storage.removeFile('profile-photos', oldPath).catch(() => {})
    }
    return loadAccount(userId)
  }

  // file: the cropped photo as a JPEG blob. Returns the updated Account.
  const setProfilePhoto = async (file) => {
    if (!file) throw new Error('Choose a photo to upload.')
    try {
      const userId = await currentUserId()
      const photo = await storage.uploadProfilePhoto(userId, file)
      return await replaceProfilePhoto(userId, photo)
    } catch (error) {
      throw userError(error, 'Unable to upload profile photo.')
    }
  }

  // Returns the updated Account.
  const removeProfilePhoto = async () => {
    try {
      return await replaceProfilePhoto(await currentUserId(), null)
    } catch (error) {
      throw userError(error, 'Unable to remove profile photo.')
    }
  }

  // ---------------------------------------------------------------------------
  // Counselor side
  // ---------------------------------------------------------------------------
  const STUDENT_COLUMNS = 'id, first_name, last_name, username, lrn, role, email, parent_name, parent_email, parent_contact, account_status, rejection_reason, profile_photo_stored_name, school_id_proof_original_name, school_id_proof_stored_name, created_at, updated_at'

  // Grade and section for a list of LRNs, as { [lrn]: { grade_level, section } }.
  // profiles.lrn has no foreign key to student_records, so the join is done here.
  const rosterByLrn = async (lrns) => {
    const wanted = [...new Set(lrns.filter(Boolean))]
    if (!wanted.length) return {}
    const { data, error } = await db.from('student_records').select('lrn, grade_level, section').in('lrn', wanted)
    if (error) throw error
    return Object.fromEntries(data.map((row) => [row.lrn, row]))
  }

  // An Account for a counselor list, plus the registration fields lists show.
  const toListedAccount = (row, roster = {}) => ({
    ...toAccount(row, { gradeLevel: roster.grade_level || null, section: roster.section || null }),
    schoolIdProofName: row.school_id_proof_original_name || null,
    schoolIdProofPath: row.school_id_proof_stored_name || null,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  })

  // Sign-ups waiting for a counselor, newest first, with the grade and
  // section the student entered.
  const listPendingRegistrations = async () => {
    try {
      const { data, error } = await db.from('profiles').select(STUDENT_COLUMNS)
        .eq('role', 'student').eq('account_status', 'pending_approval')
        .order('created_at', { ascending: false })
      if (error) throw error
      const roster = await rosterByLrn(data.map((row) => row.lrn))
      return data.map((row) => toListedAccount(row, roster[row.lrn]))
    } catch (error) {
      throw userError(error, 'Unable to load registrations. Please try again.')
    }
  }

  // decision: { type: 'approve' } | { type: 'reject', reason }. reasonRequired
  // says whether a rejection needs a reason. Returns the trimmed reason.
  const checkDecision = (decision, { reasonRequired }) => {
    if (decision?.type === 'approve') return null
    if (decision?.type !== 'reject') throw new Error('Choose whether to approve or reject.')
    const reason = typeof decision.reason === 'string' ? decision.reason.trim() : ''
    if (reasonRequired && !reason) throw new Error('Reason for rejection is required.')
    return reason || null
  }

  const reviewRegistration = async (studentId, decision) => {
    const reason = checkDecision(decision, { reasonRequired: true })
    try {
      return decision.type === 'approve'
        ? await rpc('approve_registration', { p_student_id: studentId })
        : await rpc('reject_registration', { p_student_id: studentId, p_reason: reason })
    } catch (error) {
      throw userError(error, 'Unable to review this registration.')
    }
  }

  // Pending revalidation requests, newest first. The database works out the
  // previous enrollment and the review type ('standard', 'catch_up' or
  // 'guidance_manual'); see list_revalidation_requests().
  const listRevalidationRequests = async () => {
    try {
      return (await rpc('list_revalidation_requests')) || []
    } catch (error) {
      throw userError(error, 'Submitted revalidation requests are temporarily unavailable.')
    }
  }

  // The reason is optional when rejecting a revalidation.
  const reviewRevalidation = async (requestId, decision) => {
    const reason = checkDecision(decision, { reasonRequired: false })
    try {
      return decision.type === 'approve'
        ? await rpc('approve_revalidation', { p_request_id: requestId })
        : await rpc('reject_revalidation', { p_request_id: requestId, p_reason: reason })
    } catch (error) {
      throw userError(error, 'Unable to review this revalidation request.')
    }
  }

  // Student accounts, newest first. status 'all' (the default) leaves out
  // archived, pending and rejected accounts. Photos are not signed: ask
  // photoUrl(account) for the ones on screen.
  const listStudentAccounts = async ({ status = 'all' } = {}) => {
    try {
      let query = db.from('profiles').select(STUDENT_COLUMNS)
        .eq('role', 'student')
        .order('created_at', { ascending: false })
      query = status && status !== 'all'
        ? query.eq('account_status', status)
        : query.not('account_status', 'in', '(deleted,pending_approval,rejected)')
      const { data, error } = await query
      if (error) throw error
      return data.map((row) => toListedAccount(row))
    } catch (error) {
      throw userError(error, 'Unable to load student accounts. Please try again.')
    }
  }

  // A short-lived link to an account's photo, or null.
  const photoUrl = async (account) => (account?.profilePhotoPath
    ? storage.signedUrl('profile-photos', account.profilePhotoPath)
    : null)

  // reason is required when archiving (status 'deleted').
  const setAccountStatus = async (studentId, status, reason) => {
    const params = { p_student_id: studentId, p_status: status }
    if (reason !== undefined) params.p_reason = typeof reason === 'string' ? reason.trim() : reason
    try {
      return await rpc('set_student_account_status', params)
    } catch (error) {
      throw userError(error, 'Unable to update the account status.')
    }
  }

  const markGraduated = async (studentId) => {
    try {
      return await rpc('mark_student_graduated', { p_student_id: studentId })
    } catch (error) {
      throw userError(error, 'Unable to mark student as graduated.')
    }
  }

  // Lets a student whose next grade can't be worked out submit anyway.
  const allowRevalidation = async (studentId) => {
    try {
      return await rpc('allow_revalidation_submission', { p_student_id: studentId })
    } catch (error) {
      throw userError(error, 'Unable to enable revalidation submission.')
    }
  }

  // The counselor's student page: the student (with a signed photo link),
  // stats, and reported and involved concerns.
  const getStudentProfile = async (studentId) => {
    let profile
    try {
      profile = await rpc('get_student_profile', { p_student_id: studentId })
    } catch (error) {
      throw userError(error, 'Failed to load student profile.')
    }
    const { profilePhotoPath, ...student } = profile.student
    const profilePhotoUrl = await storage.signedUrl('profile-photos', profilePhotoPath)
    return { ...profile, student: { ...student, profilePhotoPath: profilePhotoPath || null, hasPhoto: Boolean(profilePhotoPath), profilePhotoUrl } }
  }

  // Approved enrollments of a student, newest first.
  const getValidationHistory = async (studentId) => {
    const { data, error } = await db.from('enrollment_validation_history')
      .select('id, school_year_id, school_year_label, grade_level, section, school_id_proof_original_name, school_id_proof_stored_name, validated_at, approver:profiles!approved_by_id(id, first_name, last_name)')
      .eq('student_id', studentId)
      .order('validated_at', { ascending: false })
      .order('id', { ascending: false })
    if (error) throw userError(error, 'Unable to load enrollment validation history.')
    return data.map((row) => ({
      id: row.id,
      schoolYear: row.school_year_id ? { id: row.school_year_id, label: row.school_year_label } : null,
      gradeLevel: row.grade_level,
      section: row.section,
      schoolIdProofName: row.school_id_proof_original_name,
      schoolIdProofPath: row.school_id_proof_stored_name,
      validatedAt: row.validated_at,
      approvedBy: {
        id: row.approver?.id,
        firstName: row.approver?.first_name || '',
        lastName: row.approver?.last_name || '',
      },
    }))
  }

  return {
    listPendingRegistrations,
    reviewRegistration,
    listRevalidationRequests,
    reviewRevalidation,
    listStudentAccounts,
    photoUrl,
    setAccountStatus,
    markGraduated,
    allowRevalidation,
    getStudentProfile,
    getValidationHistory,
    loadAccount,
    register,
    getRevalidationStatus,
    submitRevalidation,
    validateRevalidation,
    setProfilePhoto,
    removeProfilePhoto,
  }
}
