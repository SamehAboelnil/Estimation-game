import { expect, test, type Page } from '@playwright/test'
import { createPublicGame, loginViaUi, registerUser } from './helpers'

/** Leave on the online table: waiting room and game, confirm, land Home and stay Home (needs a server). */
const SERVER_URL = process.env.E2E_SERVER_URL ?? 'http://localhost:8080'
const SHOTS = process.env.E2E_SHOTS_DIR
test.skip(process.env.E2E_TRANSPORT !== 'server', 'needs a real server')

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

for (const vp of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
  test(`waiting room then game: Leave, confirm, Home stays Home (${vp.width})`, async ({ page }) => {
    await page.setViewportSize(vp)
    const user = await registerUser(SERVER_URL)
    await loginViaUi(page, user.email, user.password)
    await createPublicGame(page)

    // Waiting room
    const leave = page.getByTestId('online-leave')
    await expect(leave).toBeVisible({ timeout: 20_000 })
    await shot(page, `leave-waiting-${vp.width}`)

    // In the game: Leave must not cover the hand
    await page.getByTestId('start-now').click()
    await expect(page.getByTestId('my-hand')).toBeVisible({ timeout: 100_000 })
    await expect(leave).toBeVisible()
    const box = await leave.boundingBox()
    const hand = await page.locator('[data-testid^="hand-card-"]').first().boundingBox()
    expect(box).not.toBeNull()
    await shot(page, `leave-game-${vp.width}`)
    const covers = await page.evaluate(() => {
      const b = document.querySelector('[data-testid="online-leave"]')?.getBoundingClientRect()
      if (!b) return 0
      return Array.from(document.querySelectorAll('[data-testid^="hand-card-"],[data-testid^="bid-"],[data-testid="confirm-bid"],[data-testid^="est-"],[data-testid^="chat"]'))
        .filter((e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.left < b.right && r.right > b.left && r.top < b.bottom && r.bottom > b.top }).length
    })
    expect(covers, `Leave overlaps ${covers} playable elements (hand ${JSON.stringify(hand)})`).toBe(0)

    await leave.click()
    await expect(page.getByText('LEAVE GAME?')).toBeVisible()
    await shot(page, `leave-dialog-${vp.width}`)
    await page.getByRole('button', { name: 'LEAVE', exact: true }).click()
    await expect(page.getByText('New Game')).toBeVisible({ timeout: 10_000 })
    expect(new URL(page.url()).pathname).toBe('/')
    await page.waitForTimeout(3_000)
    expect(new URL(page.url()).pathname).toBe('/')
    expect(await page.evaluate(() => sessionStorage.getItem('active_room_id'))).toBeNull()
  })
}

for (const vp of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
  test(`waiting room Leave has no question and lands Home (${vp.width})`, async ({ page }) => {
    await page.setViewportSize(vp)
    const user = await registerUser(SERVER_URL)
    await loginViaUi(page, user.email, user.password)
    await createPublicGame(page)
    await expect(page.getByTestId('waiting-table')).toBeVisible({ timeout: 20_000 })
    await page.getByTestId('online-leave').click()
    await expect(page.getByText('LEAVE GAME?')).toHaveCount(0)
    await expect(page.getByText('New Game')).toBeVisible({ timeout: 10_000 })
    expect(new URL(page.url()).pathname).toBe('/')
    expect(await page.evaluate(() => sessionStorage.getItem('active_room_id'))).toBeNull()
  })

  test(`browser Back in the waiting room frees the seat (${vp.width})`, async ({ page }) => {
    await page.setViewportSize(vp)
    const user = await registerUser(SERVER_URL)
    await loginViaUi(page, user.email, user.password)
    await createPublicGame(page)
    await expect(page.getByTestId('waiting-table')).toBeVisible({ timeout: 20_000 })
    await page.goBack()
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('active_room_id')), { timeout: 10_000 }).toBeNull()
    await expect(page.getByTestId('waiting-table')).toHaveCount(0)
  })
}

test('phone Back in a running game asks first, Stay keeps the game, repeatedly, also after a reload (390)', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const user = await registerUser(SERVER_URL)
  await loginViaUi(page, user.email, user.password)
  await createPublicGame(page)
  await expect(page.getByTestId('online-leave')).toBeVisible({ timeout: 20_000 })
  await page.getByTestId('start-now').click()
  await expect(page.getByTestId('my-hand')).toBeVisible({ timeout: 100_000 })
  const len = () => page.evaluate(() => window.history.length)
  await expect.poll(() => page.evaluate(() => (window.history.state as { estBackGuard?: boolean } | null)?.estBackGuard === true)).toBe(true)
  const base = await len()
  for (let i = 0; i < 3; i++) {
    await page.goBack()
    await expect(page.getByText('LEAVE GAME?')).toBeVisible()
    await shot(page, `back-confirm-${i}`)
    await page.getByRole('button', { name: 'STAY' }).click()
    await expect(page.getByTestId('my-hand')).toBeVisible()
    expect(new URL(page.url()).pathname).toBe('/game')
    expect(await len()).toBe(base)
  }
  await page.reload()
  await expect(page.getByTestId('my-hand')).toBeVisible({ timeout: 30_000 })
  await page.goBack()
  await expect(page.getByText('LEAVE GAME?')).toBeVisible()
  await page.getByRole('button', { name: 'LEAVE', exact: true }).click()
  await expect(page.getByText('New Game')).toBeVisible({ timeout: 10_000 })
  expect(new URL(page.url()).pathname).toBe('/')
  // No stale guard entry: the first Back from Home goes to the entry before it, not to a dead /game.
  const idx = () => page.evaluate(() => (window.history.state as { idx?: number } | null)?.idx ?? -1)
  const at = await idx()
  await page.goBack()
  expect(await idx()).toBe(at - 1)
  expect(new URL(page.url()).pathname).toBe('/')
  await expect(page.getByText('LEAVE GAME?')).toHaveCount(0)
})
