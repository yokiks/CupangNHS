// Account and enrollment rules: pure functions, no Supabase. Used by the
// accounts module and by screens that show or check account data.

// Same rule as can_use_system() in the database: these statuses may sign in;
// counselors always may.
const SESSION_STATUSES = new Set(['active', 'pending_revalidation', 'inactive'])

export const canUseSystem = (account) =>
  Boolean(account) && (account.role === 'guidance_counselor' || SESSION_STATUSES.has(account.accountStatus || 'active'))

// Labels for profiles.account_status, as counselors see them.
export const ACCOUNT_STATUS_LABELS = {
  active: 'Active',
  pending_approval: 'Pending Approval',
  pending_revalidation: 'For Revalidation',
  inactive: 'Inactive',
  graduated: 'Graduated',
  transferred: 'Transferred',
  rejected: 'Rejected Registration',
  deleted: 'Archived',
}

export const accountStatusLabel = (status) => ACCOUNT_STATUS_LABELS[status] || status || ''

// First number in a grade label: '8', 'Grade 8' and 'Grade 8 - Rizal' all
// give 8; null when there is none. Same as _grade_number() in the database.
export const gradeNumber = (grade) => {
  const match = String(grade ?? '').match(/\d{1,2}/)
  return match ? Number.parseInt(match[0], 10) : null
}

export const formatGradeSection = (gradeLevel, section) => {
  if (gradeLevel && section) return `Grade ${gradeLevel} - ${section}`
  if (gradeLevel) return `Grade ${gradeLevel}`
  return section || 'N/A'
}

// "  maria   dela cruz " -> "Maria Dela Cruz"
export const formatProperName = (value) => String(value ?? '')
  .trim()
  .replace(/\s+/g, ' ')
  .toLocaleLowerCase()
  .replace(/(^|[\s'’-])(\p{L})/gu, (_, separator, letter) => `${separator}${letter.toLocaleUpperCase()}`)

const NAME_PATTERN = /^(?=.{1,100}$)\p{L}+(?:['’-]\p{L}+)*(?:\.(?=\s|$))?(?: \p{L}+(?:['’-]\p{L}+)*(?:\.(?=\s|$))?)*$/u
const GMAIL_PATTERN = /^(?=.{1,64}@)(?![^@]*\.\.)[a-z0-9](?:[a-z0-9.]{0,62}[a-z0-9])?(?:\+[a-z0-9._-]+)?@gmail\.com$/i
const SECTION_PATTERN = /^(?=.{1,50}$)\p{L}+(?:[ .'-]\p{L}+)*$/u
const LRN_PATTERN = /^109323\d{6}$/
const CONTACT_PATTERN = /^09\d{9}$/
const GRADE_PATTERN = /^(7|8|9|10)$/
const MIN_PASSWORD = 8

export const MAX_PROOF_SIZE = 10 * 1024 * 1024
export const PROOF_TYPES = ['image/jpeg', 'image/png', 'application/pdf']

const text = (value) => (typeof value === 'string' ? value.trim() : '')

// The registration form as register() stores it: names proper-cased, emails
// lower-cased, everything trimmed. The password is left exactly as typed.
export const normalizeRegistration = (form) => ({
  ...form,
  firstName: formatProperName(form.firstName),
  lastName: formatProperName(form.lastName),
  username: text(form.username),
  lrn: text(form.lrn),
  email: text(form.email).toLowerCase(),
  gradeLevel: text(String(form.gradeLevel ?? '')),
  section: formatProperName(form.section),
  parentName: formatProperName(form.parentName),
  parentEmail: text(form.parentEmail).toLowerCase(),
  parentContact: text(form.parentContact),
})

const nameError = (value, required) => {
  if (!text(value)) return required
  return NAME_PATTERN.test(formatProperName(value)) ? '' : 'Use letters, spaces, hyphens, periods, or apostrophes only.'
}

const passwordError = (value) => {
  if (!value) return 'Password is required.'
  const missing = MIN_PASSWORD - value.length
  return missing > 0 ? `Add ${missing} more character${missing === 1 ? '' : 's'}.` : ''
}

const proofError = (file, required = 'School ID is required.') => {
  if (!file) return required
  if (!PROOF_TYPES.includes(file.type) || file.size > MAX_PROOF_SIZE) {
    return 'School ID must be a JPG, JPEG, PNG, or PDF file no larger than 10 MB.'
  }
  return ''
}

// One check per field. confirmPassword is only checked when the form has it.
const FIELD_CHECKS = {
  firstName: (form) => nameError(form.firstName, 'This name is required.'),
  lastName: (form) => nameError(form.lastName, 'This name is required.'),
  email: (form) => {
    if (!text(form.email)) return 'Student email is required.'
    return GMAIL_PATTERN.test(text(form.email)) ? '' : 'Enter a valid Gmail address ending in @gmail.com.'
  },
  gradeLevel: (form) => (GRADE_PATTERN.test(text(String(form.gradeLevel ?? ''))) ? '' : 'Select a grade level.'),
  section: (form) => {
    if (!text(form.section)) return 'Section is required.'
    return SECTION_PATTERN.test(formatProperName(form.section)) ? '' : 'Enter a valid section name using letters and name punctuation.'
  },
  lrn: (form) => {
    if (!text(form.lrn)) return 'LRN is required.'
    return LRN_PATTERN.test(text(form.lrn)) ? '' : 'Enter exactly 12 digits beginning with 109323.'
  },
  parentName: (form) => nameError(form.parentName, 'Parent/guardian name is required.'),
  parentEmail: (form) => {
    if (!text(form.parentEmail)) return 'Parent/guardian email is required.'
    return GMAIL_PATTERN.test(text(form.parentEmail)) ? '' : 'Enter a valid Gmail address'
  },
  parentContact: (form) => {
    if (!text(form.parentContact)) return 'Parent contact is required.'
    return CONTACT_PATTERN.test(text(form.parentContact)) ? '' : 'Enter exactly 11 digits beginning with 09.'
  },
  username: (form) => (text(form.username) ? '' : 'Username is required.'),
  password: (form) => passwordError(form.password),
  confirmPassword: (form) => {
    if (!('confirmPassword' in form)) return ''
    if (!form.confirmPassword) return 'Please confirm your password.'
    return form.confirmPassword === form.password ? '' : 'Passwords do not match.'
  },
  schoolIdProof: (form) => proofError(form.schoolIdProof),
}

// Returns { field: message } for every field that fails; {} when the form is valid.
export const validateRegistration = (form) => Object.fromEntries(
  Object.entries(FIELD_CHECKS)
    .map(([field, check]) => [field, check(form)])
    .filter(([, message]) => message)
)

// The revalidation form: { gradeLevel, section, proof }. status is the
// student's revalidation status from getRevalidationStatus(); without it only
// the fields are checked (the database checks the grade again on submit).
// Returns { field: message }, with field 'status' when the student can't
// submit at all; {} when the form is valid.
export const validateRevalidation = (form, status) => {
  const errors = {}
  if (status) {
    const knowsGrade = status.manualGuidanceReview || status.expectedNextGrade
    if (!status.canSubmit || !knowsGrade) {
      errors.status = status.note || 'No approved enrollment record was found. Please contact the guidance office before submitting.'
    } else if (
      !status.manualGuidanceReview
      && !status.catchUpAllowed
      && text(String(form.gradeLevel ?? '')) !== String(status.expectedNextGrade)
    ) {
      errors.gradeLevel = `Please use Grade ${status.expectedNextGrade} as your updated grade level.`
    }
  }
  if (!errors.gradeLevel && !text(String(form.gradeLevel ?? ''))) {
    errors.gradeLevel = 'Select your updated grade level.'
  }
  const section = FIELD_CHECKS.section(form)
  if (section) errors.section = section === 'Section is required.' ? 'Please enter your updated section.' : section
  const proof = proofError(form.proof, 'Please upload your school ID or enrollment proof.')
  if (proof) errors.proof = proof
  return errors
}
