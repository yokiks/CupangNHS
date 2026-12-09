// Decides how the file viewer shows a stored file: 'image' and 'pdf' are
// shown in the page, anything else is offered as a download only.
// The MIME type wins when we have it; otherwise the extension of the file
// name, then of the stored path, decides (school ID proofs keep no MIME type,
// but their stored path always ends in an extension chosen from it).

const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif'])
const IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'gif'])

const extensionOf = (value) => {
  const match = /\.([a-z0-9]+)$/i.exec(value || '')
  return match ? match[1].toLowerCase() : ''
}

const kindFromExtension = (extension) => {
  if (IMAGE_EXTENSIONS.has(extension)) return 'image'
  if (extension === 'pdf') return 'pdf'
  return ''
}

export const fileKind = ({ mimeType, name, path } = {}) => {
  const type = (mimeType || '').toLowerCase()
  if (IMAGE_TYPES.has(type)) return 'image'
  if (type === 'application/pdf') return 'pdf'
  if (type) return 'other'
  return kindFromExtension(extensionOf(name)) || kindFromExtension(extensionOf(path)) || 'other'
}
