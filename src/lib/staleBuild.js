// Recovery for a tab that was opened before a deploy.
//
// Each deploy removes the old /assets/*.js files. A tab still running the old
// build then fails to load a lazy page ("Failed to fetch dynamically imported
// module") and would stay blank or show an error. Reloading fetches the new
// index.html, which points at the new files.
//
// The reload happens at most once per RELOAD_WINDOW_MS, tracked in
// sessionStorage, so a file that is really broken can't cause a reload loop.
// index.html has an inline copy of this guard for a failed entry script,
// because this module never runs in that case. Keep the key and window in step.

export const RELOAD_KEY = 'cupangnhs:stale-build-reload'
export const RELOAD_WINDOW_MS = 30_000

function safeStorage(win) {
  try {
    return win.sessionStorage
  } catch {
    return null
  }
}

// Reloads the page unless it already reloaded for this reason recently.
// Returns true when a reload was started.
export function reloadOnce(win = window, now = Date.now()) {
  const storage = safeStorage(win)
  if (!storage) return false
  let last = 0
  try {
    last = Number(storage.getItem(RELOAD_KEY)) || 0
  } catch {
    return false
  }
  if (last && now - last < RELOAD_WINDOW_MS) return false
  try {
    storage.setItem(RELOAD_KEY, String(now))
  } catch {
    return false
  }
  win.location.reload()
  return true
}

// A failed import() of a build chunk, as reported by the browsers we support.
export function isChunkLoadError(error) {
  const message = String(error?.message || error || '')
  return /dynamically imported module|Importing a module script failed|error loading dynamically imported module|Failed to fetch|Unable to preload CSS|MIME type/i.test(
    message
  )
}

// Wraps a lazy page loader. When the chunk can't be loaded, reloads once and
// keeps the Suspense fallback showing while the page reloads.
export function withStaleBuildReload(load, win = window) {
  return () =>
    load().then(
      (module) =>
        // Vite resolves the import with nothing when our vite:preloadError
        // listener has already started a reload and prevented the error.
        module === undefined ? new Promise(() => {}) : module,
      (error) => {
        if (isChunkLoadError(error) && reloadOnce(win)) {
          return new Promise(() => {})
        }
        throw error
      }
    )
}

// Vite fires vite:preloadError when a modulepreload or CSS dependency of a
// chunk fails. Reload once instead of letting the import throw.
export function listenForPreloadErrors(win = window) {
  win.addEventListener('vite:preloadError', (event) => {
    if (reloadOnce(win)) event.preventDefault()
  })
}
