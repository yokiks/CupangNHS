import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import {
  SEVERITIES,
  displayStage,
  fromLocalInput,
  humanize,
  severityLabel,
  stageLabel,
  toLocalInput,
} from './concernVocabulary'

describe('humanize', () => {
  it('turns stored keys into title-cased words', () => {
    expect(humanize('in_progress')).toBe('In Progress')
    expect(humanize('parent')).toBe('Parent')
  })

  it('gives an empty string for nothing', () => {
    expect(humanize(null)).toBe('')
    expect(humanize(undefined)).toBe('')
    expect(humanize('')).toBe('')
  })
})

describe('severity', () => {
  it('names every severity the same way everywhere', () => {
    expect(severityLabel('general')).toBe('General')
    expect(severityLabel('moderate')).toBe('Moderate')
    expect(severityLabel('high_risk')).toBe('High-Risk')
  })

  it('lists the severities in order, for selects', () => {
    expect(SEVERITIES.map(item => item.value)).toEqual(['general', 'moderate', 'high_risk'])
    expect(SEVERITIES.map(item => item.label)).toEqual(['General', 'Moderate', 'High-Risk'])
  })

  it('falls back to a readable label for unknown values', () => {
    expect(severityLabel('unassessed')).toBe('Unassessed')
    expect(severityLabel(null)).toBe('')
  })
})

describe('local date-time inputs', () => {
  // The school is in the Philippines (UTC+8, no daylight saving).
  let previousZone
  beforeAll(() => { previousZone = process.env.TZ; process.env.TZ = 'Asia/Manila' })
  afterAll(() => { process.env.TZ = previousZone })

  it('shows a stored time as local time, not UTC', () => {
    expect(toLocalInput('2026-12-09T01:30:00.000Z')).toBe('2026-12-09T09:30')
  })

  it('reads an input value as local time', () => {
    expect(fromLocalInput('2026-12-09T09:30')).toBe('2026-12-09T01:30:00.000Z')
  })

  it('round-trips without drifting', () => {
    const stored = '2026-12-09T01:30:00.000Z'
    expect(fromLocalInput(toLocalInput(stored))).toBe(stored)
    expect(fromLocalInput(toLocalInput(fromLocalInput(toLocalInput(stored))))).toBe(stored)
  })

  it('treats empty values as no date', () => {
    expect(toLocalInput('')).toBe('')
    expect(toLocalInput(null)).toBe('')
    expect(fromLocalInput('')).toBeNull()
    expect(fromLocalInput(null)).toBeNull()
  })

  it('leaves values it cannot read for the database to refuse', () => {
    expect(toLocalInput('not a date')).toBe('')
    expect(fromLocalInput('not a date')).toBe('not a date')
  })
})

describe('stages (moved unchanged from caseStages)', () => {
  it('keeps an unopened concern at Submitted', () => {
    expect(displayStage({ status: 'pending', lifecycleStage: 'triage' })).toBe('submitted')
    expect(stageLabel(displayStage({ status: 'read', lifecycleStage: 'triage' }))).toBe('Under review')
  })
})
