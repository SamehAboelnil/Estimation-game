import { expect, test, type Page } from '@playwright/test'
import { mockServer, seedStorage } from './mockServer'
import { createPublicGame, loginViaUi, registerUser } from './helpers'

const SEATS = [{ Human: { user_id: 'u1', username: 'Ann', connected: true, avatar: { face: 0, color: 0 } } }, 'Empty', 'Empty', 'Empty']

/** Own name fully on screen and unobscured; the placeholder is on screen and clear of the seat (#14). */
async function checkWaitingBand(page: Page): Promise<void> {
  await expect(page.getByTestId('cards-placeholder')).toBeVisible()
  const res = await page.evaluate(() => {
    const seat = document.querySelector<HTMLElement>('[data-testid="seat-0"]')
    const ph = document.querySelector<HTMLElement>('[data-testid="cards-placeholder"]')
    if (!seat || !ph) return { ok: false, why: 'missing seat or placeholder' }
    const leaf = Array.from(seat.querySelectorAll<HTMLElement>('*')).find((e) => e.children.length === 0 && (e.textContent ?? '').trim() === 'Ann')
    if (!leaf) return { ok: false, why: 'no name element' }
    const n = leaf.getBoundingClientRect()
    const p = ph.getBoundingClientRect()
    const s = seat.getBoundingClientRect()
    if (n.top < 0 || n.left < 0 || n.bottom > window.innerHeight || n.right > window.innerWidth) return { ok: false, why: 'name not fully on screen' }
    if (p.top < 0 || p.bottom > window.innerHeight || p.left < 0 || p.right > window.innerWidth) return { ok: false, why: 'placeholder not on screen' }
    const hit = document.elementFromPoint(n.left + n.width / 2, n.top + n.height / 2)
    if (!hit || !leaf.contains(hit)) return { ok: false, why: 'name covered' }
    const overlap = (a: DOMRect, b: DOMRect): boolean => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom
    if (overlap(p, s)) return { ok: false, why: 'placeholder overlaps the seat' }
    if (p.top < n.bottom && p.bottom > n.top) return { ok: false, why: 'placeholder shares the name line' }
    return { ok: true, why: '' }
  })
  expect(res.ok, res.why).toBe(true)
}

for (const vp of [{ width: 375, height: 667 }, { width: 768, height: 800 }, { width: 1280, height: 800 }]) {
  test(`waiting table band at ${vp.width}x${vp.height}`, async ({ page }) => {
    await page.setViewportSize(vp)
    await mockServer(page, { validRefreshTokens: ['rt-0'], seats: SEATS })
    await seedStorage(page, 'rt-0', 'room-1')
    await page.goto('/game')
    await expect(page.getByTestId('waiting-table')).toBeVisible()
    await checkWaitingBand(page)
  })
}

/** Real server: a host and a friend who joins by the link; host leaves, the friend becomes host; start with bots. */
const SERVER_URL = process.env.E2E_SERVER_URL ?? 'http://localhost:8080'
const SHOTS = process.env.E2E_SHOTS_DIR
for (const vp of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
  test(`host, friend by link, host leaves, friend hosts and starts with bots (${vp.width})`, async ({ browser }) => {
    test.skip(process.env.E2E_TRANSPORT !== 'server', 'needs a real server')
    const hostCtx = await browser.newContext({ viewport: vp })
    const friendCtx = await browser.newContext({ viewport: vp })
    const host = await hostCtx.newPage()
    const friend = await friendCtx.newPage()
    const shot = async (p: Page, name: string) => { if (SHOTS) await p.screenshot({ path: `${SHOTS}/${name}-${vp.width}.png` }) }
    try {
      const a = await registerUser(SERVER_URL)
      const b = await registerUser(SERVER_URL)
      await loginViaUi(host, a.email, a.password)
      await createPublicGame(host)
      await expect(host.getByTestId('waiting-table')).toBeVisible({ timeout: 20_000 })
      // Me first, with my name; the other three seats open; Start and Invite present.
      await expect(host.getByTestId('seat-0')).toContainText(a.username)
      await expect(host.getByText('WAITING', { exact: true })).toHaveCount(3)
      await expect(host.getByTestId('waiting-line')).toContainText(/Bots join in|Waiting for friends/)
      await expect(host.getByTestId('start-now')).toBeVisible()
      await expect(host.getByTestId('invite-button')).toBeVisible()
      await shot(host, 'waiting-host')

      // Invite menu (no share sheet): WhatsApp, Email, Copy link
      await host.evaluate(() => Reflect.deleteProperty(Navigator.prototype, 'share'))
      await host.getByTestId('invite-button').click()
      await expect(host.getByTestId('invite-whatsapp')).toBeVisible()
      await expect(host.getByTestId('invite-email')).toBeVisible()
      await expect(host.getByTestId('invite-copy')).toBeVisible()
      await shot(host, 'waiting-invite-menu')
      const href = (await host.getByTestId('invite-whatsapp').getAttribute('href')) ?? ''
      const link = decodeURIComponent(href.split('text=')[1] ?? '').split(' ').pop() ?? ''
      expect(link).toMatch(/\/join\/[0-9a-f-]{36}$/)

      // The friend opens the link
      await loginViaUi(friend, b.email, b.password)
      await friend.goto(new URL(link).pathname)
      await expect(friend.getByTestId('waiting-table')).toBeVisible({ timeout: 20_000 })
      await expect(friend.getByTestId('table-band')).toContainText(b.username)
      await expect(friend.getByTestId('seat-0')).toContainText(a.username)
      await expect(friend.getByTestId('start-now')).toHaveCount(0)
      await expect(host.getByTestId('waiting-line')).toContainText(/\(2 of 4\)|Bots join in/)
      await shot(friend, 'waiting-friend')

      // The host leaves, the friend becomes host
      await host.getByTestId('online-leave').click()
      await expect(host.getByText('LEAVE GAME?')).toHaveCount(0)
      await expect(friend.getByTestId('start-now')).toBeVisible({ timeout: 15_000 })
      await shot(friend, 'waiting-friend-host')

      // Start with bots
      await expect(friend.getByTestId('start-now')).toBeEnabled({ timeout: 30_000 })
      await friend.getByTestId('start-now').click()
      await expect(friend.getByTestId('my-hand')).toBeVisible({ timeout: 100_000 })
    } finally {
      await hostCtx.close()
      await friendCtx.close()
    }
  })
}
