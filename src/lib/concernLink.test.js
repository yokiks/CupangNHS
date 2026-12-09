import { describe, expect, it } from 'vitest'
import { concernIdFrom, concernLink } from './concernLink'

describe('concernLink', () => {
  it('links students and the counselor to the concern on their dashboard', () => {
    expect(concernLink('student', 13)).toBe('/dashboard?concern=13')
    expect(concernLink('guidance_counselor', '7')).toBe('/dashboard?concern=7')
  })

  it('gives no link to other roles or without a concern', () => {
    expect(concernLink('administrator', 13)).toBeNull()
    expect(concernLink(undefined, 13)).toBeNull()
    expect(concernLink('student', null)).toBeNull()
    expect(concernLink('student', 0)).toBeNull()
    expect(concernLink('student', 'abc')).toBeNull()
  })
})

describe('concernIdFrom', () => {
  const params = (query) => new URLSearchParams(query)

  it('reads a positive whole-number id', () => {
    expect(concernIdFrom(params('concern=13'))).toBe(13)
  })

  it('ignores a missing or malformed id', () => {
    expect(concernIdFrom(params(''))).toBeNull()
    expect(concernIdFrom(params('concern=0'))).toBeNull()
    expect(concernIdFrom(params('concern=-4'))).toBeNull()
    expect(concernIdFrom(params('concern=1.5'))).toBeNull()
    expect(concernIdFrom(params('concern=13abc'))).toBeNull()
  })
})
