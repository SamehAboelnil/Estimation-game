import type { Page, Route } from '@playwright/test'

/** What the mocked server tells the browser. */
export interface MockOptions {
  /** Refresh tokens the server accepts (each is consumed on use, like the real rotation). */
  validRefreshTokens: string[]
  /** Seats of the RoomState pushed on every WebSocket connect. */
  seats: unknown[]
  /** Make /auth/refresh fail like a dead network. */
  refreshNetworkDown?: boolean
}

/** Counters and logs the specs assert on. */
export interface MockLog {
  refreshCalls: number
  refreshRejected: number
  joins: string[]
  wsUrls: string[]
  navigations: string[]
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-headers': '*',
  'access-control-allow-methods': '*',
}

const USER = {
  id: 'u1', username: 'Ann', email: 'ann@example.com', avatar_url: null, tier: 'free', online_status: 'online',
  xp: 0, level: 1, coins: 0, games_played: 0, win_lose_ratio: 0, best_streak: 0, linked_providers: [],
}

function jwt(): string {
  const b64 = (o: object): string => Buffer.from(JSON.stringify(o)).toString('base64')
  return `${b64({ alg: 'HS256' })}.${b64({ sub: 'u1', exp: Math.floor(Date.now() / 1000) + 3600 })}.sig`
}

async function json(route: Route, status: number, body: unknown): Promise<void> {
  await route.fulfill({ status, contentType: 'application/json', headers: CORS, body: JSON.stringify(body) })
}

/** Mocks /auth/*, /api/rooms/* and the room WebSocket; no real server needed. */
export async function mockServer(page: Page, o: MockOptions): Promise<MockLog> {
  const log: MockLog = { refreshCalls: 0, refreshRejected: 0, joins: [], wsUrls: [], navigations: [] }
  const valid = new Set(o.validRefreshTokens)
  let rotation = 0
  page.on('framenavigated', (f) => { if (f === page.mainFrame()) log.navigations.push(new URL(f.url()).pathname) })

  await page.route(/\/auth\/(refresh|me)$/, async (route) => {
    const req = route.request()
    if (req.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    if (req.url().endsWith('/auth/me')) return json(route, 200, { data: USER, error: null })
    log.refreshCalls += 1
    if (o.refreshNetworkDown) return route.abort('connectionrefused')
    const sent = (JSON.parse(req.postData() ?? '{}') as { refresh_token?: string }).refresh_token ?? ''
    if (!valid.delete(sent)) {
      log.refreshRejected += 1
      return json(route, 401, { data: null, error: { code: 'UNAUTHORIZED', message: 'invalid refresh token' } })
    }
    const next = `rt-${++rotation}`
    valid.add(next)
    return json(route, 200, { data: { access_token: jwt(), refresh_token: next }, error: null })
  })

  await page.route(/\/api\/rooms\/[^/]+\/join$/, async (route) => {
    if (route.request().method() === 'OPTIONS') return route.fulfill({ status: 204, headers: CORS })
    const id = route.request().url().split('/').slice(-2)[0]
    log.joins.push(id)
    return json(route, 200, { data: { room_id: id, slot: 1, invite_code: null }, error: null })
  })

  await page.routeWebSocket(/\/ws\?/, (ws) => {
    log.wsUrls.push(ws.url())
    ws.send(JSON.stringify({
      type: 'RoomState',
      payload: { room_id: 'room-1', status: 'Waiting', seats: o.seats, private: false, invite_code: null, turn_seconds: 10, starts_in_ms: null, host: null, bots_in_ms: null, start_in_ms: null },
    }))
  })
  return log
}

/** Puts a refresh token (and optionally a remembered room) in storage before the app loads. */
export async function seedStorage(page: Page, refreshToken: string | null, roomId: string | null): Promise<void> {
  await page.addInitScript(([rt, room]) => {
    if (sessionStorage.getItem('__seeded') === null) {
      sessionStorage.setItem('__seeded', '1')
      if (room !== null) sessionStorage.setItem('active_room_id', room)
      if (rt !== null && localStorage.getItem('refresh_token') === null) localStorage.setItem('refresh_token', rt)
    }
  }, [refreshToken, roomId] as [string | null, string | null])
}
