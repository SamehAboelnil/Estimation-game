import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test'
import { loginViaUi, registerUser } from './helpers'

// Friends end to end: two real accounts in separate browser contexts. Server transport only.
const SERVER_URL = process.env.E2E_SERVER_URL ?? 'http://localhost:8080'
test.skip(process.env.E2E_TRANSPORT !== 'server', 'needs a real server')

const PHONE = { width: 375, height: 667 }
const DESKTOP = { width: 1280, height: 800 }

interface Player { name: string; token: string; ctx: BrowserContext; page: Page }
const mine: { email: string; password: string }[] = []

async function newPlayer(browser: Browser, viewport: { width: number; height: number }): Promise<Player> {
  const ctx = await browser.newContext({ viewport })
  const page = await ctx.newPage()
  const u = await registerUser(SERVER_URL)
  mine.push({ email: u.email, password: u.password })
  await loginViaUi(page, u.email, u.password)
  const login = await fetch(`${SERVER_URL}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u.email, password: u.password }) })
  const token = ((await login.json()) as { data: { tokens: { access_token: string } } }).data.tokens.access_token
  return { name: u.username, token, ctx, page }
}

async function shot(p: Page, info: TestInfo, name: string): Promise<void> {
  await p.screenshot({ path: info.outputPath(`${name}.png`) })
}

async function openFriends(p: Page): Promise<void> {
  await p.goto('/')
  await p.getByTestId('friends-tile').click()
  await expect(p.getByTestId('friends-screen')).toBeVisible()
  await expect(p.getByTestId('link-text')).toBeVisible()
}

/** Leaves no friend data behind: removes friends, declines requests, unblocks, for each account we made. */
test.afterEach(async () => {
  for (const u of mine.splice(0)) {
    const login = await fetch(`${SERVER_URL}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(u) })
    if (!login.ok) continue
    const token = ((await login.json()) as { data: { tokens: { access_token: string } } }).data.tokens.access_token
    const h = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }
    const page = (await (await fetch(`${SERVER_URL}/api/friends`, { headers: h })).json()) as {
      data: { friends: { person: { user_id: string } }[]; requests: { user_id: string }[]; blocked: { user_id: string }[] }
    }
    const act = (id: string, action: string) => fetch(`${SERVER_URL}/api/friends/${id}`, { method: 'POST', headers: h, body: JSON.stringify({ action }) })
    for (const f of page.data.friends) await act(f.person.user_id, 'Remove')
    for (const r of page.data.requests) await act(r.user_id, 'Decline')
    for (const b of page.data.blocked) await act(b.user_id, 'Unblock')
  }
})

for (const vp of [PHONE, DESKTOP]) {
  test(`friends: add by name, accept, see each other, remove (${vp.width}px)`, async ({ browser }, info) => {
    test.setTimeout(180_000)
    const a = await newPlayer(browser, vp)
    const b = await newPlayer(browser, vp)

    // A: empty list, add B by exact name; an unknown name says the same thing.
    await openFriends(a.page)
    await expect(a.page.getByTestId('friends-empty')).toBeVisible()
    await shot(a.page, info, `a-empty-${vp.width}`)
    await a.page.getByTestId('add-name').fill('no_such_person_zz')
    await a.page.getByTestId('add-submit').click()
    await expect(a.page.getByTestId('add-notice')).toHaveText('Request sent')
    await a.page.getByTestId('add-name').fill(b.name.toUpperCase())
    await a.page.getByTestId('add-submit').click()
    await expect(a.page.getByTestId('add-notice')).toHaveText('Request sent')

    // B: the Home tile shows one request; accept it.
    await b.page.goto('/')
    await expect(b.page.getByTestId('friends-dot')).toHaveText('1')
    await b.page.getByTestId('friends-tile').click()
    await expect(b.page.getByTestId('request-row')).toContainText(a.name)
    await shot(b.page, info, `b-request-${vp.width}`)
    await b.page.getByTestId('accept').click()
    await expect(b.page.getByTestId('friend-row')).toContainText(a.name)
    await expect(b.page.getByTestId('request-row')).toHaveCount(0)

    // A sees B too.
    await a.page.reload()
    await expect(a.page.getByTestId('friend-row')).toContainText(b.name)
    await shot(a.page, info, `a-friends-${vp.width}`)

    // A removes B (confirm), then B no longer lists A.
    await a.page.getByTestId('friend-menu').click()
    await a.page.getByTestId('friend-remove').click()
    await a.page.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(a.page.getByTestId('friends-empty')).toBeVisible()
    await b.page.reload()
    await expect(b.page.getByTestId('friends-empty')).toBeVisible()

    await a.ctx.close()
    await b.ctx.close()
  })
}

/** REST call as a player. */
async function rest(p: Player, method: string, path: string, body?: unknown): Promise<{ status: number; json: { data?: Record<string, unknown> } }> {
  const res = await fetch(`${SERVER_URL}${path}`, { method, headers: { Authorization: `Bearer ${p.token}`, 'Content-Type': 'application/json' }, body: body === undefined ? undefined : JSON.stringify(body) })
  return { status: res.status, json: (await res.json().catch(() => ({}))) as { data?: Record<string, unknown> } }
}

for (const vp of [PHONE, DESKTOP]) {
  test(`friends: online, invite banner, join, playing (${vp.width}px)`, async ({ browser }, info) => {
    test.setTimeout(180_000)
    const a = await newPlayer(browser, vp)
    const b = await newPlayer(browser, vp)
    // Friends by REST (the UI path is the other test).
    expect((await rest(a, 'POST', '/api/friends/requests', { username: b.name })).status).toBe(200)
    const befriended = await rest(b, 'GET', '/api/friends')
    const aId = (befriended.json.data?.requests as { user_id: string }[])[0].user_id
    expect((await rest(b, 'POST', `/api/friends/${aId}`, { action: 'Accept' })).status).toBe(200)

    // A is on Home (the pulse runs there): B sees A Online.
    await a.page.goto('/')
    await expect(a.page.getByText('New Game')).toBeVisible()
    await openFriends(b.page)
    await expect(b.page.getByTestId('friend-row')).toContainText(a.name)
    await expect(b.page.getByTestId('friend-status')).toHaveText('Online')

    // B opens a private waiting room and invites A (the Invite button is F3; the call is the same).
    const room = await rest(b, 'POST', '/api/rooms', { is_private: true, turn_seconds: 10 })
    const roomId = room.json.data?.room_id as string
    expect(roomId).toBeTruthy()
    const friendsB = (await rest(b, 'GET', '/api/friends')).json.data as { friends: { person: { user_id: string }; can_invite: boolean }[] }
    // B sits in a room itself, so A is invitable (A is the one with can_invite): check from A's side.
    const friendsA = (await rest(a, 'GET', '/api/friends')).json.data as { friends: { can_invite: boolean }[] }
    expect(friendsA.friends[0].can_invite).toBe(false) // B is seated in a waiting room
    expect(friendsB.friends[0].can_invite).toBe(true)
    expect((await rest(b, 'POST', '/api/friends/invites', { room_id: roomId, user_id: friendsB.friends[0].person.user_id })).status).toBe(200)

    // A's banner shows within one pulse; refresh to pulse at once.
    await a.page.reload()
    await expect(a.page.getByTestId('invite-text')).toHaveText(`${b.name} invites you`, { timeout: 20_000 })
    await expect(a.page.getByText('New Game')).toBeVisible({ timeout: 10_000 }) // splash is over
    await shot(a.page, info, `a-banner-${vp.width}`)
    await a.page.getByTestId('invite-join').click()
    await expect(a.page).toHaveURL(/\/game/, { timeout: 20_000 })
    await expect(a.page.getByTestId('invite-banner')).toHaveCount(0)

    // Both are seated; B starts with bots; B's Friends page now says A is Playing.
    await expect.poll(async () => ((await rest(b, 'GET', `/api/rooms/${roomId}`)).json.data?.player_count as number) ?? 0, { timeout: 15_000 }).toBe(2)
    expect((await rest(b, 'POST', `/api/rooms/${roomId}/start`)).status).toBe(200)
    await expect.poll(async () => {
      const f = (await rest(b, 'GET', '/api/friends')).json.data as { friends: { status: string }[] }
      return f.friends[0].status
    }, { timeout: 15_000 }).toBe('Playing')
    await openFriends(b.page)
    await expect(b.page.getByTestId('friend-status')).toHaveText('Playing')
    await shot(b.page, info, `b-playing-${vp.width}`)

    await a.ctx.close()
    await b.ctx.close()
  })
}

test('friends: invite from the waiting room (375px)', async ({ browser }, info) => {
  test.setTimeout(180_000)
  const a = await newPlayer(browser, PHONE)
  const b = await newPlayer(browser, PHONE)
  expect((await rest(a, 'POST', '/api/friends/requests', { username: b.name })).status).toBe(200)
  const aId = ((await rest(b, 'GET', '/api/friends')).json.data?.requests as { user_id: string }[])[0].user_id
  await rest(b, 'POST', `/api/friends/${aId}`, { action: 'Accept' })
  await a.page.goto('/') // A is on Home: online
  await expect(a.page.getByText('New Game')).toBeVisible()

  // B opens a public table and taps Invite: A is listed.
  const roomId = (await rest(b, 'POST', '/api/rooms', { is_private: true, turn_seconds: 10 })).json.data?.room_id as string
  await b.page.goto(`/join/${roomId}`) // re-entry to my own table
  await expect(b.page.getByTestId('waiting-table')).toBeVisible({ timeout: 20_000 })
  await b.page.getByTestId('invite-button').click()
  await expect(b.page.getByTestId('invite-friend-row')).toContainText(a.name, { timeout: 20_000 })
  await shot(b.page, info, 'b-invite-friends-375')
  await b.page.getByTestId('invite-friend').click()
  await expect(b.page.getByTestId('invite-friend')).toHaveText('Invited')

  // A: banner within a pulse, Join seats A at B's table.
  await a.page.reload()
  await expect(a.page.getByTestId('invite-text')).toHaveText(`${b.name} invites you`, { timeout: 20_000 })
  await a.page.getByTestId('invite-join').click()
  await expect(a.page).toHaveURL(/\/game/, { timeout: 20_000 })
  await expect.poll(async () => {
    const f = (await rest(b, 'GET', '/api/friends')).json.data as { friends: { can_invite: boolean }[] }
    return f.friends[0].can_invite
  }).toBe(false)
  await a.ctx.close()
  await b.ctx.close()
})
