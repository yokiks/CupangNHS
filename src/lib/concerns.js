import { supabase, rpc } from './supabase'
import { shrinkImage, uploadConcernAttachment, signedUrl, MAX_UPLOAD_SIZE } from './storage'

// Student concern features on Supabase (slice 3). The database functions live
// in supabase/migrations/20261208000700_student_concerns.sql.

// Same rules as the Express upload (server/routes/concernRoutes.js).
const CONCERN_FILE_TYPES = {
  '.jpg': ['image/jpeg'],
  '.jpeg': ['image/jpeg'],
  '.png': ['image/png'],
  '.pdf': ['application/pdf'],
  '.doc': ['application/msword'],
  '.docx': ['application/vnd.openxmlformats-officedocument.wordprocessingml.document'],
}
export const MAX_CONCERN_FILES = 10
const TYPE_MESSAGE = 'Attachments must be JPG, JPEG, PNG, PDF, DOC, or DOCX files with a matching file type.'
const SIZE_MESSAGE = 'Each attachment must not exceed 10 MB.'

const fileTypeOk = (name, type) => {
  const dot = name.lastIndexOf('.')
  const extension = dot >= 0 ? name.slice(dot).toLowerCase() : ''
  return Boolean(CONCERN_FILE_TYPES[extension]?.includes(type))
}

// Checked before submitting, so a bad file doesn't leave a concern without
// its attachments. Returns an error message, or '' when the files are fine.
export const checkConcernFiles = (files) => {
  if (files.length > MAX_CONCERN_FILES) return 'A maximum of 10 attachments is allowed.'
  if (files.some(file => !fileTypeOk(file.name, file.type))) return TYPE_MESSAGE
  // Images are shrunk before upload, so only other files are size-checked here.
  if (files.some(file => !file.type.startsWith('image/') && file.size > MAX_UPLOAD_SIZE)) return SIZE_MESSAGE
  return ''
}

// ---------------------------------------------------------------------------
// Categories and student-safe policy support (was /api/concern-metadata)
// ---------------------------------------------------------------------------
const mapCategory = row => ({
  id: row.id,
  key: row.key,
  label: row.label,
  groupKey: row.group_key,
  groupLabel: row.group_label,
  studentDescription: row.student_description,
  requiresOtherDetail: row.requires_other_detail,
  displayOrder: row.display_order,
  active: row.active,
})

const mapPolicy = row => ({
  id: row.id,
  key: row.key,
  name: row.name,
  type: row.type,
  referenceCode: row.reference_code,
  studentShortText: row.student_short_text,
})

export const fetchCategoryCatalog = async () => {
  const [categoryResult, referenceResult] = await Promise.all([
    supabase.from('concern_categories')
      .select('id, key, label, group_key, group_label, student_description, requires_other_detail, display_order, active')
      .order('display_order').order('id'),
    supabase.from('policies_and_procedures')
      .select('id, key, name, type, reference_code, student_short_text')
      .eq('active', true).eq('key', 'ra_10173'),
  ])
  if (categoryResult.error) throw categoryResult.error
  if (referenceResult.error) throw referenceResult.error

  const all = categoryResult.data.map(mapCategory)
  const categories = all.filter(category => category.active)
  const groups = new Map()
  for (const category of categories) {
    if (!groups.has(category.groupKey)) {
      groups.set(category.groupKey, { key: category.groupKey, label: category.groupLabel, categories: [] })
    }
    groups.get(category.groupKey).categories.push(category)
  }
  return {
    categories,
    legacyCategories: all.filter(category => !category.active),
    groups: [...groups.values()],
    globalPolicyReferences: referenceResult.data.map(mapPolicy),
  }
}

// What a student may see for a category: only student-visible mappings, and
// never the internal description.
export const fetchCategoryProcedures = async (categoryKey) => {
  const { data: category, error } = await supabase.from('concern_categories')
    .select('id, key, label, group_key, group_label, student_description, requires_other_detail, display_order, active')
    .eq('key', categoryKey).maybeSingle()
  if (error) throw error
  if (!category || !category.active) throw new Error('Concern category not found.')

  const { data: mappings, error: mappingError } = await supabase.from('category_policy_mappings')
    .select('mapping_type, student_visible, display_order, policies_and_procedures!inner (id, key, name, type, reference_code, student_short_text, active)')
    .eq('category_id', category.id)
    .eq('student_visible', true)
    .eq('policies_and_procedures.active', true)
    .order('display_order')
  if (mappingError) throw mappingError

  return {
    category: mapCategory(category),
    policiesAndProcedures: mappings.map(row => ({
      ...mapPolicy(row.policies_and_procedures),
      mappingType: row.mapping_type,
      studentVisible: row.student_visible,
      displayOrder: row.display_order,
    })),
  }
}

export const searchStudents = (query) => rpc('search_students', { p_query: query })

// ---------------------------------------------------------------------------
// Submitting
// ---------------------------------------------------------------------------
// 1. submit_concern() creates the concern and everything that goes with it.
// 2. Each file is shrunk (images) and uploaded to concern-attachments/<id>/.
// 3. record_concern_attachments() stores the uploaded files.
// The concern exists after step 1 even if an upload fails; the result says
// which files didn't make it.
export const submitConcern = async ({
  title, description, category, otherCategoryDetail, incidentOccurredAt,
  incidentLocation, additionalInformation, safetyResponses, involvedPersons, files,
}) => {
  const concern = await rpc('submit_concern', {
    p_title: title,
    p_description: description,
    p_category: category,
    p_other_category_detail: otherCategoryDetail || null,
    // datetime-local has no time zone; send the browser's local time as ISO.
    p_incident_occurred_at: incidentOccurredAt
      ? (Number.isNaN(new Date(incidentOccurredAt).getTime()) ? incidentOccurredAt : new Date(incidentOccurredAt).toISOString())
      : null,
    p_incident_location: incidentLocation || null,
    p_additional_information: additionalInformation || null,
    p_safety_responses: safetyResponses,
    p_involved_persons: involvedPersons || [],
  })

  const uploaded = []
  const failedFiles = []
  for (const file of files || []) {
    try {
      const prepared = await shrinkImage(file)
      if (prepared.blob.size > MAX_UPLOAD_SIZE) throw new Error(SIZE_MESSAGE)
      uploaded.push(await uploadConcernAttachment(concern.id, prepared))
    } catch {
      failedFiles.push(file.name)
    }
  }

  let attachments = []
  if (uploaded.length > 0) {
    try {
      attachments = await rpc('record_concern_attachments', {
        p_concern_id: concern.id,
        p_files: uploaded,
      })
    } catch {
      failedFiles.push(...uploaded.map(file => file.originalName))
    }
  }
  return { concern, attachments, failedFiles }
}

// ---------------------------------------------------------------------------
// Viewing
// ---------------------------------------------------------------------------
export const listMyConcerns = ({ status, lifecycleStage, archiveState, category, sortBy, sortOrder } = {}) =>
  rpc('list_my_concerns', {
    p_status: status || null,
    p_lifecycle_stage: lifecycleStage || null,
    p_archive_state: archiveState || null,
    p_category: category || null,
    p_sort_by: sortBy || 'created_at',
    p_sort_order: sortOrder || 'DESC',
  })

export const getMyConcernDetail = (concernId) => rpc('get_my_concern_detail', { p_concern_id: concernId })

// Checks access (and audits the download), then opens a signed link.
export const openConcernAttachment = async (attachmentId) => {
  // Open the tab before any await so pop-up blockers treat it as a user action.
  const tab = window.open('', '_blank')
  try {
    const file = await rpc('open_concern_attachment', { p_attachment_id: attachmentId })
    const url = await signedUrl(file.bucket, file.path, { expiresIn: 300, download: file.name || true })
    if (!url) throw new Error('Unable to open the file. It may have been removed.')
    if (tab) tab.location.href = url
    else window.location.href = url
  } catch (error) {
    tab?.close()
    throw error
  }
}

export const requestConcernWithdrawal = (concernId, reason) =>
  rpc('request_concern_withdrawal', { p_concern_id: concernId, p_reason: reason })

export const respondToFollowUp = (concernId, followUpId, response, note) =>
  rpc('respond_to_follow_up', {
    p_concern_id: concernId,
    p_follow_up_id: followUpId,
    p_response: response,
    p_note: note || null,
  })
