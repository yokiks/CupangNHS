import { supabase } from './supabase'
import { fileKind } from './fileKind'

// Concern attachments. School ID proofs use the limit in lib/accounts/rules.
export const MAX_UPLOAD_SIZE = 10 * 1024 * 1024

// Images are shrunk in the browser before upload to save Storage space on the
// free plan. Aim for about 300 KB; PDFs and small images are left alone.
const TARGET_BYTES = 300 * 1024
const MAX_EDGE = 1600

const loadImage = (file) => new Promise((resolve, reject) => {
  const url = URL.createObjectURL(file)
  const image = new Image()
  image.onload = () => { URL.revokeObjectURL(url); resolve(image) }
  image.onerror = () => { URL.revokeObjectURL(url); reject(new Error('Unable to read the selected image.')) }
  image.src = url
})

const toBlob = (canvas, quality) => new Promise((resolve) => canvas.toBlob(resolve, 'image/jpeg', quality))

// Returns { blob, type, name } ready to upload.
export const shrinkImage = async (file) => {
  if (!file.type.startsWith('image/') || file.size <= TARGET_BYTES) {
    return { blob: file, type: file.type, name: file.name }
  }

  const image = await loadImage(file)
  let scale = Math.min(1, MAX_EDGE / Math.max(image.naturalWidth, image.naturalHeight))
  let blob = null

  for (let pass = 0; pass < 4; pass += 1) {
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(image.naturalWidth * scale))
    canvas.height = Math.max(1, Math.round(image.naturalHeight * scale))
    const ctx = canvas.getContext('2d')
    // PNGs with transparency would turn black as JPEG; paint white first.
    ctx.fillStyle = '#fff'
    ctx.fillRect(0, 0, canvas.width, canvas.height)
    ctx.drawImage(image, 0, 0, canvas.width, canvas.height)

    for (const quality of [0.85, 0.75, 0.65, 0.55]) {
      blob = await toBlob(canvas, quality)
      if (blob && blob.size <= TARGET_BYTES) break
    }
    if (blob && blob.size <= TARGET_BYTES) break
    scale *= 0.75
  }

  if (!blob || blob.size >= file.size) {
    return { blob: file, type: file.type, name: file.name }
  }
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'image'
  return { blob, type: 'image/jpeg', name: `${baseName}.jpg` }
}

const extensionFor = (type) => ({
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'image/gif': 'gif',
  'application/pdf': 'pdf',
  'application/msword': 'doc',
  'application/vnd.openxmlformats-officedocument.wordprocessingml.document': 'docx',
}[type] || 'bin')

const randomPart = () => Math.random().toString(36).slice(2, 10)

// Uploads into <bucket>/<userId>/<prefix>-<time>.<ext> and returns what the
// database functions need to record it.
export const uploadToOwnFolder = async ({ bucket, userId, prefix, blob, type, name }) => {
  const path = `${userId}/${prefix}-${Date.now()}-${randomPart()}.${extensionFor(type)}`
  const { error } = await supabase.storage.from(bucket).upload(path, blob, {
    contentType: type,
    upsert: false,
  })
  if (error) throw error
  return { path, originalName: name, mime: type, size: blob.size }
}

// Uploads an already shrunk file into concern-attachments/<concern id>/ and
// returns what record_concern_attachments() needs. The stored name is random;
// the original name is kept for display and downloads.
export const uploadConcernAttachment = async (concernId, { blob, type, name }) => {
  const path = `${concernId}/${Date.now()}-${randomPart()}.${extensionFor(type)}`
  const { error } = await supabase.storage.from('concern-attachments').upload(path, blob, {
    contentType: type,
    upsert: false,
  })
  if (error) throw error
  return { path, originalName: name, mime: type, size: blob.size }
}

// Shrinks (if an image) and uploads a school ID or enrollment proof.
export const uploadSchoolIdProof = async (userId, file) => {
  const prepared = await shrinkImage(file)
  return uploadToOwnFolder({ bucket: 'school-id-proofs', userId, prefix: 'school-id', ...prepared })
}

// Uploads an already cropped profile photo (a JPEG blob) into
// profile-photos/<userId>/.
export const uploadProfilePhoto = (userId, blob) => uploadToOwnFolder({
  bucket: 'profile-photos', userId, prefix: 'profile',
  blob, type: 'image/jpeg', name: 'profile-photo.jpg',
})

// Deletes a stored file. Throws on failure.
export const removeStoredFile = async (bucket, path) => {
  const { error } = await supabase.storage.from(bucket).remove([path])
  if (error) throw error
}

// Short-lived link to a private file. Returns null if the file can't be read.
export const signedUrl = async (bucket, path, { expiresIn = 3600, download } = {}) => {
  if (!path) return null
  const { data, error } = await supabase.storage.from(bucket).createSignedUrl(path, expiresIn, download ? { download } : undefined)
  if (error) return null
  return data?.signedUrl || null
}

// What the file viewer needs to show a private file: a short-lived link that
// displays it, and one that downloads it under its original name. Throws a
// message ready to show when the file can't be read.
export const storedFileLinks = async (bucket, path, name) => {
  const [viewUrl, downloadUrl] = await Promise.all([
    signedUrl(bucket, path, { expiresIn: 300 }),
    signedUrl(bucket, path, { expiresIn: 300, download: name || true }),
  ])
  if (!viewUrl || !downloadUrl) throw new Error('Unable to open the file. It may have been removed.')
  return { viewUrl, downloadUrl }
}

// A school ID or enrollment proof, ready for the file viewer.
export const loadSchoolIdProof = async (path, name) => {
  const displayName = name || 'enrollment-document'
  const links = await storedFileLinks('school-id-proofs', path, displayName)
  return { name: displayName, kind: fileKind({ name, path }), ...links }
}
