import { describe, expect, it, vi } from 'vitest'
import {
  RELOAD_KEY,
  RELOAD_WINDOW_MS,
  isChunkLoadError,
  listenForPreloadErrors,
  reloadOnce,
  withStaleBuildReload,
} from './staleBuild'

function fakeWindow() {
  const store = new Map()
  const listeners = {}
  return {
    sessionStorage: {
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
    },
    location: { reload: vi.fn() },
    addEventListener: (type, fn) => {
      listeners[type] = fn
    },
    dispatch: (type, event) => listeners[type]?.(event),
    store,
  }
}

const chunkError = new TypeError(
  'Failed to fetch dynamically imported module: https://x/assets/Dashboard-abc.js'
)

describe('reloadOnce', () => {
  it('reloads the first time and records when', () => {
    const win = fakeWindow()
    expect(reloadOnce(win, 1000)).toBe(true)
    expect(win.location.reload).toHaveBeenCalledTimes(1)
    expect(win.store.get(RELOAD_KEY)).toBe('1000')
  })

  it('does not reload again within the window, so it cannot loop', () => {
    const win = fakeWindow()
    reloadOnce(win, 1000)
    expect(reloadOnce(win, 1000 + RELOAD_WINDOW_MS - 1)).toBe(false)
    expect(win.location.reload).toHaveBeenCalledTimes(1)
  })

  it('reloads again after the window, for the next deploy', () => {
    const win = fakeWindow()
    reloadOnce(win, 1000)
    expect(reloadOnce(win, 1000 + RELOAD_WINDOW_MS)).toBe(true)
  })

  it('does nothing when sessionStorage is unavailable', () => {
    const win = {
      get sessionStorage() {
        throw new Error('blocked')
      },
      location: { reload: vi.fn() },
    }
    expect(reloadOnce(win)).toBe(false)
    expect(win.location.reload).not.toHaveBeenCalled()
  })
})

describe('isChunkLoadError', () => {
  it.each([
    'Failed to fetch dynamically imported module: /assets/a.js',
    'Importing a module script failed.',
    'error loading dynamically imported module: /assets/a.js',
    'Unable to preload CSS for /assets/a.css',
  ])('recognises %s', (message) => {
    expect(isChunkLoadError(new Error(message))).toBe(true)
  })

  it('ignores other errors', () => {
    expect(isChunkLoadError(new Error('x is not a function'))).toBe(false)
  })
})

describe('withStaleBuildReload', () => {
  it('passes a successful load through', async () => {
    const win = fakeWindow()
    const mod = { default: 'Page' }
    await expect(withStaleBuildReload(() => Promise.resolve(mod), win)()).resolves.toBe(mod)
    expect(win.location.reload).not.toHaveBeenCalled()
  })

  it('reloads on a chunk error and stays pending', async () => {
    const win = fakeWindow()
    const result = withStaleBuildReload(() => Promise.reject(chunkError), win)()
    const winner = await Promise.race([
      result.then(() => 'settled', () => 'settled'),
      new Promise((r) => setTimeout(() => r('pending'), 10)),
    ])
    expect(winner).toBe('pending')
    expect(win.location.reload).toHaveBeenCalledTimes(1)
  })

  it('stays pending when Vite resolved nothing because a reload already started', async () => {
    const win = fakeWindow()
    const result = withStaleBuildReload(() => Promise.resolve(undefined), win)()
    const winner = await Promise.race([
      result.then(() => 'settled', () => 'settled'),
      new Promise((r) => setTimeout(() => r('pending'), 10)),
    ])
    expect(winner).toBe('pending')
  })

  it('rethrows the chunk error when it already reloaded', async () => {
    const win = fakeWindow()
    win.store.set(RELOAD_KEY, String(Date.now()))
    await expect(withStaleBuildReload(() => Promise.reject(chunkError), win)()).rejects.toBe(
      chunkError
    )
    expect(win.location.reload).not.toHaveBeenCalled()
  })

  it('rethrows other errors without reloading', async () => {
    const win = fakeWindow()
    const error = new Error('boom')
    await expect(withStaleBuildReload(() => Promise.reject(error), win)()).rejects.toBe(error)
    expect(win.location.reload).not.toHaveBeenCalled()
  })
})

describe('listenForPreloadErrors', () => {
  it('reloads once and stops Vite rethrowing', () => {
    const win = fakeWindow()
    listenForPreloadErrors(win)
    const event = { preventDefault: vi.fn() }
    win.dispatch('vite:preloadError', event)
    expect(win.location.reload).toHaveBeenCalledTimes(1)
    expect(event.preventDefault).toHaveBeenCalled()

    const second = { preventDefault: vi.fn() }
    win.dispatch('vite:preloadError', second)
    expect(win.location.reload).toHaveBeenCalledTimes(1)
    expect(second.preventDefault).not.toHaveBeenCalled()
  })
})
