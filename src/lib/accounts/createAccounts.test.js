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
