import { describe, expect, it } from 'vitest'
import {
  accountStatusLabel,
  canUseSystem,
  formatGradeSection,
  formatProperName,
  gradeNumber,
  normalizeRegistration,
  validateRegistration,
  validateRevalidation,
} from './rules'

const proof = { type: 'image/png', size: 2000, name: 'id.png' }

const validForm = () => ({
  firstName: 'Maria',
  lastName: 'Dela Cruz',
  username: 'maria.dc',
  password: 'secret123',
  lrn: '109323123456',
  email: 'maria@gmail.com',
  parentName: 'Ana Dela Cruz',
  parentEmail: 'ana@gmail.com',
  parentContact: '09171234567',
  gradeLevel: '8',
  section: 'Sampaguita',
  schoolIdProof: proof,
})

describe('canUseSystem', () => {
  it('lets active, inactive and pending-revalidation students in', () => {
    for (const accountStatus of ['active', 'inactive', 'pending_revalidation']) {
      expect(canUseSystem({ role: 'student', accountStatus })).toBe(true)
    }
  })

  it('keeps pending, rejected, graduated, transferred and archived students out', () => {
    for (const accountStatus of ['pending_approval', 'rejected', 'graduated', 'transferred', 'deleted']) {
      expect(canUseSystem({ role: 'student', accountStatus })).toBe(false)
    }
  })

  it('always lets counselors in and treats a missing status as active', () => {
    expect(canUseSystem({ role: 'guidance_counselor', accountStatus: 'inactive' })).toBe(true)
    expect(canUseSystem({ role: 'student' })).toBe(true)
    expect(canUseSystem(null)).toBe(false)
  })
})

describe('labels and formatting', () => {
  it('labels every account status and falls back to the raw value', () => {
    expect(accountStatusLabel('graduated')).toBe('Graduated')
    expect(accountStatusLabel('pending_revalidation')).toBe('For Revalidation')
    expect(accountStatusLabel('something_new')).toBe('something_new')
    expect(accountStatusLabel(null)).toBe('')
  })

  it('formats grade and section', () => {
    expect(formatGradeSection('9', 'Rizal')).toBe('Grade 9 - Rizal')
    expect(formatGradeSection('9', null)).toBe('Grade 9')
    expect(formatGradeSection(null, 'Rizal')).toBe('Rizal')
    expect(formatGradeSection(null, null)).toBe('N/A')
  })

  it('proper-cases names', () => {
    expect(formatProperName('  maria   dela cruz ')).toBe('Maria Dela Cruz')
    expect(formatProperName("o'neil-smith")).toBe("O'Neil-Smith")
  })
})

describe('validateRegistration', () => {
  it('accepts a complete form', () => {
    expect(validateRegistration(validForm())).toEqual({})
  })

  it('reports each bad field with its own message', () => {
    const errors = validateRegistration({
      ...validForm(),
      firstName: 'M4ria',
      email: 'maria@yahoo.com',
      lrn: '123',
      parentContact: '0917',
      gradeLevel: '11',
      password: 'short',
      schoolIdProof: { type: 'image/gif', size: 10 },
    })
    expect(errors).toEqual({
      firstName: 'Use letters, spaces, hyphens, periods, or apostrophes only.',
      email: 'Enter a valid Gmail address ending in @gmail.com.',
      lrn: 'Enter exactly 12 digits beginning with 109323.',
      parentContact: 'Enter exactly 11 digits beginning with 09.',
      gradeLevel: 'Select a grade level.',
      password: 'Add 3 more characters.',
      schoolIdProof: 'School ID must be a JPG, JPEG, PNG, or PDF file no larger than 10 MB.',
    })
  })

  it('requires every field, including the school ID', () => {
    const errors = validateRegistration({})
    expect(Object.keys(errors).sort()).toEqual([
      'email', 'firstName', 'gradeLevel', 'lastName', 'lrn', 'parentContact',
      'parentEmail', 'parentName', 'password', 'schoolIdProof', 'section', 'username',
    ])
  })

  it('checks confirmPassword only when the form has it', () => {
    expect(validateRegistration({ ...validForm(), confirmPassword: 'other123' }))
      .toEqual({ confirmPassword: 'Passwords do not match.' })
    expect(validateRegistration({ ...validForm(), confirmPassword: 'secret123' })).toEqual({})
  })

  it('rejects files over 10 MB', () => {
    const big = { type: 'application/pdf', size: 10 * 1024 * 1024 + 1 }
    expect(validateRegistration({ ...validForm(), schoolIdProof: big })).toHaveProperty('schoolIdProof')
  })
})

describe('normalizeRegistration', () => {
  it('trims, proper-cases names and lower-cases emails, leaving the password alone', () => {
    const normalized = normalizeRegistration({
      ...validForm(),
      firstName: ' maria ',
      section: 'sampaguita',
      email: ' Maria@Gmail.com ',
      parentEmail: 'ANA@gmail.com',
      username: ' maria.dc ',
      password: ' spaced pass ',
    })
    expect(normalized).toMatchObject({
      firstName: 'Maria',
      section: 'Sampaguita',
      email: 'maria@gmail.com',
      parentEmail: 'ana@gmail.com',
      username: 'maria.dc',
      password: ' spaced pass ',
    })
  })
})

describe('validateRevalidation', () => {
  const form = (overrides = {}) => ({ gradeLevel: '9', section: 'Rizal', proof, ...overrides })
  const normal = { canSubmit: true, expectedNextGrade: '9' }

  it('accepts the expected next grade', () => {
    expect(validateRevalidation(form(), normal)).toEqual({})
  })

  it('checks the fields without a status', () => {
    expect(validateRevalidation(form({ gradeLevel: '', section: '', proof: null }))).toEqual({
      gradeLevel: 'Select your updated grade level.',
      section: 'Please enter your updated section.',
      proof: 'Please upload your school ID or enrollment proof.',
    })
  })

  it('requires the expected grade unless catch-up or manual review is allowed', () => {
    expect(validateRevalidation(form({ gradeLevel: '10' }), normal).gradeLevel)
      .toBe('Please use Grade 9 as your updated grade level.')
    expect(validateRevalidation(form({ gradeLevel: '10' }), { ...normal, catchUpAllowed: true })).toEqual({})
    expect(validateRevalidation(form({ gradeLevel: '10' }), { canSubmit: true, manualGuidanceReview: true })).toEqual({})
  })

  it('reports a status the student cannot submit from', () => {
    expect(validateRevalidation(form(), { canSubmit: false, note: 'Contact guidance.' }).status).toBe('Contact guidance.')
    expect(validateRevalidation(form(), { canSubmit: true }).status).toMatch(/No approved enrollment record/)
  })

  it('rejects a proof of the wrong type or size', () => {
    expect(validateRevalidation(form({ proof: { type: 'image/gif', size: 1 } })).proof).toMatch(/JPG, JPEG, PNG, or PDF/)
    expect(validateRevalidation(form({ proof: { type: 'image/png', size: 11 * 1024 * 1024 } })).proof).toMatch(/10 MB/)
  })
})

describe('gradeNumber', () => {
  it('reads the first number of a grade label', () => {
    expect([gradeNumber('8'), gradeNumber('Grade 10 - Rizal'), gradeNumber(''), gradeNumber(null)]).toEqual([8, 10, null, null])
  })
})
