import { expect, test, type Page } from '@playwright/test'
import { mockServer, seedStorage } from './mockServer'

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
