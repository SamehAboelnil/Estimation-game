import { describe, it, expect, vi, afterEach } from 'vitest'
import { ApiError } from '../lib/api'
import { clubsApi } from '../lib/clubsApi'
import { normalizeClubCode } from '../lib/clubCode'
import { errorSentence } from '../components/clubs/clubUi'
import { CLUB_ERRORS } from '../config/clubText'

vi.mock('../store/authStore', () => ({ useAuthStore: { getState: () => ({ getFreshAccessToken: async () => 'tok' }) } }))

function reply(status: number, body: unknown) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: status < 300, status, text: async () => JSON.stringify(body) }))
}
afterEach(() => { vi.unstubAllGlobals() })

describe('clubsApi', () => {
  it('sends the bearer token and unwraps data', async () => {
    reply(200, { data: { mine: [], public: [] }, error: null })
    expect(await clubsApi.list()).toEqual({ mine: [], public: [] })
    const [url, init] = vi.mocked(fetch).mock.calls[0]
    expect(String(url)).toContain('/api/clubs')
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok')
  })

  it('throws ApiError with the server code and status', async () => {
    reply(409, { data: null, error: { code: 'CLUB_FULL', message: 'CLUB_FULL' } })
    await expect(clubsApi.join('c1')).rejects.toMatchObject({ code: 'CLUB_FULL', status: 409 })
  })

  it('an empty 404 is NOT_FOUND; a dead network is NETWORK', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: false, status: 404, text: async () => '' }))
    await expect(clubsApi.page('x')).rejects.toMatchObject({ code: 'NOT_FOUND' })
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fail')))
    await expect(clubsApi.page('x')).rejects.toMatchObject({ code: 'NETWORK' })
  })

  it('posts the action body for member actions and a start-table call', async () => {
    reply(200, { data: { room_id: 'r' }, error: null })
    await clubsApi.startTable('c1')
    expect(String(vi.mocked(fetch).mock.calls[0][0])).toContain('/api/clubs/c1/tables')
    await clubsApi.member('c1', 'u1', 'approve')
    expect(vi.mocked(fetch).mock.calls[1][1]?.body).toBe('{"action":"approve"}')
  })
})

describe('withdraw', () => {
  it('sends DELETE to the join path', async () => {
    reply(200, { data: { withdrawn: true }, error: null })
    expect(await clubsApi.withdraw('c1')).toEqual({ withdrawn: true })
    const [url, init] = vi.mocked(fetch).mock.calls[0]
    expect(String(url)).toContain('/api/clubs/c1/join')
    expect(init?.method).toBe('DELETE')
  })
})

describe('club codes and error sentences', () => {
  it('normalises codes', () => {
    expect(normalizeClubCode('k7x9 2mq4')).toBe('K7X92MQ4')
    expect(normalizeClubCode('K7X-92MQ4')).toBe('K7X92MQ4')
    expect(normalizeClubCode('ABC')).toBe('')
    expect(normalizeClubCode('K7X92MQ0')).toBe('') // 0 is not in the alphabet
  })

  it('every server code has a plain sentence, and unknown ones a fallback', () => {
    for (const code of Object.keys(CLUB_ERRORS)) {
      expect(errorSentence(new ApiError(code, code, 400))).toBe(CLUB_ERRORS[code])
    }
    expect(errorSentence(new ApiError('x', 'WHAT', 500))).toBe('Something went wrong. Try again.')
    expect(errorSentence(new ApiError('x', 'WHAT', 404))).toBe('Club not found.')
  })
})
