import { describe, expect, it } from 'vitest'
import {
  accountStatusLabel,
  canUseSystem,
  formatGradeSection,
  formatProperName,
  normalizeRegistration,
  validateRegistration,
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
