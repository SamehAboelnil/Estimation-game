import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo } from '@playwright/test'
import { loginViaUi, playRoundToScoreboard, registerUser } from './helpers'

// Clubs end to end with real accounts in separate browser contexts. Server transport only; start the server
// with ROOM_TIMINGS=fast and a Redis 7 (streams).
const SERVER_URL = process.env.E2E_SERVER_URL ?? 'http://localhost:8080'
test.skip(process.env.E2E_TRANSPORT !== 'server', 'needs a real server')

const PHONE = { width: 375, height: 667 }
const DESKTOP = { width: 1280, height: 800 }

interface Player { name: string; email: string; password: string; ctx: BrowserContext; page: Page }

/** A fresh account in its own browser context, signed in through the login form. */
async function newPlayer(browser: Browser, viewport: { width: number; height: number }): Promise<Player> {
  const ctx = await browser.newContext({ viewport })
  const page = await ctx.newPage()
  const u = await registerUser(SERVER_URL)
  await loginViaUi(page, u.email, u.password)
  mine.push({ email: u.email, password: u.password })
  return { name: u.username, email: u.email, password: u.password, ctx, page }
}

async function shot(p: Page, info: TestInfo, name: string): Promise<void> {
  await p.screenshot({ path: info.outputPath(`${name}.png`) })
}

/** Home -> Clubs tile. */
async function openClubs(p: Page): Promise<void> {
  await p.goto('/')
  await p.getByTestId('clubs-tile').click()
  await expect(p.getByTestId('clubs-screen')).toBeVisible()
}

type Mode = 'Anyone' | 'By request' | 'Only with a code'

/** Creates a club (shuffled name) in the given join mode; resolves with its id and shown name. */
async function createClub(p: Page, mode: Mode): Promise<{ id: string; name: string }> {
  await p.getByTestId('create-club').click()
  await expect(p.getByTestId('club-settings-sheet')).toBeVisible()
  const first = (await p.getByTestId('club-preview').textContent()) ?? ''
  await p.getByTestId('shuffle').click()
  await p.getByRole('radio', { name: new RegExp(mode) }).click()
  const name = ((await p.getByTestId('club-preview').textContent()) ?? '').trim()
  expect(name.length, `shuffled name (was "${first}")`).toBeGreaterThan(3)
  await p.getByTestId('club-settings-submit').click()
  await expect(p.getByTestId('club-screen')).toBeVisible({ timeout: 10_000 })
  const id = /\/clubs\/([0-9a-f-]{36})/.exec(p.url())?.[1]
  expect(id, 'navigated to the club page').toBeTruthy()
  return { id: id as string, name }
}

async function openMembers(p: Page): Promise<void> {
  await p.getByTestId('members-button').click()
  await expect(p.getByTestId('members-sheet')).toBeVisible()
}

async function inviteCode(p: Page): Promise<string> {
  await openMembers(p)
  const code = ((await p.getByTestId('invite-code').textContent()) ?? '').trim()
  expect(code).toMatch(/^[A-Z0-9]{8}$/)
  await expect(async () => {
    await p.keyboard.press('Escape')
    await expect(p.getByTestId('members-sheet')).toBeHidden({ timeout: 1_500 })
  }).toPass({ timeout: 10_000 })
  return code
}

/** Changes who can join through the owner's settings sheet. */
async function setMode(p: Page, mode: Mode): Promise<void> {
  await p.getByTestId('club-menu').click()
  await p.getByRole('menuitem', { name: 'Club settings' }).click()
  await expect(p.getByTestId('club-settings-sheet')).toBeVisible()
  await p.getByRole('radio', { name: new RegExp(mode) }).click()
  await p.getByTestId('club-settings-submit').click()
  await expect(p.getByTestId('club-settings-sheet')).toBeHidden({ timeout: 10_000 })
}

/** Plays rounds with real clicks until the final standings show. */
async function playToGameEnd(p: Page): Promise<void> {
  for (let r = 1; r <= 18; r++) {
    if (await p.getByTestId('game-end-scoreboard').isVisible()) return
    await playRoundToScoreboard(p, { budgetMs: 180_000 }).catch(async (e) => {
      if (await p.getByTestId('game-end-scoreboard').isVisible()) return
      throw e
    })
    if (await p.getByTestId('game-end-scoreboard').isVisible()) return
    await expect(p.getByTestId('round-end-scoreboard')).toBeHidden({ timeout: 60_000 }).catch(() => undefined)
  }
  await expect(p.getByTestId('game-end-scoreboard')).toBeVisible({ timeout: 60_000 })
}

/** Accounts this test created; afterEach deletes every club they still own (only ours). */
const mine: { email: string; password: string }[] = []
test.afterEach(async () => {
  const accounts = mine.splice(0)
  for (const u of accounts) {
    const login = await fetch(`${SERVER_URL}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(u) })
    if (!login.ok) continue
    const token = ((await login.json()) as { data: { tokens: { access_token: string } } }).data.tokens.access_token
    const h = { Authorization: `Bearer ${token}` }
    const list = (await (await fetch(`${SERVER_URL}/api/clubs`, { headers: h })).json()) as { data: { mine: { id: string; mine: string }[] } }
    for (const c of list.data.mine) if (c.mine === 'Owner') await fetch(`${SERVER_URL}/api/clubs/${c.id}`, { method: 'DELETE', headers: h })
  }
})

for (const vp of [PHONE, DESKTOP]) {
  test(`club joins: public list, request approve/decline, private link, outsider (${vp.width}px)`, async ({ browser }, info) => {
    test.setTimeout(240_000)
    const a = await newPlayer(browser, vp)
    const p = a.page

    // Empty state, create with Shuffle, one-person club page.
    await openClubs(p)
    await expect(p.getByTestId('my-club-row')).toHaveCount(0)
    await expect(p.getByTestId('create-club')).toBeVisible()
    await shot(p, info, `a-clubs-${vp.width}`)
    const club = await createClub(p, 'Anyone')
    await expect(p.getByTestId('members-button')).toContainText('(1)')
    await p.getByRole('tab', { name: 'Rank' }).click()
    await expect(p.getByTestId('rank-row')).toHaveCount(1)
    await expect(p.getByTestId('rank-row')).toContainText(a.name)
    await expect(p.getByTestId('rank-alone')).toBeVisible()
    await p.getByRole('tab', { name: 'Tables' }).click()
    await shot(p, info, `a-club-${vp.width}`)
    // Refresh keeps the page.
    await p.reload()
    await expect(p.getByTestId('members-button')).toContainText('(1)')

    // B joins through the public list at once.
    const b = await newPlayer(browser, vp)
    await openClubs(b.page)
    const rowFor = (pl: Page, owner: string) => pl.getByTestId('find-club-row').filter({ hasText: owner })
    await expect(rowFor(b.page, a.name)).toBeVisible({ timeout: 10_000 })
    await shot(b.page, info, `b-find-${vp.width}`)
    await rowFor(b.page, a.name).getByRole('button', { name: 'Join' }).click()
    await expect(b.page).toHaveURL(new RegExp(`/clubs/${club.id}`))
    await expect(b.page.getByTestId('members-button')).toContainText('(2)')
    await b.page.reload()
    await expect(b.page.getByTestId('members-button')).toContainText('(2)')

    // By request: C asks and is approved, D asks and is declined (quietly).
    await setMode(p, 'By request')
    const c = await newPlayer(browser, vp)
    const d = await newPlayer(browser, vp)
    for (const q of [c, d]) {
      await openClubs(q.page)
      await expect(rowFor(q.page, a.name)).toBeVisible({ timeout: 10_000 })
      await rowFor(q.page, a.name).getByRole('button', { name: 'Ask' }).click()
      await expect(rowFor(q.page, a.name)).toContainText('Asked')
    }
    await c.page.reload()
    await expect(rowFor(c.page, a.name)).toContainText('Asked')
    await p.reload()
    await openMembers(p)
    await expect(p.getByTestId('requests')).toBeVisible()
    await shot(p, info, `a-requests-${vp.width}`)
    const reqC = p.getByTestId('requests').locator('li, div').filter({ hasText: c.name }).filter({ has: p.getByRole('button', { name: 'Say yes' }) }).last()
    await reqC.getByRole('button', { name: 'Say yes' }).click()
    const reqD = p.getByTestId('requests').locator('li, div').filter({ hasText: d.name }).filter({ has: p.getByRole('button', { name: 'Say no' }) }).last()
    await reqD.getByRole('button', { name: 'Say no' }).click()
    await expect(p.getByTestId('member-list')).toContainText(c.name)
    await expect(p.getByTestId('member-list')).not.toContainText(d.name)
    await p.keyboard.press('Escape')
    // C is in; D sees no decline message and is not a member.
    await c.page.goto('/clubs')
    await expect(c.page.getByTestId('my-club-row')).toHaveCount(1)
    await d.page.goto('/clubs')
    await expect(d.page.getByTestId('my-club-row')).toHaveCount(0)
    await expect(d.page.getByText(/declin|rejected|no longer|denied/i)).toHaveCount(0)
    await shot(d.page, info, `d-after-decline-${vp.width}`)
    await d.page.goto(`/clubs/${club.id}`)
    await expect(d.page.getByTestId('not-in-club')).toBeVisible()

    // Private: invite link. E is signed out, opens the link, registers, lands on the join page and joins.
    await setMode(p, 'Only with a code')
    const code = await inviteCode(p)
    const eCtx = await browser.newContext({ viewport: vp })
    const e = await eCtx.newPage()
    await e.goto(`/club/join/${code}`)
    await expect(e).toHaveURL(/\/auth/)
    await e.getByRole('button', { name: 'Sign Up', exact: true }).first().click()
    const rand = Math.random().toString(36).slice(2, 10)
    await e.getByPlaceholder('Enter your nickname').fill(`e2e_${rand}`)
    await e.getByPlaceholder('your@email.com').fill(`e2e_${rand}@example.com`)
    await e.getByPlaceholder('••••••••').fill('Passw0rd!e2e')
    await e.getByRole('button', { name: 'Avatar 1', exact: true }).click()
    await shot(e, info, `e-signup-${vp.width}`)
    await e.locator('button[type="submit"]').click()
    await expect(e.getByTestId('join-club-screen')).toBeVisible({ timeout: 20_000 })
    await shot(e, info, `e-join-${vp.width}`)
    await e.getByTestId('join-club').click()
    await expect(e).toHaveURL(new RegExp(`/clubs/${club.id}`), { timeout: 10_000 })
    // Typing the code on /clubs works for a friend too (B is already in: goes straight to the club).
    await openClubs(b.page)
    await b.page.getByTestId('club-code-input').fill(code.toLowerCase())
    await b.page.getByTestId('club-code-open').click()
    await expect(b.page).toHaveURL(new RegExp(`/clubs/${club.id}`))

    // Outsider F: the private club is not listed, a wrong code says "not found", the page and its table are closed.
    const f = await newPlayer(browser, vp)
    await openClubs(f.page)
    await expect(f.page.getByTestId('find-club-row').filter({ hasText: a.name })).toHaveCount(0)
    await f.page.goto('/club/join/ZZZZZZZZ')
    await expect(f.page.getByTestId('join-not-found')).toBeVisible()
    await f.page.goto(`/clubs/${club.id}`)
    await expect(f.page.getByTestId('not-in-club')).toBeVisible()
    await shot(f.page, info, `f-outsider-${vp.width}`)
    // A club table's URL: A opens a table; F cannot join it by URL.
    await p.goto(`/clubs/${club.id}`)
    await p.getByTestId('start-table').click()
    await expect(p).toHaveURL(/\/game/)
    const roomId = await p.evaluate(() => sessionStorage.getItem('active_room_id'))
    expect(roomId).toBeTruthy()
    await f.page.goto(`/join/${roomId}`)
    await expect(f.page.getByText('Could not join')).toBeVisible({ timeout: 10_000 })
    await shot(f.page, info, `f-table-url-${vp.width}`)
    const fLogin = await fetch(`${SERVER_URL}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: f.email, password: f.password }) })
    const fTok = ((await fLogin.json()) as { data: { tokens: { access_token: string } } }).data.tokens.access_token
    const joinRes = await fetch(`${SERVER_URL}/api/rooms/${roomId}/join`, { method: 'POST', headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${fTok}` }, body: JSON.stringify({ username: 'x' }) })
    const res = { status: joinRes.status, body: await joinRes.text() }
    expect([403, 404]).toContain(res.status)
    expect(res.body).not.toContain(club.id)

    for (const x of [a, b, c, d, f]) await x.ctx.close()
    await eCtx.close()
  })
}

/** Placement points: 1st 3, 2nd 2, 3rd 1, 4th 0; seats with equal scores share the average of their places. */
function expectedPoints(scores: number[]): number[] {
  const table = [3, 2, 1, 0]
  return scores.map((s) => {
    const better = scores.filter((x) => x > s).length
    const tied = scores.filter((x) => x === s).length
    const slice = table.slice(better, better + tied)
    return slice.reduce((a, b) => a + b, 0) / tied
  })
}

test('club games: solo vs bots is history only; two members at one table are ranked', async ({ browser }, info) => {
  test.setTimeout(1_200_000)
  const a = await newPlayer(browser, PHONE)
  const b = await newPlayer(browser, PHONE)
  await openClubs(a.page)
  const club = await createClub(a.page, 'Anyone')
  await openClubs(b.page)
  await b.page.getByTestId('find-club-row').filter({ hasText: a.name }).getByRole('button', { name: 'Join' }).click()
  await expect(b.page).toHaveURL(new RegExp(`/clubs/${club.id}`))

  // 1. One-person start: "Start now with bots" gives a game at once, SamehTheBot sits at it.
  await a.page.getByTestId('start-table').click()
  await expect(a.page).toHaveURL(/\/game/)
  await shot(a.page, info, 'a-solo-waiting')
  const t0 = Date.now()
  await a.page.getByTestId('start-now').click()
  await expect(a.page.getByTestId('my-hand')).toBeVisible({ timeout: 40_000 })
  expect(Date.now() - t0, 'Start now starts the game quickly').toBeLessThan(40_000)
  await expect(a.page.getByText('SamehTheBot').first()).toBeVisible()
  await playToGameEnd(a.page)
  await shot(a.page, info, 'a-solo-end')

  await a.page.goto(`/clubs/${club.id}`)
  await a.page.getByRole('tab', { name: 'History' }).click()
  await expect(a.page.getByTestId('history-row')).toHaveCount(1, { timeout: 15_000 })
  await expect(a.page.getByTestId('history-row').first()).toContainText('vs bots')
  await expect(a.page.getByTestId('history-row').first()).toContainText('SamehTheBot')
  await shot(a.page, info, 'a-history-solo')
  await a.page.getByRole('tab', { name: 'Rank' }).click()
  await expect(a.page.getByTestId('rank-row').filter({ hasText: a.name })).toContainText('0')
  const soloRow = ((await a.page.getByTestId('rank-row').filter({ hasText: a.name }).innerText()) ?? '').split(/\s+/)
  expect(soloRow, 'solo game gives no rank points: games and points are 0').toEqual(expect.arrayContaining(['0']))
  await a.page.reload()
  await a.page.getByRole('tab', { name: 'History' }).click()
  await expect(a.page.getByTestId('history-row')).toHaveCount(1)

  // 2. Both sit at the same table.
  await a.page.getByTestId('start-table').click()
  await expect(a.page).toHaveURL(/\/game/)
  await b.page.goto(`/clubs/${club.id}`)
  const row = b.page.getByTestId('table-row').first()
  await expect(row).toBeVisible({ timeout: 15_000 })
  await expect(row).toContainText(a.name)
  await shot(b.page, info, 'b-tables')
  await row.getByRole('button', { name: 'Join' }).click()
  await expect(b.page).toHaveURL(/\/game/)
  await expect(b.page.getByTestId('waiting-for-host')).toBeVisible({ timeout: 15_000 })
  await shot(b.page, info, 'b-waiting-for-host')
  await a.page.getByTestId('start-now').click()
  await expect(a.page.getByTestId('my-hand')).toBeVisible({ timeout: 40_000 })
  await expect(b.page.getByTestId('my-hand')).toBeVisible({ timeout: 40_000 })
  await Promise.all([playToGameEnd(a.page), playToGameEnd(b.page)])

  // History has both games; the newest is not "vs bots"; rank has points for both and no bots.
  await a.page.goto(`/clubs/${club.id}`)
  await a.page.getByRole('tab', { name: 'History' }).click()
  await expect(a.page.getByTestId('history-row')).toHaveCount(2, { timeout: 15_000 })
  const newest = a.page.getByTestId('history-row').first()
  await expect(newest).not.toContainText('vs bots')
  const entries = await newest.locator('p span').allInnerTexts()
  const scores = entries.map((t) => Number(/(-?\d+)\s*$/.exec(t)?.[1] ?? 'NaN'))
  const exp = expectedPoints(scores)
  await shot(a.page, info, 'a-history-two')
  await a.page.getByRole('tab', { name: 'Rank' }).click()
  await expect(a.page.getByTestId('rank-row')).toHaveCount(2)
  await expect(a.page.getByTestId('rank-row').filter({ hasText: 'SamehTheBot' })).toHaveCount(0)
  await expect(a.page.getByTestId('rank-row').filter({ hasText: /Bot \d/ })).toHaveCount(0)
  for (const p of [a, b]) {
    const idx = entries.findIndex((t) => t.includes(p.name))
    expect(idx, `${p.name} is in the history row`).toBeGreaterThanOrEqual(0)
    const cells = (await a.page.getByTestId('rank-row').filter({ hasText: p.name }).locator('td').allInnerTexts()).map((t) => t.trim())
    // columns: place, name, games, wins, points
    expect(Number(cells[2]), `${p.name} games`).toBe(1)
    expect(Number(cells[4]), `${p.name} points`).toBe(exp[idx])
  }
  await shot(a.page, info, 'a-rank')
  await b.page.goto(`/clubs/${club.id}`)
  await b.page.getByRole('tab', { name: 'Rank' }).click()
  await expect(b.page.getByTestId('rank-row')).toHaveCount(2)
  await shot(b.page, info, 'b-rank')
  await a.page.setViewportSize(DESKTOP)
  await shot(a.page, info, 'a-rank-1280')
  for (const x of [a, b]) await x.ctx.close()
})

for (const vp of [PHONE, DESKTOP]) {
  // Needs normal timings (60 s bot fill) so the table stays waiting while members come and go.
test(`club management: remove a seated member, make owner, leave, delete, refresh, sign out (${vp.width}px)`, async ({ browser }, info) => {
    test.setTimeout(300_000)
    const a = await newPlayer(browser, vp)
    const b = await newPlayer(browser, vp)
    const c = await newPlayer(browser, vp)
    await openClubs(a.page)
    const club = await createClub(a.page, 'Anyone')
    for (const q of [b, c]) {
      await openClubs(q.page)
      await q.page.getByTestId('find-club-row').filter({ hasText: a.name }).getByRole('button', { name: 'Join' }).click()
      await expect(q.page).toHaveURL(new RegExp(`/clubs/${club.id}`))
    }

    // C sits at A's waiting table, then A removes C from the club.
    await a.page.goto(`/clubs/${club.id}`)
    await a.page.getByTestId('start-table').click()
    await expect(a.page).toHaveURL(/\/game/)
    await c.page.goto(`/clubs/${club.id}`)
    const row = c.page.getByTestId('table-row').first()
    await expect(row).toBeVisible({ timeout: 15_000 })
    await row.getByRole('button', { name: 'Join' }).click()
    await expect(c.page).toHaveURL(/\/game/)
    await expect(c.page.getByTestId('waiting-table').or(c.page.getByTestId('invite-table'))).toBeVisible({ timeout: 15_000 })
    await a.page.goto(`/clubs/${club.id}`)
    await a.page.reload()
    await expect(a.page.getByTestId('table-row').first()).toContainText('2 seats free', { timeout: 15_000 })
    await openMembers(a.page)
    await shot(a.page, info, `a-members-${vp.width}`)
    await a.page.getByRole('button', { name: `More for ${c.name}` }).click()
    await a.page.getByRole('menuitem', { name: 'Remove from club' }).click()
    await expect(a.page.getByTestId('confirm-text')).toContainText(c.name)
    await a.page.getByRole('button', { name: 'Remove', exact: true }).click()
    await expect(a.page.getByTestId('member-list')).not.toContainText(c.name)
    await a.page.keyboard.press('Escape')
    // While C is still on the table page, the seat is freed on the server side (not just by C leaving).
    await a.page.reload()
    await expect.soft(a.page.getByTestId('table-row').first(), 'removed member still seated at the club table').toContainText('3 seats free', { timeout: 15_000 })
    await c.page.waitForTimeout(2_000)
    await shot(c.page, info, `c-table-after-removal-${vp.width}`)
    // C can no longer open the club.
    await c.page.goto(`/clubs/${club.id}`)
    await expect(c.page.getByTestId('not-in-club')).toBeVisible()
    await shot(c.page, info, `c-removed-${vp.width}`)
    // Blocked: C cannot come back through the public list (or the club shows no "Join" for C).
    await openClubs(c.page)
    const again = c.page.getByTestId('find-club-row').filter({ hasText: a.name })
    if ((await again.count()) > 0) {
      await again.getByRole('button', { name: 'Join' }).click()
      await expect(c.page.getByTestId('clubs-notice').or(c.page.getByTestId('not-in-club'))).toBeVisible({ timeout: 10_000 })
    }
    await expect(c.page.getByTestId('my-club-row')).toHaveCount(0)

    // Make B the owner; A is then a member.
    await openMembers(a.page)
    await a.page.getByRole('button', { name: `More for ${b.name}` }).click()
    await a.page.getByRole('menuitem', { name: 'Make owner' }).click()
    await a.page.getByRole('button', { name: 'Make owner', exact: true }).click()
    await expect(a.page.getByTestId('member-list').locator('li').filter({ hasText: b.name })).toContainText('Owner')
    await a.page.keyboard.press('Escape')
    await a.page.reload()
    await a.page.getByTestId('club-menu').click()
    await expect(a.page.getByRole('menuitem', { name: 'Club settings' })).toHaveCount(0)
    await expect(a.page.getByRole('menuitem', { name: 'Delete club' })).toHaveCount(0)
    // A leaves (confirm), B deletes (confirm).
    await a.page.getByRole('menuitem', { name: 'Leave club' }).click()
    await a.page.getByRole('button', { name: 'Leave', exact: true }).click()
    await expect(a.page).toHaveURL(/\/clubs$/)
    await expect(a.page.getByTestId('my-club-row')).toHaveCount(0)
    await b.page.goto(`/clubs/${club.id}`)
    await expect(b.page.getByTestId('members-button')).toContainText('(1)', { timeout: 15_000 })
    await b.page.getByTestId('club-menu').click()
    await b.page.getByRole('menuitem', { name: 'Delete club' }).click()
    await b.page.getByRole('button', { name: 'Delete', exact: true }).click()
    await expect(b.page).toHaveURL(/\/clubs$/)
    await a.page.goto(`/clubs/${club.id}`)
    await expect(a.page.getByTestId('not-in-club')).toBeVisible()
    await a.page.goto('/club/join/ZZZZZZZZ')
    await expect(a.page.getByTestId('join-not-found')).toBeVisible()

    // Sign out, then another account in the same browser sees none of A's clubs.
    const z = await createClub(await (async () => { await openClubs(a.page); return a.page })(), 'Anyone')
    await a.page.reload()
    await expect(a.page.getByTestId('members-button')).toBeVisible()
    await a.page.goto('/clubs')
    await expect(a.page.getByTestId('my-club-row')).toHaveCount(1)
    await a.page.goto('/profile')
    await a.page.getByRole('button', { name: 'Manage Account' }).click()
    await a.page.getByText('Sign Out').click()
    await expect(a.page.getByRole('button', { name: 'Login', exact: true }).first()).toBeVisible({ timeout: 15_000 })
    const f = await registerUser(SERVER_URL)
    mine.push({ email: f.email, password: f.password })
    await loginViaUi(a.page, f.email, f.password)
    await openClubs(a.page)
    await expect(a.page.getByTestId('my-club-row')).toHaveCount(0)
    await a.page.goto(`/clubs/${z.id}`)
    await expect(a.page.getByTestId('not-in-club')).toBeVisible()
    await shot(a.page, info, `other-account-${vp.width}`)
    for (const x of [a, b, c]) await x.ctx.close()
  })
}
