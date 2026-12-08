import { describe, expect, it } from 'vitest'
import worker from './index'

const env = (body, init) => ({ ASSETS: { fetch: async () => new Response(body, init) } })
const request = new Request('https://example.test/assets/index-old.js')

describe('the /assets/ worker', () => {
  it('passes a build file through', async () => {
    const response = await worker.fetch(request, env('console.log(1)', { headers: { 'content-type': 'text/javascript' } }))
    expect(response.status).toBe(200)
    expect(await response.text()).toBe('console.log(1)')
  })

  it('answers 404 when the single-page-app fallback sends index.html', async () => {
    const response = await worker.fetch(request, env('<!doctype html>', { headers: { 'content-type': 'text/html; charset=utf-8' } }))
    expect(response.status).toBe(404)
    expect(response.headers.get('cache-control')).toBe('no-store')
  })

  it('keeps a 404 a 404', async () => {
    const response = await worker.fetch(request, env(null, { status: 404 }))
    expect(response.status).toBe(404)
  })
})
