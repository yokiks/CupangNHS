import { describe, expect, it } from 'vitest'
import { fakeSupabase, fakeStorage } from '../../test/fakeSupabase'
import { AccountValidationError, createAccounts } from './createAccounts'

const profile = (overrides = {}) => ({
  id: 'u1',
  first_name: 'Maria',
  last_name: 'Dela Cruz',
  username: 'maria.dc',
  lrn: '109323123456',
  role: 'student',
  email: 'maria@gmail.com',
  account_status: 'active',
  last_validated_school_year: { id: 'sy1', label: '2026-2027' },
  profile_photo_stored_name: null,
  ...overrides,
})

const registration = (overrides = {}) => ({
  firstName: ' maria ',
  lastName: 'dela cruz',
  username: 'maria.dc',
  password: 'secret123',
  lrn: '109323123456',
  email: 'Maria@gmail.com',
  parentName: 'ana dela cruz',
  parentEmail: 'ana@gmail.com',
  parentContact: '09171234567',
  gradeLevel: '8',
  section: 'sampaguita',
  schoolIdProof: { type: 'image/png', size: 2000, name: 'id.png' },
  ...overrides,
})

// RPCs register() calls, all succeeding unless overridden.
const registerRpcs = (overrides = {}) => ({
  registration_conflict: () => null,
  record_school_id_proof: () => null,
  upsert_my_student_record: () => null,
  ...overrides,
})

describe('loadAccount', () => {
  it('returns null when there is no profile', async () => {
    const accounts = createAccounts({ db: fakeSupabase(), storage: fakeStorage() })
    expect(await accounts.loadAccount('missing')).toBeNull()
  })

  it('takes grade and section from the LRN roster', async () => {
    const db = fakeSupabase({
      tables: {
        profiles: [profile({ profile_photo_stored_name: 'u1/photo.jpg' })],
        student_records: [{ lrn: '109323123456', grade_level: '9', section: 'Rizal' }],
      },
    })
    const account = await createAccounts({ db, storage: fakeStorage() }).loadAccount('u1')
    expect(account).toMatchObject({
      id: 'u1',
      firstName: 'Maria',
      gradeLevel: '9',
      section: 'Rizal',
      lastValidatedSchoolYear: { id: 'sy1', label: '2026-2027' },
      accountStatus: 'active',
      hasPhoto: true,
      profilePhotoPath: 'u1/photo.jpg',
      profilePhotoUrl: 'https://signed.test/profile-photos/u1/photo.jpg',
    })
  })

  it('fills missing grade, section and school year from the latest validation', async () => {
    const db = fakeSupabase({
      tables: {
        profiles: [profile({ last_validated_school_year: null })],
        enrollment_validation_history: [
          { student_id: 'u1', id: 1, validated_at: '2025-06-01', school_year_id: 'old', school_year_label: '2025-2026', grade_level: '7', section: 'Old' },
          { student_id: 'u1', id: 2, validated_at: '2026-06-01', school_year_id: 'sy2', school_year_label: '2026-2027', grade_level: '8', section: 'Mabini' },
        ],
      },
    })
    const account = await createAccounts({ db, storage: fakeStorage() }).loadAccount('u1')
    expect(account).toMatchObject({
      gradeLevel: '8',
      section: 'Mabini',
      lastValidatedSchoolYear: { id: 'sy2', label: '2026-2027' },
      hasPhoto: false,
      profilePhotoUrl: null,
    })
  })

  it('uses the newest validation by date, breaking ties by id', async () => {
    const db = fakeSupabase({
      tables: {
        profiles: [profile({ last_validated_school_year: null })],
        enrollment_validation_history: [
          { student_id: 'u1', id: 9, validated_at: '2025-06-01', school_year_id: 'old', school_year_label: '2025-2026', grade_level: '7', section: 'Old' },
          { student_id: 'u1', id: 3, validated_at: '2026-06-01', school_year_id: 'sy2', school_year_label: '2026-2027', grade_level: '8', section: 'Early' },
          { student_id: 'u1', id: 4, validated_at: '2026-06-01', school_year_id: 'sy2', school_year_label: '2026-2027', grade_level: '8', section: 'Late' },
        ],
      },
    })
    const account = await createAccounts({ db, storage: fakeStorage() }).loadAccount('u1')
    expect(account.section).toBe('Late')
  })

  it('defaults a missing status to active', async () => {
    const db = fakeSupabase({ tables: { profiles: [profile({ role: 'guidance_counselor', lrn: null, account_status: null })] } })
    const account = await createAccounts({ db, storage: fakeStorage() }).loadAccount('u1')
    expect(account.accountStatus).toBe('active')
    expect(account.gradeLevel).toBeNull()
  })
})

describe('register', () => {
  it('rejects an invalid form before touching Supabase', async () => {
    const db = fakeSupabase({ rpc: registerRpcs() })
    const accounts = createAccounts({ db, storage: fakeStorage() })
    const error = await accounts.register(registration({ lrn: '123', email: 'x@yahoo.com' })).catch((e) => e)
    expect(error).toBeInstanceOf(AccountValidationError)
    expect(Object.keys(error.fieldErrors).sort()).toEqual(['email', 'lrn'])
    expect(db.calls).toEqual([])
  })

  it('runs the four steps with normalized values and signs out', async () => {
    const db = fakeSupabase({ rpc: registerRpcs() })
    const storage = fakeStorage()
    await createAccounts({ db, storage }).register(registration())

    expect(db.calls.map((call) => call.name)).toEqual([
      'registration_conflict', 'signUp', 'record_school_id_proof', 'upsert_my_student_record', 'signOut',
    ])
    expect(db.calls[0].params).toEqual({ p_username: 'maria.dc', p_lrn: '109323123456', p_email: 'maria@gmail.com' })
    expect(db.users[0].metadata).toMatchObject({ first_name: 'Maria', last_name: 'Dela Cruz', parent_name: 'Ana Dela Cruz' })
    expect(storage.uploads).toHaveLength(1)
    expect(db.calls[3].params).toEqual({ p_grade_level: '8', p_section: 'Sampaguita' })
    expect(db.session).toBeNull()
  })

  it('stops with the conflict message when the username, LRN or email is taken', async () => {
    const db = fakeSupabase({ rpc: registerRpcs({ registration_conflict: () => 'Username already exists.' }) })
    await expect(createAccounts({ db, storage: fakeStorage() }).register(registration()))
      .rejects.toThrow('Username already exists.')
    expect(db.calls.map((call) => call.name)).toEqual(['registration_conflict'])
  })

  it('resumes an unfinished sign-up when the password matches', async () => {
    const db = fakeSupabase({
      rpc: registerRpcs(),
      users: [{ id: 'u9', email: 'maria@gmail.com', password: 'secret123' }],
    })
    await createAccounts({ db, storage: fakeStorage() }).register(registration())
    expect(db.calls.map((call) => call.name)).toEqual([
      'registration_conflict', 'signUp', 'signInWithPassword', 'record_school_id_proof', 'upsert_my_student_record', 'signOut',
    ])
  })

  it('refuses to resume with a different password', async () => {
    const db = fakeSupabase({
      rpc: registerRpcs(),
      users: [{ id: 'u9', email: 'maria@gmail.com', password: 'another1' }],
    })
    await expect(createAccounts({ db, storage: fakeStorage() }).register(registration()))
      .rejects.toThrow('Username, LRN, or email already exists.')
    expect(db.calls.at(-1).name).toBe('signInWithPassword')
  })

  it('explains how to finish when the upload fails, and still signs out', async () => {
    const db = fakeSupabase({ rpc: registerRpcs() })
    const accounts = createAccounts({ db, storage: fakeStorage({ failUpload: 'The file is too large.' }) })
    await expect(accounts.register(registration()))
      .rejects.toThrow('The file is too large. Your account was created; submit this form again with the same details to finish registering.')
    expect(db.calls.at(-1).name).toBe('signOut')
    expect(db.session).toBeNull()
  })

  it('turns a database trigger failure into a plain message', async () => {
    const db = fakeSupabase({ rpc: registerRpcs() })
    db.auth.signUp = async () => ({ data: {}, error: { message: 'Database error saving new user' } })
    await expect(createAccounts({ db, storage: fakeStorage() }).register(registration()))
      .rejects.toThrow('Unable to create your account. Please check your details and try again.')
  })
})

const signedIn = { user: { id: 'u1', email: 'maria@gmail.com' } }
const proofFile = { type: 'image/png', size: 2000, name: 'id.png' }

describe('getRevalidationStatus', () => {
  it('returns the summary from the database', async () => {
    const summary = { canSubmit: true, expectedNextGrade: '9' }
    const db = fakeSupabase({ rpc: { get_revalidation_summary: () => summary } })
    expect(await createAccounts({ db, storage: fakeStorage() }).getRevalidationStatus()).toEqual(summary)
  })

  it('passes the database message through', async () => {
    const db = fakeSupabase({ rpc: { get_revalidation_summary: () => { throw new Error('Only students can revalidate.') } } })
    await expect(createAccounts({ db, storage: fakeStorage() }).getRevalidationStatus())
      .rejects.toThrow('Only students can revalidate.')
  })
})

describe('submitRevalidation', () => {
  it('rejects a form with missing fields before uploading', async () => {
    const db = fakeSupabase({ session: signedIn })
    const storage = fakeStorage()
    const error = await createAccounts({ db, storage })
      .submitRevalidation({ gradeLevel: '9', section: ' ', proof: null })
      .catch((e) => e)
    expect(error).toBeInstanceOf(AccountValidationError)
    expect(Object.keys(error.fieldErrors).sort()).toEqual(['proof', 'section'])
    expect(storage.uploads).toEqual([])
    expect(db.calls).toEqual([])
  })

  it('uploads the proof into the student folder and files the request', async () => {
    const request = { gradeLevel: '9', section: 'Rizal' }
    const db = fakeSupabase({
      session: signedIn,
      rpc: { submit_revalidation: () => ({ request, message: 'Submitted.' }) },
    })
    const storage = fakeStorage()
    const result = await createAccounts({ db, storage })
      .submitRevalidation({ gradeLevel: '9', section: ' rizal ', proof: proofFile })
    expect(result).toEqual({ request, message: 'Submitted.' })
    expect(storage.uploads[0].path).toBe('u1/school-id.png')
    expect(db.calls[0].params).toEqual({
      p_grade_level: '9',
      p_section: 'Rizal',
      p_path: 'u1/school-id.png',
      p_original_name: 'id.png',
      p_mime: 'image/png',
      p_size: 2000,
    })
  })

  it('asks the student to sign in again when the session is gone', async () => {
    const db = fakeSupabase()
    await expect(createAccounts({ db, storage: fakeStorage() })
      .submitRevalidation({ gradeLevel: '9', section: 'Rizal', proof: proofFile }))
      .rejects.toThrow('Your session has ended. Please sign in again.')
  })
})

describe('profile photo', () => {
  const photoDb = (storedName = 'u1/old.jpg') => fakeSupabase({
    session: signedIn,
    tables: { profiles: [profile({ profile_photo_stored_name: storedName })] },
  })

  it('setProfilePhoto uploads, points the profile at it, deletes the old file and returns the Account', async () => {
    const db = photoDb()
    const storage = fakeStorage()
    const account = await createAccounts({ db, storage }).setProfilePhoto({ size: 1234 })
    expect(db.calls.find((call) => call.type === 'update').params).toEqual({
      profile_photo_original_name: 'profile-photo.jpg',
      profile_photo_stored_name: 'u1/profile-1.jpg',
      profile_photo_mime: 'image/jpeg',
      profile_photo_size: 1234,
    })
    expect(storage.removed).toEqual(['profile-photos/u1/old.jpg'])
    expect(account).toMatchObject({
      id: 'u1',
      hasPhoto: true,
      profilePhotoPath: 'u1/profile-1.jpg',
      profilePhotoUrl: 'https://signed.test/profile-photos/u1/profile-1.jpg',
    })
  })

  it('setProfilePhoto keeps the profile unchanged when the upload fails', async () => {
    const db = photoDb()
    await expect(createAccounts({ db, storage: fakeStorage({ failUpload: 'Storage is full.' }) }).setProfilePhoto({ size: 1 }))
      .rejects.toThrow('Storage is full.')
    expect(db.tables.profiles[0].profile_photo_stored_name).toBe('u1/old.jpg')
  })

  it('removeProfilePhoto clears the photo columns, deletes the file and returns the Account', async () => {
    const db = photoDb()
    const storage = fakeStorage()
    const account = await createAccounts({ db, storage }).removeProfilePhoto()
    expect(db.tables.profiles[0]).toMatchObject({
      profile_photo_original_name: null,
      profile_photo_stored_name: null,
      profile_photo_mime: null,
      profile_photo_size: null,
    })
    expect(storage.removed).toEqual(['profile-photos/u1/old.jpg'])
    expect(account).toMatchObject({ hasPhoto: false, profilePhotoUrl: null })
  })

  it('removeProfilePhoto with no photo deletes nothing', async () => {
    const storage = fakeStorage()
    await createAccounts({ db: photoDb(null), storage }).removeProfilePhoto()
    expect(storage.removed).toEqual([])
  })
})

describe('counselor: registrations', () => {
  const pending = (id, lrn, created) => profile({ id, lrn, account_status: 'pending_approval', created_at: created, school_id_proof_original_name: 'id.png', school_id_proof_stored_name: `${id}/id.png` })

  it('lists pending sign-ups newest first with the grade and section from the roster', async () => {
    const db = fakeSupabase({
      tables: {
        profiles: [pending('a', '109323000001', '2026-01-01'), pending('b', '109323000002', '2026-02-01'), profile({ id: 'c' })],
        student_records: [{ lrn: '109323000001', grade_level: '8', section: 'Rizal' }],
      },
    })
    const list = await createAccounts({ db, storage: fakeStorage() }).listPendingRegistrations()
    expect(list.map((a) => [a.id, a.gradeLevel, a.section, a.schoolIdProofPath])).toEqual([
      ['b', null, null, 'b/id.png'],
      ['a', '8', 'Rizal', 'a/id.png'],
    ])
    expect(list[0].accountStatus).toBe('pending_approval')
  })

  it('approves and rejects through a decision', async () => {
    const db = fakeSupabase({ rpc: { approve_registration: () => ({ message: 'ok' }), reject_registration: () => ({ message: 'no' }) } })
    const accounts = createAccounts({ db, storage: fakeStorage() })
    await accounts.reviewRegistration('a', { type: 'approve' })
    await accounts.reviewRegistration('b', { type: 'reject', reason: ' Blurry ID ' })
    expect(db.calls.map((c) => [c.name, c.params])).toEqual([
      ['approve_registration', { p_student_id: 'a' }],
      ['reject_registration', { p_student_id: 'b', p_reason: 'Blurry ID' }],
    ])
  })

  it('requires a reason to reject a registration', async () => {
    const db = fakeSupabase()
    const accounts = createAccounts({ db, storage: fakeStorage() })
    await expect(accounts.reviewRegistration('a', { type: 'reject', reason: '  ' })).rejects.toThrow('Reason for rejection is required.')
    await expect(accounts.reviewRegistration('a', { type: 'maybe' })).rejects.toThrow('Choose whether to approve or reject.')
    expect(db.calls).toEqual([])
  })
})

describe('counselor: revalidation', () => {
  it('lists requests from the database function', async () => {
    const rows = [{ id: 1, reviewType: 'catch_up' }]
    const db = fakeSupabase({ rpc: { list_revalidation_requests: () => rows } })
    expect(await createAccounts({ db, storage: fakeStorage() }).listRevalidationRequests()).toEqual(rows)
  })

  it('rejects with or without a reason', async () => {
    const db = fakeSupabase({ rpc: { reject_revalidation: () => ({}), approve_revalidation: () => ({}) } })
    const accounts = createAccounts({ db, storage: fakeStorage() })
    await accounts.reviewRevalidation(1, { type: 'reject' })
    await accounts.reviewRevalidation(2, { type: 'reject', reason: 'Wrong section' })
    await accounts.reviewRevalidation(3, { type: 'approve' })
    expect(db.calls.map((c) => [c.name, c.params])).toEqual([
      ['reject_revalidation', { p_request_id: 1, p_reason: null }],
      ['reject_revalidation', { p_request_id: 2, p_reason: 'Wrong section' }],
      ['approve_revalidation', { p_request_id: 3 }],
    ])
  })

  it('passes database refusals through as the message', async () => {
    const db = fakeSupabase({ rpc: { approve_revalidation: () => { throw new Error('Pending revalidation request not found.') } } })
    await expect(createAccounts({ db, storage: fakeStorage() }).reviewRevalidation(9, { type: 'approve' }))
      .rejects.toThrow('Pending revalidation request not found.')
  })
})

describe('counselor: student accounts', () => {
  const students = [
    profile({ id: 'a', account_status: 'active', created_at: '1', profile_photo_stored_name: 'a/p.jpg' }),
    profile({ id: 'b', account_status: 'pending_revalidation', created_at: '2' }),
    profile({ id: 'c', account_status: 'deleted', created_at: '3' }),
    profile({ id: 'd', account_status: 'pending_approval', created_at: '4' }),
    profile({ id: 'e', account_status: 'rejected', created_at: '5' }),
    profile({ id: 'f', role: 'guidance_counselor', created_at: '6' }),
  ]

  it('"all" leaves out archived, pending and rejected accounts', async () => {
    const db = fakeSupabase({ tables: { profiles: students } })
    const list = await createAccounts({ db, storage: fakeStorage() }).listStudentAccounts()
    expect(list.map((a) => a.id)).toEqual(['b', 'a'])
  })

  it('filters by one status', async () => {
    const db = fakeSupabase({ tables: { profiles: students } })
    const list = await createAccounts({ db, storage: fakeStorage() }).listStudentAccounts({ status: 'deleted' })
    expect(list.map((a) => a.id)).toEqual(['c'])
  })

  it('signs a photo only when asked', async () => {
    const db = fakeSupabase({ tables: { profiles: students } })
    const accounts = createAccounts({ db, storage: fakeStorage() })
    const [b, a] = await accounts.listStudentAccounts()
    expect(a.profilePhotoUrl).toBeNull()
    expect(await accounts.photoUrl(a)).toBe('https://signed.test/profile-photos/a/p.jpg')
    expect(await accounts.photoUrl(b)).toBeNull()
  })

  it('status changes call the database functions', async () => {
    const db = fakeSupabase({ rpc: { set_student_account_status: () => ({}), mark_student_graduated: () => ({}), allow_revalidation_submission: () => ({}) } })
    const accounts = createAccounts({ db, storage: fakeStorage() })
    await accounts.setAccountStatus('a', 'inactive')
    await accounts.setAccountStatus('a', 'deleted', ' Duplicate ')
    await accounts.markGraduated('a')
    await accounts.allowRevalidation('a')
    expect(db.calls.map((c) => [c.name, c.params])).toEqual([
      ['set_student_account_status', { p_student_id: 'a', p_status: 'inactive' }],
      ['set_student_account_status', { p_student_id: 'a', p_status: 'deleted', p_reason: 'Duplicate' }],
      ['mark_student_graduated', { p_student_id: 'a' }],
      ['allow_revalidation_submission', { p_student_id: 'a' }],
    ])
  })
})

describe('counselor: student profile and history', () => {
  it('getStudentProfile signs the photo', async () => {
    const db = fakeSupabase({ rpc: { get_student_profile: ({ p_student_id }) => ({ student: { id: p_student_id, firstName: 'Ana', profilePhotoPath: 'a/p.jpg' }, stats: {} }) } })
    const result = await createAccounts({ db, storage: fakeStorage() }).getStudentProfile('a')
    expect(result.student).toEqual({ id: 'a', firstName: 'Ana', profilePhotoPath: 'a/p.jpg', hasPhoto: true, profilePhotoUrl: 'https://signed.test/profile-photos/a/p.jpg' })
  })

  it('getValidationHistory returns newest first with the approver', async () => {
    const db = fakeSupabase({
      tables: {
        enrollment_validation_history: [
          { id: 1, student_id: 'a', validated_at: '2025', school_year_id: 1, school_year_label: '2025-2026', grade_level: '7', section: 'X', approver: { id: 'c', first_name: 'Gia', last_name: 'Lim' } },
          { id: 2, student_id: 'a', validated_at: '2026', school_year_id: null, grade_level: '8', section: 'Y', approver: null },
          { id: 3, student_id: 'b', validated_at: '2026', grade_level: '9', section: 'Z' },
        ],
      },
    })
    const history = await createAccounts({ db, storage: fakeStorage() }).getValidationHistory('a')
    expect(history.map((h) => [h.id, h.schoolYear?.label ?? null, h.approvedBy.firstName])).toEqual([[2, null, ''], [1, '2025-2026', 'Gia']])
  })
})
