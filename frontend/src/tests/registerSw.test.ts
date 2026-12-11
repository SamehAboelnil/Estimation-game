import { describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { activateIfIdle } from '../lib/registerSw'

describe('activateIfIdle', () => {
  it('asks a waiting version to take over only when no game is open', () => {
    const post = vi.fn()
    const reg = { waiting: { postMessage: post } as unknown as ServiceWorker }
    expect(activateIfIdle(reg, () => true)).toBe(false)
    expect(post).not.toHaveBeenCalled()
    expect(activateIfIdle(reg, () => false)).toBe(true)
    expect(post).toHaveBeenCalledWith('SKIP_WAITING')
    expect(activateIfIdle({ waiting: null }, () => false)).toBe(false)
  })
})

/** Runs the worker template with a fake worker scope; returns the fetch listener and what it answered. */
function loadWorker(): { fetchEvent: (url: string, init?: { method?: string; mode?: string }) => boolean } {
  const src = readFileSync(join(__dirname, '../../sw/sw.template.js'), 'utf8').replace('__VERSION__', 't').replace('__PRECACHE__', '[]')
  const listeners: Record<string, (e: unknown) => void> = {}
  const self = { location: { origin: 'https://app.test' }, addEventListener: (t: string, f: (e: unknown) => void) => { listeners[t] = f }, clients: { claim: () => Promise.resolve() }, skipWaiting: () => undefined }
  new Function('self', 'caches', 'fetch', 'Request', 'Response', src)(self, {}, () => Promise.reject(new Error('x')), class {}, class {})
  return {
    fetchEvent(url, init = {}) {
      let answered = false
      listeners.fetch?.({ request: { url, method: init.method ?? 'GET', mode: init.mode ?? 'cors' }, respondWith: (p: Promise<unknown>) => { answered = true; p.catch(() => undefined) } })
      return answered
    },
  }
}

describe('service worker routing', () => {
  const w = loadWorker()
  it('never answers API, auth, socket, metrics or health requests, nor non-GET or cross-origin ones', () => {
    for (const p of ['/api/rooms', '/api', '/auth/login', '/auth/me', '/ws', '/metrics', '/health']) {
      expect(w.fetchEvent(`https://app.test${p}`), p).toBe(false)
      expect(w.fetchEvent(`https://app.test${p}`, { mode: 'navigate' }), p + ' nav').toBe(false)
    }
    expect(w.fetchEvent('https://app.test/assets/a.js', { method: 'POST' })).toBe(false)
    expect(w.fetchEvent('https://other.test/assets/a.js')).toBe(false)
  })
  it('answers pages (including /auth/callback) and built files', () => {
    expect(w.fetchEvent('https://app.test/', { mode: 'navigate' })).toBe(true)
    expect(w.fetchEvent('https://app.test/auth/callback?code=1', { mode: 'navigate' })).toBe(true)
    expect(w.fetchEvent('https://app.test/assets/index-abc.js')).toBe(true)
    expect(w.fetchEvent('https://app.test/apitest.js')).toBe(true)
  })
})
