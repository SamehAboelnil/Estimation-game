import { expect, test, type Browser, type BrowserContext, type Page, type TestInfo, type WebSocketRoute } from '@playwright/test'
import { loginViaUi, playRoundToScoreboard, registerUser } from './helpers'

// The weekly tournament end to end: Play goes straight into a game with SamehTheBot and two bots. Server
// transport only; run the server with ROOM_TIMINGS=fast and a Redis 7.
const SERVER_URL = process.env.E2E_SERVER_URL ?? 'http://localhost:8080'
test.skip(process.env.E2E_TRANSPORT !== 'server', 'needs a real server')

const PHONE = { width: 375, height: 667 }
const DESKTOP = { width: 1280, height: 800 }
const POINTS = [10, 6, 3, 1]

interface Player { name: string; email: string; password: string; ctx: BrowserContext; page: Page }

async function newPlayer(browser: Browser, viewport: { width: number; height: number }): Promise<Player> {
  const ctx = await browser.newContext({ viewport })
  const page = await ctx.newPage()
  const u = await registerUser(SERVER_URL)
  await loginViaUi(page, u.email, u.password)
  return { name: u.username, email: u.email, password: u.password, ctx, page }
}

async function shot(p: Page, info: TestInfo, name: string): Promise<void> {
  await p.screenshot({ path: info.outputPath(`${name}.png`) })
}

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

async function openWeekly(p: Page): Promise<void> {
  await p.goto('/')
  await p.getByTestId('weekly-tile').click()
  await expect(p.getByTestId('weekly-screen')).toBeVisible()
}

/** POST /api/weekly/play with this account's own token. */
async function playRest(u: { email: string; password: string }): Promise<{ status: number; room: string }> {
  const login = await fetch(`${SERVER_URL}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: u.email, password: u.password }) })
  const token = ((await login.json()) as { data: { tokens: { access_token: string } } }).data.tokens.access_token
  const r = await fetch(`${SERVER_URL}/api/weekly/play`, { method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}' })
  const body = (await r.json()) as { data?: { room_id: string } }
  return { status: r.status, room: body.data?.room_id ?? '' }
}

/** Place of the signed-in player on the final standings and how many seats share it. */
async function myPlace(p: Page): Promise<{ rank: number; tied: number }> {
  const rows = await p.locator('[data-testid^="final-row-"]').evaluateAll((els) =>
    els.map((e) => ({ rank: Number((e as HTMLElement).dataset.rank), me: (e.textContent ?? '').includes('(You)') })),
  )
  const me = rows.find((r) => r.me)
  expect(me, 'own row on the final standings').toBeTruthy()
  return { rank: (me as { rank: number }).rank, tied: rows.filter((r) => r.rank === (me as { rank: number }).rank).length }
}

const expectedWeekly = (rank: number, tied: number): number => {
  const slice = POINTS.slice(rank - 1, rank - 1 + tied)
  return slice.reduce((a, b) => a + b, 0) / tied
}

for (const vp of [PHONE, DESKTOP]) {
  test(`weekly: Play goes straight into a bot game, refresh and Continue, finish scores the board (${vp.width}px)`, async ({ browser }, info) => {
    test.setTimeout(600_000)
    const u = await newPlayer(browser, vp)
    const p = u.page
    await openWeekly(p)
    await expect(p.getByTestId('weekly-you')).toContainText('not played')
    await expect(p.getByTestId('weekly-play')).toHaveText('Play')
    await expect(p.getByTestId('weekly-notes')).toContainText('4th place')
    await expect(p.getByTestId('weekly-notes')).toContainText('60 seconds')
    await shot(p, info, `weekly-before-${vp.width}`)
    await p.getByTestId('weekly-play').click()
    await expect(p).toHaveURL(/\/game/)
    // No waiting room, no Start button: the hand arrives, SamehTheBot and two bots sit at the table.
    await expect(p.getByTestId('my-hand')).toBeVisible({ timeout: 30_000 })
    await expect(p.getByTestId('start-now')).toHaveCount(0)
    await expect(p.getByText('SamehTheBot').first()).toBeVisible()
    await expect(p.getByText(/^Bot \d$/)).toHaveCount(2)
    await shot(p, info, `weekly-game-${vp.width}`)
    const room = await p.evaluate(() => sessionStorage.getItem('active_room_id'))

    // Refresh keeps the game; the weekly page says Continue and returns to the same room.
    await p.reload()
    await expect(p.getByTestId('my-hand').or(p.getByTestId('round-end-scoreboard'))).toBeVisible({ timeout: 20_000 })
    await p.goto('/weekly')
    await expect(p.getByTestId('weekly-play')).toHaveText('Continue')
    await shot(p, info, `weekly-continue-${vp.width}`)
    // A second Play while one runs returns the same game (UI and REST).
    const again = await playRest(u)
    expect(again.status).toBe(200)
    expect(again.room).toBe(room)
    await p.getByTestId('weekly-play').click()
    await expect(p).toHaveURL(/\/game/)
    expect(await p.evaluate(() => sessionStorage.getItem('active_room_id'))).toBe(room)
    await expect(p.getByTestId('my-hand').or(p.getByTestId('round-end-scoreboard'))).toBeVisible({ timeout: 20_000 })

    await playToGameEnd(p)
    const { rank, tied } = await myPlace(p)
    await shot(p, info, `weekly-end-${vp.width}`)
    await p.waitForTimeout(2_000)
    await p.goto('/weekly')
    const pts = expectedWeekly(rank, tied)
    const shown = pts % 1 === 0 ? String(pts) : pts.toFixed(1)
    await expect(p.getByTestId('weekly-you')).toContainText(`${shown} ${shown === '1' ? 'point' : 'points'}`, { timeout: 15_000 })
    await expect(p.getByTestId('weekly-you')).toContainText('1 game')
    await expect(p.getByTestId('weekly-row').filter({ has: p.locator('[data-me="true"]') }).or(p.locator('[data-testid="weekly-row"][data-me="true"]'))).toContainText(shown)
    await shot(p, info, `weekly-board-${vp.width}`)
    await p.reload()
    await expect(p.getByTestId('weekly-you')).toContainText('1 game')
    await expect(p.getByTestId('weekly-play')).toHaveText('Play')
    await u.ctx.close()
  })
}

test('weekly: leaving counts 1 point', async ({ browser }, info) => {
  test.setTimeout(400_000)
  const u = await newPlayer(browser, PHONE)
  const p = u.page
  await openWeekly(p)
  await p.getByTestId('weekly-play').click()
  await expect(p.getByTestId('my-hand')).toBeVisible({ timeout: 30_000 })
  await p.getByTestId('online-leave').click()
  await expect(p.getByTestId('weekly-leave-note')).toContainText('4th place')
  await shot(p, info, 'weekly-leave-dialog')
  await p.getByRole('button', { name: 'LEAVE', exact: true }).click()
  await expect(p.getByText('New Game')).toBeVisible({ timeout: 10_000 })
  // The bot finishes the game; the board then shows the leaver's single point.
  await expect(async () => {
    await p.goto('/weekly')
    await expect(p.getByTestId('weekly-you')).toContainText('1 point', { timeout: 3_000 })
  }).toPass({ timeout: 240_000, intervals: [5_000] })
  await expect(p.getByTestId('weekly-you')).toContainText('1 game')
  await shot(p, info, 'weekly-leave-board')
  await u.ctx.close()
})

// Run this one against NORMAL timings: on ROOM_TIMINGS=fast an Away seat is played by safe actions at 20 ms pace
// and the whole game can end before the 60 s takeover, so nothing would be taken over.
// The server notices a route-dropped socket only after its ~30 s heartbeat, so the 60 s takeover clock starts
// about 30 s after the drop; stay away 100 s so the seat is really Away for more than 60 s.
test('weekly: 100 s away (over 60 s Away), the bot takes over, the game does not count (D53)', async ({ browser }, info) => {
  test.setTimeout(1_500_000)
  const ctx = await browser.newContext({ viewport: PHONE })
  let offline = false
  let live: WebSocketRoute[] = []
  await ctx.routeWebSocket(/\/ws\?/, (ws) => {
    if (offline) { void ws.close({ code: 1001 }); return }
    live.push(ws, ws.connectToServer())
  })
  const p = await ctx.newPage()
  const reg = await registerUser(SERVER_URL)
  await loginViaUi(p, reg.email, reg.password)
  await p.goto('/weekly')
  await p.getByTestId('weekly-play').click()
  await expect(p.getByTestId('my-hand')).toBeVisible({ timeout: 30_000 })
  offline = true
  await ctx.setOffline(true)
  for (const ws of live) void ws.close({ code: 1001 })
  live = []
  await expect(p.getByTestId('reconnecting')).toBeVisible({ timeout: 10_000 })
  await p.waitForTimeout(100_000)
  offline = false
  await ctx.setOffline(false)
  await expect(p.getByTestId('reconnecting')).toHaveCount(0, { timeout: 30_000 })
  await shot(p, info, 'weekly-back-after-70s')
  // Control returns; the game is finished by the player but stays uncounted.
  await playToGameEnd(p)
  await p.waitForTimeout(2_000)
  await p.goto('/weekly')
  await expect(p.getByTestId('weekly-you')).toContainText('not played')
  await expect(p.getByTestId('weekly-row').filter({ hasText: 'You' })).toHaveCount(0)
  await shot(p, info, 'weekly-board-after-away')
  await ctx.close()
})
