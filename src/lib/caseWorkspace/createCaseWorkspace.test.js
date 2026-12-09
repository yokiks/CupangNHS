import { describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '../../test/fakeSupabase'
import { createCaseWorkspace } from './createCaseWorkspace'
import * as caseActions from './actions'
import { acknowledgeUrgentAlert, saveReport } from './actions'

// A case whose report the fake database keeps, so a reload sees each save.
const setup = ({ rpc = {}, caseData = { concern: { id: 7 }, assessment: null } } = {}) => {
  const store = { caseData }
  const db = fakeSupabase({ rpc: { get_case_report: () => structuredClone(store.caseData), ...rpc } })
  const toast = vi.fn()
  const announce = vi.fn()
  const workspace = createCaseWorkspace({ db, concernId: 7, toast, announce })
  return { db, store, toast, announce, workspace }
}

const deferred = () => {
  let resolve
  const promise = new Promise((r) => { resolve = r })
  return { promise, resolve }
}

describe('reload', () => {
  it('loads the case report and works out the next step', async () => {
    const { workspace, db } = setup()
    expect(workspace.getState()).toMatchObject({ caseData: null, loading: true })
    await workspace.reload()
    expect(db.calls[0]).toMatchObject({ name: 'get_case_report', params: { p_concern_id: 7 } })
    expect(workspace.getState()).toMatchObject({ loading: false, nextStep: { key: 'assessment' } })
  })

  it('applies only the newest reload when answers arrive out of order', async () => {
    const answers = [deferred(), deferred()]
    let call = 0
    const db = { rpc: () => answers[call++].promise }
    const workspace = createCaseWorkspace({ db, concernId: 7 })
    const first = workspace.reload()
    const second = workspace.reload()
    answers[1].resolve({ data: { concern: { id: 7 }, assessment: { severity: 'general' } }, error: null })
    await second
    answers[0].resolve({ data: { concern: { id: 7 }, assessment: null }, error: null })
    await first
    expect(workspace.getState().nextStep.key).toBe('closure')
  })

  it('keeps the error and rethrows', async () => {
    const { workspace } = setup({ rpc: { get_case_report: () => { throw new Error('Concern not found.') } } })
    await expect(workspace.reload()).rejects.toThrow('Concern not found.')
    expect(workspace.getState()).toMatchObject({ loading: false, error: expect.objectContaining({ message: 'Concern not found.' }) })
  })

  it('tells subscribers about every change', async () => {
    const { workspace } = setup()
    const listener = vi.fn()
    const unsubscribe = workspace.subscribe(listener)
    await workspace.reload()
    expect(listener).toHaveBeenCalled()
    unsubscribe()
    listener.mockClear()
    await workspace.reload()
    expect(listener).not.toHaveBeenCalled()
  })
})

describe('run', () => {
  it('saves, reloads, announces the notifications topic and shows the success toast', async () => {
    const { workspace, db, store, announce, toast } = setup({
      rpc: { save_case_report: (params) => { store.caseData.report = { followUpRequired: params.p_follow_up_required }; return { ok: true } } },
      caseData: { concern: { id: 7 }, assessment: { severity: 'general' } },
    })
    await workspace.reload()
    const result = await workspace.run(saveReport({ findings: 'Talked', followUpRequired: true }), { success: 'Report saved.' })
    expect(result).toEqual({ ok: true })
    expect(db.calls.map((c) => c.name)).toEqual(['get_case_report', 'save_case_report', 'get_case_report'])
    expect(db.calls[1].params).toMatchObject({ p_concern_id: 7, p_findings: 'Talked', p_admin_notes: null })
    // The banner follows the saved data without reopening the panel.
    expect(workspace.getState().nextStep.key).toBe('followup')
    expect(announce).toHaveBeenCalledWith('notifications')
    expect(toast).toHaveBeenCalledWith('Report saved.', 'success')
    expect(workspace.getState().busy).toBeNull()
  })

  it('sets busy to the action key while it runs', async () => {
    const pending = deferred()
    const { workspace } = setup({ rpc: { acknowledge_urgent_alert: () => pending.promise } })
    const running = workspace.run(acknowledgeUrgentAlert(3, 'Called parent'))
    expect(workspace.getState().busy).toBe('acknowledge-alert')
    pending.resolve({})
    await running
    expect(workspace.getState().busy).toBeNull()
  })

  it('announces the topics the action names instead of the default', async () => {
    const { workspace, announce } = setup()
    await workspace.run({ key: 'x', perform: async () => 1, topics: ['followups', 'notifications'] })
    expect(announce.mock.calls.map((c) => c[0])).toEqual(['followups', 'notifications'])
  })

  it('on failure shows the error, rethrows, and neither reloads nor announces', async () => {
    const { workspace, db, announce, toast } = setup({ rpc: { save_case_report: () => { throw new Error('Case is closed.') } } })
    await expect(workspace.run(saveReport({}), { success: 'Saved', error: 'Failed to save report.' })).rejects.toThrow('Case is closed.')
    expect(toast).toHaveBeenCalledWith('Case is closed.', 'error')
    expect(db.calls.map((c) => c.name)).toEqual(['save_case_report'])
    expect(announce).not.toHaveBeenCalled()
    expect(workspace.getState().busy).toBeNull()
  })

  it('uses the error option when the failure has no message', async () => {
    const { workspace, toast } = setup()
    await expect(workspace.run({ key: 'x', perform: () => Promise.reject(new Error('')) }, { error: 'Failed to save report.' })).rejects.toThrow()
    expect(toast).toHaveBeenCalledWith('Failed to save report.', 'error')
  })

  it('works out the success toast from the result when asked', async () => {
    const { workspace, toast } = setup()
    await workspace.run({ key: 'x', perform: async () => ({ eligible: false }) }, {
      success: (result) => (result.eligible ? 'Ready.' : { message: 'Blockers found.', type: 'info' }),
    })
    expect(toast).toHaveBeenCalledWith('Blockers found.', 'info')
  })

  it('leaves the error toast to the caller when error is false', async () => {
    const { workspace, toast } = setup()
    await expect(workspace.run({ key: 'x', perform: () => Promise.reject(new Error('Reason is required.')) }, { error: false })).rejects.toThrow()
    expect(toast).not.toHaveBeenCalled()
  })

  it('keeps a closure review result and clears it on the next run', async () => {
    const { workspace } = setup()
    const review = { eligible: false, blockers: ['Open follow-up'] }
    await workspace.run({ key: 'review-closure', perform: async () => review, closureReview: true })
    expect(workspace.getState().closureReview).toEqual(review)
    await workspace.run({ key: 'other', perform: async () => null })
    expect(workspace.getState().closureReview).toBeNull()
  })
})

describe('assignees', () => {
  it('loads the counselor list once and shares it', async () => {
    const { workspace, db } = setup({ rpc: { list_assignable_users: () => ({ assignees: [{ id: 'c1' }] }) } })
    const [first, second] = await Promise.all([workspace.assignees(), workspace.assignees()])
    expect(first).toEqual([{ id: 'c1' }])
    expect(second).toBe(first)
    expect(db.calls.filter((call) => call.name === 'list_assignable_users')).toHaveLength(1)
  })

  it('tries again after a failed load', async () => {
    let fail = true
    const { workspace } = setup({ rpc: { list_assignable_users: () => { if (fail) throw new Error('Offline.'); return { assignees: [] } } } })
    await expect(workspace.assignees()).rejects.toThrow('Offline.')
    fail = false
    await expect(workspace.assignees()).resolves.toEqual([])
  })
})

describe('procedures', () => {
  const procedureSetup = () => {
    let version = 0
    return setup({
      rpc: {
        get_procedures: () => ({ procedures: [{ key: 'anti_bullying', version }], availableProcedures: [] }),
        save_procedure_decision: () => { version += 1; return {} },
        save_case_report: () => ({}),
      },
    })
  }
  const procedureLoads = (db) => db.calls.filter((call) => call.name === 'get_procedures').length

  it('are loaded on first use, sharing a request already in flight', async () => {
    const { workspace, db } = procedureSetup()
    expect(workspace.getState().procedures).toBeNull()
    await Promise.all([workspace.loadProcedures(), workspace.loadProcedures()])
    expect(procedureLoads(db)).toBe(1)
    expect(workspace.getState().procedures.procedures[0].version).toBe(0)
  })

  it('refresh after an action that changes them, once they have been loaded', async () => {
    const { workspace, db } = procedureSetup()
    await workspace.run(caseActions.decideProcedure('anti_bullying', 'confirmed', ''))
    expect(procedureLoads(db)).toBe(0)
    await workspace.loadProcedures()
    await workspace.run(caseActions.decideProcedure('anti_bullying', 'confirmed', ''))
    expect(procedureLoads(db)).toBe(2)
    expect(workspace.getState().procedures.procedures[0].version).toBe(2)
    await workspace.run(saveReport({}))
    expect(procedureLoads(db)).toBe(2)
  })
})

describe('the parent email', () => {
  const emailSetup = (invoke) => {
    const db = fakeSupabase({ rpc: { get_case_report: () => ({ concern: { id: 7 } }) } })
    db.functions = { invoke: vi.fn(invoke) }
    const toast = vi.fn()
    return { db, toast, workspace: createCaseWorkspace({ db, concernId: 7, toast }) }
  }
  const form = { reason: 'r', informationDisclosed: 'i', authorityOrConsentNote: 'a' }

  it('calls notify-parent with the case and the documented reason', async () => {
    const { db, workspace, toast } = emailSetup(async () => ({ data: { message: 'Sent to 2 addresses.' }, error: null }))
    await workspace.run(caseActions.emailParent(form), { success: (result) => result.message })
    expect(db.functions.invoke).toHaveBeenCalledWith('notify-parent', { body: { concernId: 7, ...form } })
    expect(toast).toHaveBeenCalledWith('Sent to 2 addresses.', 'success')
  })

  it("shows the function's own refusal message", async () => {
    const error = { context: { json: async () => ({ message: 'No parent email on file.' }) } }
    const { workspace, toast } = emailSetup(async () => ({ data: null, error }))
    await expect(workspace.run(caseActions.emailParent(form), { error: 'Email failed.' })).rejects.toThrow('No parent email on file.')
    expect(toast).toHaveBeenCalledWith('No parent email on file.', 'error')
  })

  it('falls back to the action message when there is no body to read', async () => {
    const error = { context: { json: async () => { throw new Error('no body') } } }
    const { workspace, toast } = emailSetup(async () => ({ data: null, error }))
    await expect(workspace.run(caseActions.emailParent(form), { error: 'Email failed.' })).rejects.toThrow()
    expect(toast).toHaveBeenCalledWith('Email failed.', 'error')
  })
})
