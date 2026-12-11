import { expect, test, type BrowserContext, type Page, type WebSocketRoute } from '@playwright/test'
import { createPublicGame, loginViaUi, playRoundToScoreboard, registerUser } from './helpers'

// Player scenarios 1-4 of docs/product/test-scenarios.md. Server transport only; the server should run
// with ROOM_TIMINGS=fast (bots fast, takeover still 60 s).
const SERVER_URL = process.env.E2E_SERVER_URL ?? 'http://localhost:8080'
test.skip(process.env.E2E_TRANSPORT !== 'server', 'needs a real server')

const SUIT_ORDER = ['Spades', 'Hearts', 'Clubs', 'Diamonds']
const RANK_ORDER = ['Ace', 'King', 'Queen', 'Jack', 'Ten', 'Nine', 'Eight', 'Seven', 'Six', 'Five', 'Four', 'Three', 'Two']
/** Own-turn controls in the order the shared play loop uses them. */
const CONTROLS = ['dash-no', 'bid-pass', 'confirm-bid', 'est-num-', 'hand-card-']

async function startGame(page: Page): Promise<{ email: string; password: string }> {
  const user = await registerUser(SERVER_URL)
  await loginViaUi(page, user.email, user.password)
  await createPublicGame(page)
  await expect(page.getByTestId('my-hand')).toBeVisible({ timeout: 100_000 })
  return user
}

/** The test id of an enabled own-turn control, or null. */
async function ownControl(page: Page): Promise<string | null> {
  return page.evaluate((order) => {
    for (const id of order) {
      const nodes = Array.from(document.querySelectorAll<HTMLElement>(id.endsWith('-') ? `[data-testid^="${id}"]` : `[data-testid="${id}"]`))
      const hit = nodes.find((n) => !(n as HTMLButtonElement).disabled && n.getAttribute('aria-disabled') !== 'true' && getComputedStyle(n).opacity !== '0.45')
      if (hit) return hit.dataset.testid ?? null
    }
    return null
  }, CONTROLS)
}

/** Seconds on the own deadline ring, or null when there is none. */
async function ownSeconds(page: Page): Promise<number | null> {
  const t = page.getByTestId('deadline-seconds').first()
  if ((await t.count()) === 0) return null
  const m = /(\d+)s/.exec((await t.textContent()) ?? '')
  return m ? Number(m[1]) : null
}

/** Waits for an own turn with a running ring at or below `maxSeconds`; returns the seconds seen. */
async function waitOwnTurn(page: Page, maxSeconds: number): Promise<number> {
  const end = Date.now() + 90_000
  while (Date.now() < end) {
    const s = await ownSeconds(page)
    if (s !== null && s <= maxSeconds && s >= 3 && (await ownControl(page)) !== null) return s
    await page.waitForTimeout(100)
  }
  throw new Error('no own turn with a running timer')
}

async function actOnce(page: Page, id: string): Promise<void> {
  await page.getByTestId(id).first().click({ timeout: 2_000 })
  if (id.startsWith('est-num-')) await page.getByTestId('est-confirm').click({ timeout: 2_000 })
}

async function handIsSorted(page: Page): Promise<boolean> {
  const ids = await page.locator('[data-testid="my-hand"] > [data-testid^="hand-card-"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.testid ?? ''))
  const key = (id: string): number => {
    const [suit, rank] = id.replace('hand-card-', '').split('-')
    return SUIT_ORDER.indexOf(suit) * 100 + RANK_ORDER.indexOf(rank)
  }
  const keys = ids.map(key)
  return keys.every((k, i) => i === 0 || keys[i - 1] <= k)
}

// ── 1. Two tabs, one room ─────────────────────────────────────────────────────
test('two tabs: the newest is live, the old one shows a notice, no socket ping-pong', async ({ browser }) => {
  const ctx = await browser.newContext()
  const tab1 = await ctx.newPage()
  await startGame(tab1)
  const room = await tab1.evaluate(() => sessionStorage.getItem('active_room_id'))
  expect(room).not.toBeNull()

  let ws1 = 0
  let ws2 = 0
  tab1.on('websocket', (w) => { if (w.url().includes('room_id')) ws1 += 1 })
  const tab2 = await ctx.newPage()
  tab2.on('websocket', (w) => { if (w.url().includes('room_id')) ws2 += 1 })
  // "Duplicate tab": the new tab starts with the first tab's session storage.
  await tab2.addInitScript((r) => sessionStorage.setItem('active_room_id', r as string), room)
  await tab2.goto('/game')
  await expect(tab2.getByTestId('my-hand')).toBeVisible({ timeout: 20_000 })
  await expect(tab1.getByTestId('replaced')).toBeVisible({ timeout: 10_000 })
  await expect(tab1.getByTestId('replaced')).toContainText('another tab')

  // Settle: neither tab reconnects (one socket each), the seat is kept, tab 2 keeps playing.
  await tab1.waitForTimeout(5_000)
  expect(ws1, 'old tab opened no new socket').toBe(0)
  expect(ws2, 'new tab opened exactly one socket').toBe(1)
  await expect(tab2.getByTestId('replaced')).toHaveCount(0)
  await expect(tab1.getByTestId('replaced')).toBeVisible()
  await expect(tab2.getByTestId('my-hand')).toBeVisible()

  // "Use this tab" takes the table back; tab 2 now shows the notice.
  await tab1.getByTestId('use-this-tab').click()
  await expect(tab1.getByTestId('replaced')).toHaveCount(0, { timeout: 10_000 })
  await expect(tab2.getByTestId('replaced')).toBeVisible({ timeout: 10_000 })
  await expect(tab1.getByTestId('my-hand')).toBeVisible()
  await ctx.close()
})

// ── 2. Refresh in the middle of your own turn ─────────────────────────────────
test('reload mid own turn keeps the remaining time and the turn is playable', async ({ page }) => {
  await startGame(page)
  const before = await waitOwnTurn(page, 7)
  const t0 = Date.now()
  await page.reload()
  await expect(page.getByTestId('deadline-seconds').first()).toBeVisible({ timeout: 3_000 })
  const back = Date.now() - t0
  expect(back, 'table back in under 3 s').toBeLessThan(3_500)
  await expect(page.getByPlaceholder('your@email.com')).toHaveCount(0)
  const after = await ownSeconds(page)
  expect(after, 'ring continues from the real remaining time, not full').not.toBeNull()
  expect(after as number).toBeLessThanOrEqual(before)
  const id = await ownControl(page)
  expect(id, 'the turn is playable after the reload').not.toBeNull()
  if (await page.getByTestId('my-hand').isVisible()) expect(await handIsSorted(page)).toBe(true)
  await actOnce(page, id as string)
  // Accepted: the own timer is gone or restarted for a later turn (a full ring), not still the old one.
  await expect.poll(async () => { const s = await ownSeconds(page); return s === null || s > (after as number) || (await ownControl(page)) !== id }, { timeout: 5_000 }).toBe(true)
})

// ── 3. Network loss during your own turn ──────────────────────────────────────
/** `live` holds both ends (page side and server side) of every routed socket. */
interface Net { offline: boolean; live: WebSocketRoute[] }
async function installNet(ctx: BrowserContext): Promise<Net> {
  const net: Net = { offline: false, live: [] }
  await ctx.routeWebSocket(/\/ws\?/, (ws) => {
    if (net.offline) { void ws.close({ code: 1001 }); return }
    net.live.push(ws, ws.connectToServer())
  })
  return net
}
async function setOffline(ctx: BrowserContext, net: Net, offline: boolean): Promise<void> {
  net.offline = offline
  await ctx.setOffline(offline)
  if (offline) {
    for (const ws of net.live) void ws.close({ code: 1001 })
    net.live = []
  }
}

for (const secs of [20, 70]) {
  test(`network loss in own turn, back after ${secs} s: the seat returns and the game goes on`, async ({ browser }) => {
    test.setTimeout(300_000)
    const ctx = await browser.newContext()
    const page = await ctx.newPage()
    const net = await installNet(ctx)
    await startGame(page)
    await waitOwnTurn(page, 8)
    await setOffline(ctx, net, true)
    await expect(page.getByTestId('reconnecting')).toBeVisible({ timeout: 5_000 })
    await page.waitForTimeout(secs * 1000)
    await setOffline(ctx, net, false)
    await expect(page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 20_000 })
    await expect(page.getByPlaceholder('your@email.com')).toHaveCount(0)
    // Control is back at once (AD27): the next own turn has a human deadline (a fresh ring), not bot pace.
    expect(await waitOwnTurn(page, 10), 'first own turn after returning starts a full ring').toBeGreaterThanOrEqual(6)
    // Control is back: the round plays to its end with this client's own clicks.
    await playRoundToScoreboard(page, { budgetMs: 120_000 })
    await ctx.close()
  })
}

// ── 4. Rejoin after the game ended (D50) ──────────────────────────────────────
test('reloading /game after game over shows "This game has ended" and Home', async ({ page }) => {
  test.setTimeout(900_000)
  const user = await startGame(page)
  for (let r = 1; r <= 18; r++) {
    if (await page.getByTestId('game-end-scoreboard').isVisible()) break
    await playRoundToScoreboard(page, { budgetMs: 180_000 }).catch(async (e) => {
      if (await page.getByTestId('game-end-scoreboard').isVisible()) return
      throw e
    })
    if (await page.getByTestId('game-end-scoreboard').isVisible()) break
    await expect(page.getByTestId('round-end-scoreboard')).toBeHidden({ timeout: 60_000 }).catch(() => undefined)
  }
  await expect(page.getByTestId('game-end-scoreboard')).toBeVisible({ timeout: 60_000 })
  // The result is stored once, at game over; reopening the finished game must not award XP again.
  await page.waitForTimeout(3_000)
  const xpOf = async (): Promise<number> => {
    const res = await fetch(`${SERVER_URL}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email: user.email, password: user.password }) })
    return ((await res.json()) as { data: { user: { xp: number } } }).data.user.xp
  }
  const xpAtEnd = await xpOf()
  expect(xpAtEnd, 'XP was awarded for the finished game').toBeGreaterThan(0)

  await page.reload()
  await expect(page.getByTestId('game-ended')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByTestId('game-ended')).toContainText('This game has ended')
  await expect(page.getByPlaceholder('your@email.com')).toHaveCount(0)
  await page.getByTestId('ended-home').click()
  await expect(page.getByText('New Game', { exact: true })).toBeVisible({ timeout: 10_000 })
  await page.waitForTimeout(2_000)
  expect(await xpOf(), 'no second XP award').toBe(xpAtEnd)
  // Nothing remembered: /game bounces home instead of reconnecting.
  await page.goto('/game')
  await expect(page.getByText('New Game', { exact: true })).toBeVisible({ timeout: 10_000 })
})

// ── 5. Back online reconnects at once (MOBILE1 P2) ───────────────────────────
test('back online after 25 s: the same seat is back within 4 s, not after the 10 s retry wait', async ({ browser }) => {
  test.setTimeout(200_000)
  const ctx = await browser.newContext()
  const page = await ctx.newPage()
  const net = await installNet(ctx)
  await startGame(page)
  const room = await page.evaluate(() => sessionStorage.getItem('active_room_id'))
  await setOffline(ctx, net, true)
  await expect(page.getByTestId('reconnecting')).toBeVisible({ timeout: 5_000 })
  await page.waitForTimeout(25_000) // the retry delay has reached its 10 s ceiling
  await setOffline(ctx, net, false)
  await expect(page.getByTestId('reconnecting')).toHaveCount(0, { timeout: 4_000 })
  expect(await page.evaluate(() => sessionStorage.getItem('active_room_id'))).toBe(room)
  await expect(page.getByTestId('my-hand')).toBeVisible()
  await ctx.close()
})
