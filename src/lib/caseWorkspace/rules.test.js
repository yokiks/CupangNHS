import { describe, expect, it } from 'vitest'
import { nextStep, studentLanguage } from './rules'

const assessed = (severity = 'general') => ({ assessment: { severity } })

describe('nextStep', () => {
  it('is null before the case has loaded', () => {
    expect(nextStep(null)).toBeNull()
  })

  it('asks to acknowledge an open urgent alert first', () => {
    expect(nextStep({ urgentAlert: { acknowledged: false }, assessment: null }).key).toBe('overview')
  })

  it('then asks for the initial assessment', () => {
    expect(nextStep({ urgentAlert: { acknowledged: true }, assessment: null })).toMatchObject({ key: 'assessment', title: 'Complete the initial assessment' })
    expect(nextStep({}).key).toBe('assessment')
  })

  it('asks for a structured response on a high-risk case without one', () => {
    expect(nextStep(assessed('high_risk')).key).toBe('actions')
    for (const list of ['interventions', 'referrals', 'coordination']) {
      expect(nextStep({ ...assessed('high_risk'), [list]: [{ id: 1 }] }).key).toBe('closure')
    }
  })

  it('asks for a follow-up when the report says one is needed', () => {
    expect(nextStep({ ...assessed(), report: { followUpRequired: true } }).key).toBe('followup')
    expect(nextStep({ ...assessed(), report: { followUpRequired: true }, followUps: [{ id: 1 }] }).key).toBe('closure')
  })

  it('otherwise points at the closure review', () => {
    expect(nextStep(assessed())).toEqual({ key: 'closure', title: 'Review closure readiness', detail: expect.any(String) })
  })
})

describe('studentLanguage', () => {
  it('detects Tagalog in the title, description or additional information', () => {
    expect(studentLanguage({ concern: { title: 'Kailangan ko ng tulong' } })).toBe('Tagalog')
    expect(studentLanguage({ concern: { description: 'Hindi ako makatulog' } })).toBe('Tagalog')
    expect(studentLanguage({ concern: { intakeDetails: { additionalInformation: 'sa klase' } } })).toBe('Tagalog')
  })

  it('defaults to English', () => {
    expect(studentLanguage({ concern: { title: 'Math help', description: 'I need help with homework' } })).toBe('English')
    expect(studentLanguage(null)).toBe('English')
  })

  it('matches whole words only', () => {
    expect(studentLanguage({ concern: { description: 'The mango salad' } })).toBe('English')
  })
})
