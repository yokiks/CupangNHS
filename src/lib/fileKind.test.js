import { describe, expect, it } from 'vitest'
import { fileKind } from './fileKind'

describe('fileKind', () => {
  it('uses the MIME type when there is one', () => {
    expect(fileKind({ mimeType: 'image/jpeg', name: 'scan.pdf' })).toBe('image')
    expect(fileKind({ mimeType: 'image/PNG' })).toBe('image')
    expect(fileKind({ mimeType: 'application/pdf', name: 'photo.jpg' })).toBe('pdf')
  })

  it('treats other MIME types as download only', () => {
    expect(fileKind({ mimeType: 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', name: 'letter.docx' })).toBe('other')
    expect(fileKind({ mimeType: 'image/svg+xml', name: 'logo.svg' })).toBe('other')
  })

  it('falls back to the file name, then the stored path', () => {
    expect(fileKind({ name: 'School ID.JPG' })).toBe('image')
    expect(fileKind({ name: 'enrollment.pdf' })).toBe('pdf')
    expect(fileKind({ name: 'enrollment-document', path: 'u1/school-id-1-abc.png' })).toBe('image')
    expect(fileKind({ name: 'proof', path: 'u1/school-id-1-abc.pdf' })).toBe('pdf')
  })

  it('offers unknown files as a download', () => {
    expect(fileKind({ name: 'notes.doc' })).toBe('other')
    expect(fileKind({ path: 'u1/file.bin' })).toBe('other')
    expect(fileKind()).toBe('other')
  })
})
