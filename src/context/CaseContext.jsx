import { createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import { supabase } from '../lib/supabase'
import { createCaseWorkspace } from '../lib/caseWorkspace'
import { useToast } from './ToastContext'
import { useAnnounce } from './LiveUpdatesContext'

// One open case for the counselor's review panel. See
// docs/architecture/2026-12-08-case-workspace-module.md.
const CaseContext = createContext(null)

// Loads the case when concernId changes, and only then: a re-render of the
// parent (a new onClose function, say) does not reload it.
export const CaseProvider = ({ concernId, children }) => {
  const { showToast } = useToast()
  const announce = useAnnounce()
  const workspace = useMemo(
    () => createCaseWorkspace({ db: supabase, concernId, toast: showToast, announce }),
    // showToast is stable (useCallback in ToastProvider); announce changes
    // only when a different user signs in.
    [concernId, showToast, announce]
  )

  useEffect(() => {
    workspace.reload().catch(() => {})
  }, [workspace])

  return <CaseContext.Provider value={workspace}>{children}</CaseContext.Provider>
}

// {
//   concernId,
//   caseData       the get_case_report result, or null until it loads
//   nextStep       { key, title, detail }
//   closureReview  the last closure-review result; cleared on every run
//   run(action, { success, error })  saves, reloads, sends the refresh
//                  events and shows the toast; returns the result, rethrows
//   busy           the key of the running action, or null
//   reload()
//   loading, error
// }
const useWorkspace = () => {
  const workspace = useContext(CaseContext)
  if (!workspace) throw new Error('useCase must be used within a CaseProvider')
  return workspace
}

export const useCase = () => {
  const workspace = useWorkspace()
  const state = useSyncExternalStore(workspace.subscribe, workspace.getState)
  return {
    ...state,
    concernId: workspace.concernId,
    run: workspace.run,
    reload: workspace.reload,
  }
}

// The counselors a case can be assigned to: [] until they load. Loaded once
// per open case, however many sections ask.
export const useAssignees = () => {
  const workspace = useWorkspace()
  const { showToast } = useToast()
  const [assignees, setAssignees] = useState([])
  useEffect(() => {
    let current = true
    workspace.assignees().then(
      (list) => { if (current) setAssignees(list) },
      () => { if (current) showToast('Unable to load the guidance counselors.', 'error') }
    )
    return () => { current = false }
  }, [workspace, showToast])
  return assignees
}

// The case's procedures, { procedures, availableProcedures }: empty until
// they load, then kept current after every action that changes them.
const NO_PROCEDURES = { procedures: [], availableProcedures: [] }
export const useProcedures = () => {
  const workspace = useWorkspace()
  const { showToast } = useToast()
  const state = useSyncExternalStore(workspace.subscribe, workspace.getState)
  const loaded = state.procedures !== null
  useEffect(() => {
    if (loaded) return
    workspace.loadProcedures().catch(() => showToast('Unable to load applicable procedures.', 'error'))
  }, [workspace, loaded, showToast])
  return state.procedures || NO_PROCEDURES
}
