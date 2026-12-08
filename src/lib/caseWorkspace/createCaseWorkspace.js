// The case workspace: one open case in the counselor's review panel. See
// docs/architecture/2026-12-08-case-workspace-module.md.
//
// createCaseWorkspace({ db, concernId, toast, emit }) takes its dependencies
// so tests can pass fakes; CaseProvider (src/context/CaseContext.jsx) builds
// the real one.
//   db         a Supabase client (rpc)
//   concernId  the case
//   toast      (message, type) => void, for the success and error toasts
//   emit       (eventName) => void, sends a window event
//
// State: { caseData, nextStep, closureReview, busy, loading, error }.
// Every save goes through run(), which reloads the case afterwards; nothing
// is patched by hand.
import { nextStep } from './rules'

// Sent after every successful save, until the live-updates module replaces
// window events.
const DEFAULT_EVENTS = ['notifications:refresh']

export const createCaseWorkspace = ({ db, concernId, toast = () => {}, emit = () => {} }) => {
  let state = {
    caseData: null,
    nextStep: null,
    closureReview: null,
    busy: null,
    loading: true,
    error: null,
  }
  const listeners = new Set()
  const setState = (changes) => {
    state = { ...state, ...changes }
    listeners.forEach((listener) => listener())
  }

  const rpc = async (name, params) => {
    const { data, error } = await db.rpc(name, params)
    if (error) throw Object.assign(new Error(error.message || 'Request failed.'), { code: error.code, cause: error })
    return data
  }

  // Only the newest reload is applied: an older answer that arrives late is
  // dropped.
  let latestLoad = 0
  const reload = async () => {
    const load = ++latestLoad
    setState({ loading: true })
    try {
      const caseData = await rpc('get_case_report', { p_concern_id: concernId })
      if (load === latestLoad) {
        setState({ caseData, nextStep: nextStep(caseData), loading: false, error: null })
      }
      return caseData
    } catch (error) {
      if (load === latestLoad) setState({ loading: false, error })
      throw error
    }
  }

  // A later run may have started meanwhile; leave its key in busy.
  const done = (key) => { if (state.busy === key) setState({ busy: null }) }

  // action: {
  //   key        which action this is; busy holds it while it runs
  //   perform    ({ rpc, concernId }) => Promise of the action's result
  //   events     window events to send after it succeeds (default
  //              notifications:refresh)
  //   closureReview  true when the result is a closure review to keep
  // }
  // options: { success, error } toasts.
  //   success  shown after the save: a message, or (result) => message or
  //            { message, type } when it depends on the result
  //   error    the fallback when the failure has no message of its own, or
  //            false when the caller shows the error itself (a form dialog)
  // Returns the action's result and rethrows on failure, so a section can
  // keep its dialog open.
  const run = async (action, { success, error: errorMessage } = {}) => {
    setState({ busy: action.key, closureReview: null })
    let result
    try {
      result = await action.perform({ rpc, concernId })
    } catch (error) {
      if (errorMessage !== false) toast(error?.message || errorMessage || 'Unable to save. Please try again.', 'error')
      done(action.key)
      throw error
    }
    try {
      await reload()
    } catch {
      // The save worked; the reload error is in state.error and the next
      // reload may succeed.
    }
    if (action.closureReview) setState({ closureReview: result })
    for (const name of action.events || DEFAULT_EVENTS) emit(name)
    const shown = typeof success === 'function' ? success(result) : success
    if (shown) toast(shown.message ?? shown, shown.type ?? 'success')
    done(action.key)
    return result
  }

  return {
    concernId,
    getState: () => state,
    subscribe: (listener) => {
      listeners.add(listener)
      return () => listeners.delete(listener)
    },
    reload,
    run,
  }
}
