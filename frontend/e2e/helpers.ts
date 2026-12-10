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

/** Which playable hand card the loop plays: always the leftmost, or leftmost/rightmost alternately. */
export type HandPick = 'first' | 'alternate'

/** Picks the first enabled control in priority order; null when none is enabled. */
async function nextControl(page: Page, handIndex: 'first' | 'last'): Promise<string | null> {
  return page.evaluate(([order, which]: [readonly string[], 'first' | 'last']) => {
    for (const id of order) {
      const exact = id.endsWith('-') ? null : id
      const nodes = exact
        ? Array.from(document.querySelectorAll<HTMLElement>(`[data-testid="${exact}"]`))
        : Array.from(document.querySelectorAll<HTMLElement>(`[data-testid^="${id}"]`))
      for (const el of nodes) {
        const tid = el.dataset.testid ?? ''
        if (id === 'hand-card-') {
          continue
        } else if (!(el as HTMLButtonElement).disabled) {
          return tid
        }
      }
      if (id === 'hand-card-') {
        const playable = nodes.filter((el) => el.dataset.playable === 'true')
        const pick = which === 'last' ? playable[playable.length - 1] : playable[0]
        if (pick) return pick.dataset.testid ?? null
      }
    }
    return null
  }, [CONTROL_PRIORITY, handIndex] as [readonly string[], 'first' | 'last'])
}

/**
 * Clicks a hand card with a real pointer click at a point where that card is the top element
 * (cards overlap, so the centre may belong to the next card). Throws when no such point exists.
 */
export async function clickHandCard(page: Page, testId: string): Promise<void> {
  const point = await page.evaluate((id) => {
    const card = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    if (!card) return null
    const r = card.getBoundingClientRect()
    const N = 16
    for (let i = 0; i < N; i++) {
      for (let j = 0; j < N; j++) {
        const x = r.left + ((i + 0.5) / N) * r.width
        const y = r.top + ((j + 0.5) / N) * r.height
        const top = document.elementFromPoint(x, y)
        if (top && top !== card && card.contains(top)) return { x, y }
      }
    }
    return null
  }, testId)
  if (point === null) throw new Error(`no clickable point on ${testId}`)
  await page.mouse.click(point.x, point.y)
}

/** Asserts the element's centre hit-tests to the element itself or a descendant (nothing covers it). */
export async function assertHittable(page: Page, testId: string): Promise<void> {
  const ok = await page.evaluate((id) => {
    const el = document.querySelector<HTMLElement>(`[data-testid="${id}"]`)
    if (!el) return false
    const r = el.getBoundingClientRect()
    const top = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2)
    return top !== null && el.contains(top)
  }, testId)
  expect(ok, `${testId} is covered by another element`).toBe(true)
}

/** Optional knobs of the shared play loop. */
export interface PlayOptions {
  budgetMs?: number
  pick?: HandPick
  /** Called once per loop iteration before the next action (for layout assertions). */
  onTick?: (page: Page) => Promise<void>
}

/** Plays until the round-end scoreboard appears; returns what was observed on the way. */
export async function playRoundToScoreboard(page: Page, opts: PlayOptions = {}): Promise<RoundObservations> {
  const budgetMs = opts.budgetMs ?? 120_000
  let handClicks = 0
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

    if (opts.onTick) await opts.onTick(page)

    const id = await nextControl(page, opts.pick === 'alternate' && handClicks % 2 === 1 ? 'last' : 'first')
    if (id === null) {
      await page.waitForTimeout(50)
      continue
    }
    if (id.startsWith('hand-card-')) {
      // Real pointer click (AD42): Playwright's hit-target check proves a human could click this
      // card. A transient miss (the hand re-rendered under the pointer) is retried by the loop.
      await clickHandCard(page, id).then(() => { handClicks += 1 }).catch(() => undefined)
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
