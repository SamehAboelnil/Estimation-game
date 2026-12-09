import { expect, type Page } from '@playwright/test'

/** Test ids in the fixed priority order of the shared play loop (AD37). */
const CONTROL_PRIORITY = ['dash-no', 'bid-pass', 'confirm-bid', 'est-num-', 'hand-card-'] as const

export interface RoundObservations {
  trumpSeen: boolean
  handFaceUpAtDeal: number | null
}

/** Registers a fresh account through REST and returns its credentials. */
export async function registerUser(serverUrl: string): Promise<{ username: string; email: string; password: string }> {
  const rand = Math.random().toString(36).slice(2, 10)
  const user = { username: `e2e_${rand}`, email: `e2e_${rand}@example.com`, password: 'Passw0rd!e2e' }
  const res = await fetch(`${serverUrl}/auth/register`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(user),
  })
  expect(res.ok, `register failed: ${res.status}`).toBe(true)
  return user
}

/** Logs in through the sign-in form, then lands on Home. */
export async function loginViaUi(page: Page, email: string, password: string): Promise<void> {
  // /auth is proxied to the API by Vite on a direct load; enter through / (Splash redirects to sign-in).
  await page.goto('/')
  await page.getByRole('button', { name: 'Login', exact: true }).first().click()
  await page.getByPlaceholder('your@email.com').fill(email)
  await page.getByPlaceholder('••••••••').fill(password)
  await page.locator('button[type="submit"]').click()
  await expect(page.getByText('New Game')).toBeVisible({ timeout: 20_000 })
}

/** Online New Game -> Public (default) -> Start; resolves once the table is up. */
export async function createPublicGame(page: Page): Promise<void> {
  await page.getByText('New Game', { exact: true }).click()
  await expect(page.getByTestId('visibility-toggle')).toBeVisible()
  await page.getByRole('button', { name: /START GAME/ }).click()
}

/** Picks the first enabled control in priority order; null when none is enabled. */
async function nextControl(page: Page): Promise<string | null> {
  return page.evaluate((order: readonly string[]) => {
    for (const id of order) {
      const exact = id.endsWith('-') ? null : id
      const nodes = exact
        ? Array.from(document.querySelectorAll<HTMLElement>(`[data-testid="${exact}"]`))
        : Array.from(document.querySelectorAll<HTMLElement>(`[data-testid^="${id}"]`))
      for (const el of nodes) {
        const tid = el.dataset.testid ?? ''
        if (id === 'hand-card-') {
          if (el.dataset.playable === 'true') return tid
        } else if (!(el as HTMLButtonElement).disabled) {
          return tid
        }
      }
    }
    return null
  }, CONTROL_PRIORITY)
}

/** Plays until the round-end scoreboard appears; returns what was observed on the way. */
export async function playRoundToScoreboard(page: Page, budgetMs = 120_000): Promise<RoundObservations> {
  const obs: RoundObservations = { trumpSeen: false, handFaceUpAtDeal: null }
  const deadline = Date.now() + budgetMs
  while (Date.now() < deadline) {
    if (await page.getByTestId('round-end-scoreboard').isVisible()) return obs

    if (obs.handFaceUpAtDeal === null && (await page.getByTestId('my-hand').isVisible())) {
      obs.handFaceUpAtDeal = await page.locator('[data-testid="my-hand"] [data-testid^="hand-card-"]').count()
      // Only the local hand is ever face-up: no other hand-card exists outside my-hand.
      expect(await page.locator('[data-testid^="hand-card-"]').count()).toBe(obs.handFaceUpAtDeal)
    }
    if (await page.getByTestId('trump-indicator').isVisible()) obs.trumpSeen = true

    const id = await nextControl(page)
    if (id === null) {
      await page.waitForTimeout(50)
      continue
    }
    if (id.startsWith('hand-card-')) {
      // Fanned cards overlap and hover-lift, so geometry-based clicks are flaky; the card's own
      // onClick handler is what the game listens to, so dispatch the click on it directly.
      await page.getByTestId(id).locator('> *').first().dispatchEvent('click', undefined, { timeout: 2_000 }).catch(() => undefined)
    } else if (id.startsWith('est-num-')) {
      await page.getByTestId(id).click({ timeout: 2_000 }).catch(() => undefined)
      await page.getByTestId('est-confirm').click({ timeout: 2_000 }).catch(() => undefined)
    } else {
      await page.getByTestId(id).click({ timeout: 2_000 }).catch(() => undefined)
    }
    await page.waitForTimeout(30)
  }
  const ids = await page.evaluate(() =>
    Array.from(document.querySelectorAll<HTMLElement>('[data-testid]')).map((e) => e.dataset.testid ?? '').join(' '),
  )
  throw new Error(`round did not reach the scoreboard in time; visible test ids: ${ids}`)
}
