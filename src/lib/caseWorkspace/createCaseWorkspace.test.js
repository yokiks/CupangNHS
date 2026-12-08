import { describe, expect, it, vi } from 'vitest'
import { fakeSupabase } from '../../test/fakeSupabase'
import { createCaseWorkspace } from './createCaseWorkspace'
import { acknowledgeUrgentAlert, saveReport } from './actions'

// A case whose report the fake database keeps, so a reload sees each save.
const setup = ({ rpc = {}, caseData = { concern: { id: 7 }, assessment: null } } = {}) => {
  const store = { caseData }
  const db = fakeSupabase({ rpc: { get_case_report: () => structuredClone(store.caseData), ...rpc } })
  const toast = vi.fn()
  const emit = vi.fn()
  const workspace = createCaseWorkspace({ db, concernId: 7, toast, emit })
  return { db, store, toast, emit, workspace }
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
  it('saves, reloads, sends the refresh event and shows the success toast', async () => {
    const { workspace, db, store, emit, toast } = setup({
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
    expect(emit).toHaveBeenCalledWith('notifications:refresh')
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

  it('sends the events the action names instead of the default', async () => {
    const { workspace, emit } = setup()
    await workspace.run({ key: 'x', perform: async () => 1, events: ['followups:refresh', 'notifications:refresh'] })
    expect(emit.mock.calls.map((c) => c[0])).toEqual(['followups:refresh', 'notifications:refresh'])
  })

  it('on failure shows the error, rethrows, and neither reloads nor sends events', async () => {
    const { workspace, db, emit, toast } = setup({ rpc: { save_case_report: () => { throw new Error('Case is closed.') } } })
    await expect(workspace.run(saveReport({}), { success: 'Saved', error: 'Failed to save report.' })).rejects.toThrow('Case is closed.')
    expect(toast).toHaveBeenCalledWith('Case is closed.', 'error')
    expect(db.calls.map((c) => c.name)).toEqual(['save_case_report'])
    expect(emit).not.toHaveBeenCalled()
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
