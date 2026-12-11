import { describe, it, expect, vi, afterEach } from 'vitest'
import { ApiError } from '../lib/api'
import { friendsApi } from '../lib/friendsApi'
import { friendError } from '../components/friends/friendUi'
import { FRIEND_ERRORS } from '../config/friendsText'

vi.mock('../store/authStore', () => ({ useAuthStore: { getState: () => ({ getFreshAccessToken: async () => 'tok' }) } }))

function reply(status: number, body: unknown) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: status < 300, status, text: async () => JSON.stringify(body) }))
}
afterEach(() => { vi.unstubAllGlobals() })

describe('friendsApi', () => {
  it('sends the token and unwraps the page', async () => {
    reply(200, { data: { friends: [], requests: [], blocked: [], code: 'ABCD2345', appear_offline: false, allow_invites: true }, error: null })
    expect((await friendsApi.page()).code).toBe('ABCD2345')
    const [url, init] = vi.mocked(fetch).mock.calls[0]
    expect(String(url)).toContain('/api/friends')
    expect((init?.headers as Record<string, string>).Authorization).toBe('Bearer tok')
  })

  it('posts the request, the action and the settings', async () => {
    reply(200, { data: { sent: true }, error: null })
    await friendsApi.request({ username: 'layla' })
    await friendsApi.act('u1', 'Block')
    await friendsApi.settings({ appear_offline: true })
    const calls = vi.mocked(fetch).mock.calls
    expect(String(calls[0][0])).toContain('/api/friends/requests')
    expect(calls[0][1]?.body).toBe('{"username":"layla"}')
    expect(String(calls[1][0])).toContain('/api/friends/u1')
    expect(calls[1][1]?.body).toBe('{"action":"Block"}')
    expect(calls[2][1]?.method).toBe('PATCH')
  })

  it('maps error codes to sentences', async () => {
    reply(409, { data: null, error: { code: 'FRIENDS_FULL', message: 'x' } })
    await expect(friendsApi.request({ username: 'a' })).rejects.toMatchObject({ code: 'FRIENDS_FULL', status: 409 })
    expect(friendError(new ApiError('x', 'FRIENDS_FULL', 409))).toBe(FRIEND_ERRORS.FRIENDS_FULL)
    expect(friendError(new ApiError('x', 'WHATEVER', 429))).toBe(FRIEND_ERRORS.RATE_LIMITED)
  })
})

describe('friendsApi pulse and invites', () => {
  it('pulse posts, invite sends ids, not now deletes', async () => {
    reply(200, { data: { requests: 1, invites: [] }, error: null })
    expect((await friendsApi.pulse()).requests).toBe(1)
    await friendsApi.invite('r1', 'u1')
    await friendsApi.notNow('r1')
    const calls = vi.mocked(fetch).mock.calls
    expect(String(calls[0][0])).toContain('/api/friends/pulse')
    expect(calls[0][1]?.method).toBe('POST')
    expect(calls[1][1]?.body).toBe('{"room_id":"r1","user_id":"u1"}')
    expect(calls[2][1]?.method).toBe('DELETE')
    expect(String(calls[2][0])).toContain('/api/friends/invites/r1')
  })
})
