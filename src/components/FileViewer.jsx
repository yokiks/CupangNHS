import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react'
import Spinner from './Spinner'

/*
 * Shows a stored file in a pop-up on the current page instead of opening a
 * tab that downloads it.
 *
 *   const viewFile = useFileViewer()    // FileViewerProvider wraps the app in main.jsx
 *   ...
 *   onClick={() => viewFile(() => loadSchoolIdProof(path, name))}
 *
 * The loader resolves to { name, kind, viewUrl, downloadUrl } (see
 * loadSchoolIdProof and loadConcernAttachment). Images and PDFs are shown in
 * the pop-up; other files get a Download button. A loader error is shown in
 * the pop-up itself.
 */

const FOCUSABLE = 'a[href], button:not([disabled]), iframe, [tabindex]:not([tabindex="-1"])'

const linkClass = 'inline-flex items-center rounded-lg border border-gray-300 px-3 py-2 text-sm font-semibold text-gray-700 hover:bg-gray-50'

const FileViewerDialog = ({ state, onClose }) => {
  const dialogRef = useRef(null)
  const closeRef = useRef(null)
  const [imageFailed, setImageFailed] = useState(false)
  const { status, file, error } = state

  useEffect(() => {
    const returnFocus = document.activeElement
    closeRef.current?.focus()
    // Capture phase, so the case panel underneath doesn't also close on
    // Escape or take Tab focus away from this pop-up.
    const onKey = (event) => {
      if (event.key === 'Escape') {
        event.stopPropagation()
        event.preventDefault()
        onClose()
        return
      }
      if (event.key !== 'Tab' || !dialogRef.current) return
      event.stopPropagation()
      const focusable = Array.from(dialogRef.current.querySelectorAll(FOCUSABLE))
      if (!focusable.length) return
      const first = focusable[0]
      const last = focusable[focusable.length - 1]
      if (event.shiftKey && document.activeElement === first) {
        event.preventDefault()
        last.focus()
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault()
        first.focus()
      }
    }
    window.addEventListener('keydown', onKey, true)
    return () => {
      window.removeEventListener('keydown', onKey, true)
      if (returnFocus instanceof HTMLElement) returnFocus.focus()
    }
  }, [onClose])

  const title = file?.name || (status === 'error' ? 'File unavailable' : 'Opening file…')
  const showable = status === 'ready' && (file.kind === 'image' || file.kind === 'pdf') && !imageFailed

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-black/70 pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)] sm:p-4"
      onMouseDown={(event) => { if (event.target === event.currentTarget) onClose() }}
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby="file-viewer-title"
        className="flex h-full w-full flex-col overflow-hidden bg-white shadow-2xl sm:h-auto sm:max-h-[92vh] sm:max-w-4xl sm:rounded-2xl"
      >
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-gray-200 px-4 py-3">
          <h2 id="file-viewer-title" className="min-w-0 flex-1 truncate text-base font-bold text-gray-900">{title}</h2>
          <div className="flex shrink-0 gap-2">
            {status === 'ready' && showable && (
              <a href={file.viewUrl} target="_blank" rel="noopener noreferrer" className={linkClass}>
                Open in new tab
              </a>
            )}
            {status === 'ready' && (
              <a href={file.downloadUrl} className={linkClass}>Download</a>
            )}
            <button
              ref={closeRef}
              type="button"
              onClick={onClose}
              className="rounded-lg bg-primary-600 px-4 py-2 text-sm font-bold text-white hover:bg-primary-700"
            >
              Close
            </button>
          </div>
        </div>

        <div className="flex min-h-0 flex-1 items-center justify-center overflow-auto bg-gray-100 p-3 sm:min-h-[50vh]">
          {status === 'loading' && <Spinner />}
          {status === 'error' && (
            <p role="alert" className="rounded-lg bg-red-50 px-4 py-3 text-sm font-medium text-red-700">{error}</p>
          )}
          {status === 'ready' && file.kind === 'image' && !imageFailed && (
            <img
              src={file.viewUrl}
              alt={file.name}
              onError={() => setImageFailed(true)}
              className="mx-auto max-h-full max-w-full object-contain sm:max-h-[78vh]"
            />
          )}
          {status === 'ready' && file.kind === 'pdf' && (
            <iframe src={file.viewUrl} title={file.name} className="h-full min-h-[70vh] w-full rounded-lg border-0 bg-white" />
          )}
          {status === 'ready' && !showable && file.kind !== 'pdf' && (
            <p className="max-w-sm text-center text-sm text-gray-600">
              {imageFailed ? 'This picture could not be shown here.' : 'This type of file cannot be previewed here.'} Use Download to save and open it.
            </p>
          )}
        </div>
        {status === 'ready' && file.kind === 'pdf' && (
          <p className="border-t border-gray-200 px-4 py-2 text-xs text-gray-500">
            If the PDF does not appear (common on phones), use Open in new tab.
          </p>
        )}
      </div>
    </div>
  )
}

const FileViewerContext = createContext(null)

export const FileViewerProvider = ({ children }) => {
  const [state, setState] = useState(null)
  // Only the latest request may fill the pop-up, so a slow load that finishes
  // after the pop-up was closed or reused is dropped.
  const requestRef = useRef(0)

  const viewFile = useCallback(async (load) => {
    const request = ++requestRef.current
    setState({ id: request, status: 'loading' })
    try {
      const file = await load()
      if (requestRef.current === request) setState({ id: request, status: 'ready', file })
    } catch (error) {
      if (requestRef.current === request) {
        setState({ id: request, status: 'error', error: error?.message || 'Unable to open the file.' })
      }
    }
  }, [])

  const close = useCallback(() => {
    requestRef.current += 1
    setState(null)
  }, [])

  return (
    <FileViewerContext.Provider value={viewFile}>
      {children}
      {state && <FileViewerDialog key={state.id} state={state} onClose={close} />}
    </FileViewerContext.Provider>
  )
}

export const useFileViewer = () => {
  const viewFile = useContext(FileViewerContext)
  if (!viewFile) throw new Error('useFileViewer must be used within FileViewerProvider')
  return viewFile
}

export default FileViewerDialog
