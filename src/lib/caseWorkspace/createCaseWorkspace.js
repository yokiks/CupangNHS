// The case workspace: one open case in the counselor's review panel. See
// docs/architecture/2026-12-08-case-workspace-module.md.
//
// createCaseWorkspace({ db, concernId, toast, announce }) takes its dependencies
// so tests can pass fakes; CaseProvider (src/context/CaseContext.jsx) builds
// the real one.
//   db         a Supabase client (rpc, and functions.invoke for the parent
//              email)
//   concernId  the case
//   toast      (message, type) => void, for the success and error toasts
//   announce   (topic) => void, tells other screens their data changed
//              (the live-updates module)
//
// State: { caseData, nextStep, closureReview, procedures, busy, loading, error }.
// Every save goes through run(), which reloads the case afterwards; nothing
// is patched by hand.
//
// Two lookups are loaded on first use and kept for the workspace's lifetime:
//   assignees()       the counselors a case can be assigned to (a promise)
//   loadProcedures()  fills state.procedures; actions marked procedures: true
//                     refresh it once it has been loaded
import { nextStep } from './rules'

// Announced after every successful save unless the action names its own.
const DEFAULT_TOPICS = ['notifications']

export const createCaseWorkspace = ({ db, concernId, toast = () => {}, announce = () => {} }) => {
  let state = {
    caseData: null,
    nextStep: null,
    closureReview: null,
    procedures: null,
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

  // An Edge Function call. A refusal carries its message in the JSON body;
  // without one the error message is empty, so run() shows the action's own.
  const invoke = async (name, body) => {
    const { data, error } = await db.functions.invoke(name, { body })
    if (error) {
      let message = ''
      try {
        message = (await error.context.json())?.message || message
      } catch {
        // Network failure: no body to read.
      }
      throw Object.assign(new Error(message), { cause: error })
    }
    return data
  }

  let assigneeList = null
  const assignees = () => {
    if (!assigneeList) {
      assigneeList = rpc('list_assignable_users').then(
        (result) => result?.assignees || [],
        (error) => { assigneeList = null; throw error }
      )
    }
    return assigneeList
  }

  let proceduresLoaded = false
  let latestProcedures = 0
  let pendingProcedures = null
  const fetchProcedures = () => {
    proceduresLoaded = true
    const load = ++latestProcedures
    const request = rpc('get_procedures', { p_concern_id: concernId }).then((procedures) => {
      if (load === latestProcedures) setState({ procedures })
      return procedures
    }).finally(() => { if (pendingProcedures === request) pendingProcedures = null })
    pendingProcedures = request
    return request
  }
  // Sections that ask at the same time share one request.
  const loadProcedures = () => pendingProcedures || fetchProcedures()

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
  //   topics     live-update topics to announce after it succeeds
  //              (default notifications)
  //   closureReview  true when the result is a closure review to keep
  //   procedures true when it changes the case's procedures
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
      result = await action.perform({ rpc, invoke, concernId })
    } catch (error) {
      if (errorMessage !== false) toast(error?.message || errorMessage || 'Unable to save. Please try again.', 'error')
      done(action.key)
      throw error
    }
    // The save worked; a reload error is in state.error (or, for the
    // procedures, shows on the next load) and the next reload may succeed.
    await Promise.all([
      reload().catch(() => {}),
      action.procedures && proceduresLoaded ? fetchProcedures().catch(() => {}) : null,
    ])
    if (action.closureReview) setState({ closureReview: result })
    for (const topic of action.topics || DEFAULT_TOPICS) announce(topic)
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
    assignees,
    loadProcedures,
  }
}
