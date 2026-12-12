import { expect, test, type Page } from '@playwright/test'
import { assertHittable, playRoundToScoreboard } from './helpers'
import { mockServer, seedStorage } from './mockServer'

const SUIT_ORDER = ['Spades', 'Hearts', 'Clubs', 'Diamonds']
const RANK_ORDER = ['Ace', 'King', 'Queen', 'Jack', 'Ten', 'Nine', 'Eight', 'Seven', 'Six', 'Five', 'Four', 'Three', 'Two']

/** Rounds to try before giving up on seeing a played (non-void) round. */
const MAX_ROUNDS = 6

interface Box { x: number; y: number; width: number; height: number }

const intersects = (a: Box, b: Box): boolean =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height

async function box(page: Page, testId: string): Promise<Box> {
  const b = await page.getByTestId(testId).boundingBox()
  expect(b, `${testId} has a box`).not.toBeNull()
  return b as Box
}

async function boxOf(page: Page, selector: string): Promise<Box | null> {
  const loc = page.locator(selector).first()
  return (await loc.count()) === 0 ? null : loc.boundingBox()
}

/** Phrase button, Offline Leave and every avatar stay clear of each other (#10) and of the score widget in play. */
async function checkCorner(page: Page, playing: boolean): Promise<void> {
  const others: [string, Box | null][] = [
    ['phrase button', await boxOf(page, 'button[title="Open phrases"]')],
    ['leave button', await boxOf(page, '[data-testid="offline-leave"]')],
  ]
  for (let s = 0; s < 4; s++) others.push([`seat-${s}`, await boxOf(page, `[data-testid="seat-${s}"]`)])
  for (let i = 0; i < others.length; i++) {
    for (let j = i + 1; j < others.length; j++) {
      const a = others[i][1]
      const b = others[j][1]
      if (a && b) expect(intersects(a, b), `${others[i][0]} overlaps ${others[j][0]}`).toBe(false)
    }
  }
  if (!playing) return
  // The score widget is dropped on a short, wide screen (landscape, D68): seat badges carry the numbers there.
  if (!(await page.getByTestId('score-widget').isVisible())) return
  const widget = await box(page, 'score-widget')
  const vp = page.viewportSize()
  expect(widget.x).toBeGreaterThanOrEqual(0)
  expect(widget.y).toBeGreaterThanOrEqual(0)
  expect(widget.x + widget.width).toBeLessThanOrEqual(vp?.width ?? 0)
  for (const [name, b] of others) if (b) expect(intersects(widget, b), `score widget overlaps ${name}`).toBe(false)
  // Nothing paints over the panel: every sampled point hit-tests to the widget itself.
  const covered = await page.evaluate(() => {
    const w = document.querySelector<HTMLElement>('[data-testid="score-widget"]')
    if (!w) return ['missing']
    const r = w.getBoundingClientRect()
    const bad: string[] = []
    for (let i = 0; i < 6; i++) {
      for (let j = 0; j < 6; j++) {
        const top = document.elementFromPoint(r.left + ((i + 0.5) / 6) * r.width, r.top + ((j + 0.5) / 6) * r.height)
        if (!top || !w.contains(top)) bad.push(`${i},${j}`)
      }
    }
    return bad
  })
  expect(covered, 'score widget points covered by another element').toEqual([])
}

/** Opening the phrase picker must not cover the score widget either (#10). */
async function checkPicker(page: Page): Promise<void> {
  await page.locator('button[title="Open phrases"]').click()
  const picker = await box(page, 'phrase-picker')
  if (await page.getByTestId('score-widget').isVisible()) {
    expect(intersects(picker, await box(page, 'score-widget')), 'phrase picker overlaps the score widget').toBe(false)
  }
  const handIds = await page.locator('[data-testid="my-hand"] > [data-testid^="hand-card-"]').evaluateAll(
    (els) => els.map((e) => (e as HTMLElement).dataset.testid ?? ''),
  )
  for (const id of handIds) expect(intersects(picker, await box(page, id)), `phrase picker overlaps ${id}`).toBe(false)
  // Opening the phrases hides nobody (#15).
  for (let s = 0; s < 4; s++) expect(intersects(picker, await box(page, `seat-${s}`)), `phrase picker covers seat-${s}`).toBe(false)
  const leave = await boxOf(page, '[data-testid="offline-leave"]')
  if (leave) expect(intersects(picker, leave), 'phrase picker covers Leave').toBe(false)
  await page.getByRole('button', { name: 'Close phrases' }).click()
}

/** The LAST TRICK box stays clear of the across seat and the round pill (R7). */
async function checkLastTrickBox(page: Page): Promise<void> {
  // The box only exists once a trick has been won; before that nothing sits over the seats.
  if ((await page.getByTestId('last-trick-box').count()) === 0) return
  const lt = await box(page, 'last-trick-box')
  expect(intersects(lt, await box(page, 'seat-2')), 'last trick overlaps seat-2').toBe(false)
  expect(intersects(lt, await box(page, 'round-pill')), 'last trick overlaps the round pill').toBe(false)
}

/** Played cards sit in four fixed slots no seat covers (#16); the trump badge clears LAST TRICK, seats and the score widget (#19). */
async function checkPlayOverlaps(page: Page): Promise<void> {
  const seats: [string, Box][] = []
  for (let s = 0; s < 4; s++) seats.push([`seat-${s}`, await box(page, `seat-${s}`)])
  for (let r = 0; r < 4; r++) {
    const slot = await box(page, `pot-slot-${r}`)
    for (const [name, b] of seats) expect(intersects(slot, b), `pot slot ${r} overlaps ${name}`).toBe(false)
  }
  const trump = await boxOf(page, '[data-testid="trump-indicator"]')
  if (!trump) return
  const vp = page.viewportSize()
  expect(trump.x + trump.width, 'trump badge inside the window').toBeLessThanOrEqual(vp?.width ?? 0)
  const last = await boxOf(page, '[data-testid="last-trick-box"]')
  if (last) expect(intersects(trump, last), 'trump badge overlaps LAST TRICK').toBe(false)
  if (await page.getByTestId('score-widget').isVisible()) expect(intersects(trump, await box(page, 'score-widget')), 'trump badge overlaps the score widget').toBe(false)
  for (const [name, b] of seats) expect(intersects(trump, b), `trump badge overlaps ${name}`).toBe(false)
}

/** The local name is on screen, unobscured, and no hand card sits on it (#11). */
async function checkOwnName(page: Page): Promise<void> {
  const res = await page.evaluate(() => {
    const seat = document.querySelector<HTMLElement>('[data-testid="seat-0"]')
    if (!seat) return { ok: false, why: 'no seat-0' }
    const leaf = Array.from(seat.querySelectorAll<HTMLElement>('*')).find((e) => e.children.length === 0 && (e.textContent ?? '').trim() === 'You')
    if (!leaf) return { ok: false, why: 'no name element' }
    const r = leaf.getBoundingClientRect()
    if (r.left < 0 || r.top < 0 || r.right > window.innerWidth || r.bottom > window.innerHeight) return { ok: false, why: 'name outside the viewport' }
    for (let i = 0; i < 5; i++) {
      const x = r.left + ((i + 0.5) / 5) * r.width
      const top = document.elementFromPoint(x, r.top + r.height / 2)
      if (!top || !leaf.contains(top)) return { ok: false, why: `point ${i} of the name is covered` }
    }
    for (const c of Array.from(document.querySelectorAll<HTMLElement>('[data-testid="my-hand"] > [data-testid^="hand-card-"]'))) {
      const b = c.getBoundingClientRect()
      if (b.left < r.right && r.left < b.right && b.top < r.bottom && r.top < b.bottom) return { ok: false, why: `${c.dataset.testid} overlaps the name` }
    }
    return { ok: true, why: '' }
  })
  expect(res.ok, res.why).toBe(true)
}

/** Checks that need the dealt hand on screen (#1 #2 #4 #6 #8). */
async function checkDealt(page: Page): Promise<void> {
  const ids = await page.locator('[data-testid="my-hand"] > [data-testid^="hand-card-"]').evaluateAll(
    (els) => els.map((e) => (e as HTMLElement).dataset.testid ?? ''),
  )
  const keyOf = (id: string): number => {
    const [suit, rank] = id.replace('hand-card-', '').split('-')
    return SUIT_ORDER.indexOf(suit) * 100 + RANK_ORDER.indexOf(rank)
  }
  expect(ids.length).toBe(13)
  expect(ids.map(keyOf)).toEqual([...ids.map(keyOf)].sort((a, b) => a - b))

  const seats = [await box(page, 'seat-0'), await box(page, 'seat-1'), await box(page, 'seat-2'), await box(page, 'seat-3')]
  for (let i = 0; i < 4; i++) {
    for (let j = i + 1; j < 4; j++) expect(intersects(seats[i], seats[j]), `seat ${i} overlaps seat ${j}`).toBe(false)
  }
  expect(intersects(seats[0], await box(page, 'my-hand')), 'local seat overlaps the hand').toBe(false)

  for (let s = 0; s < 4; s++) {
    const img = page.getByTestId(`seat-${s}`).locator('img').first()
    await expect.poll(() => img.evaluate((e: HTMLImageElement) => e.src !== '' && e.naturalWidth > 0)).toBe(true)
  }

  const vp = page.viewportSize()
  expect(vp).not.toBeNull()
  const reach = await page.evaluate(() => {
    const out: { id: string; ok: boolean }[] = []
    document.querySelectorAll<HTMLElement>('[data-testid="my-hand"] > [data-testid^="hand-card-"]').forEach((card) => {
      const r = card.getBoundingClientRect()
      let ok = false
      for (let i = 0; i < 16 && !ok; i++) {
        for (let j = 0; j < 16 && !ok; j++) {
          const x = r.left + ((i + 0.5) / 16) * r.width
          const y = r.top + ((j + 0.5) / 16) * r.height
          const top = document.elementFromPoint(x, y)
          ok = top !== null && top !== card && card.contains(top)
        }
      }
      out.push({ id: card.dataset.testid ?? '', ok })
    })
    return out
  })
  for (const r of reach) expect(r.ok, `${r.id} has a reachable point`).toBe(true)
  const last = await box(page, ids[ids.length - 1])
  expect(last.x).toBeGreaterThanOrEqual(0)
  expect(last.x + last.width).toBeLessThanOrEqual((vp?.width ?? 0) + 0.5)
  const first = await box(page, ids[0])
  expect(first.x).toBeGreaterThanOrEqual(0)

  expect(await page.locator('svg.lucide-settings, svg.lucide-info').count()).toBe(0)
  await checkOwnName(page)
  await checkCorner(page, false)
}

for (const vp of [{ width: 375, height: 667 }, { width: 390, height: 844 }, { width: 768, height: 800 }, { width: 1127, height: 509 }, { width: 1127, height: 659 }, { width: 1280, height: 650 }, { width: 1280, height: 800 }]) {
  test(`table layout at ${vp.width}x${vp.height}`, async ({ page }) => {
    await page.setViewportSize(vp)
    await page.goto('/offline')

    const done = { picker: false, dealt: false, auction: false, dash: false, sawEmpty: false, sawFour: false, playing: false }

    const onTick = async (p: Page): Promise<void> => {
      const handVisible = await p.getByTestId('my-hand').isVisible()
      if (handVisible && !done.dealt) {
        done.dealt = true
        await checkDealt(p)
      }
      if (!done.dash && (await p.locator('[data-testid="dash-no"]:not([disabled])').count())) {
        done.dash = true
        await assertHittable(p, 'dash-yes')
        await assertHittable(p, 'dash-no')
      }
      if (!done.auction && (await p.locator('[data-testid="bid-pass"]:not([disabled])').count())) {
        done.auction = true
        const nums = await p.locator('[data-testid^="bid-num-"]:not([disabled])').evaluateAll(
          (els) => els.map((e) => (e as HTMLElement).dataset.testid ?? ''),
        )
        for (const id of nums) await assertHittable(p, id)
        await assertHittable(p, 'bid-pass')
      }
      const four = await p.getByTestId('last-trick-card').count()
      if ((await p.getByTestId('last-trick-box').count()) === 0) {
        expect(four, 'no face-up cards without the box').toBe(0)
        done.sawEmpty = true
      } else if (four > 0) {
        expect(four).toBe(4)
        done.sawFour = true
      }
      if (await p.getByTestId('playing-table').isVisible()) {
        done.playing = true
        await checkCorner(p, true)
        await checkOwnName(p)
        await checkLastTrickBox(p)
        await checkPlayOverlaps(p)
        if (!done.picker) {
          done.picker = true
          await checkPicker(p)
        }
        expect(await p.getByTestId('playing-table').getByText('PASS', { exact: true }).count()).toBe(0)
      }
    }

    // Seeds are random, so a round can be void (no tricks). Keep playing rounds until one is
    // played, so the face-up LAST TRICK (#5), no PASS badge in play (#9) and hand clicks during
    // play (#6) are always exercised (AD45).
    for (let round = 1; round <= MAX_ROUNDS && !done.playing; round++) {
      if (round > 1) {
        await expect(page.getByTestId('round-label')).toHaveText(`Round ${round}`, { timeout: 60_000 })
        await expect(page.getByTestId('round-end-scoreboard')).toBeHidden({ timeout: 60_000 })
      }
      await playRoundToScoreboard(page, { pick: 'alternate', onTick })
    }

    expect(done.dealt).toBe(true)
    expect(done.sawEmpty, 'no LAST TRICK box before the first trick').toBe(true)
    expect(done.playing, `a played round within ${MAX_ROUNDS} rounds`).toBe(true)
    expect(done.sawFour, 'a won trick shows four face-up cards').toBe(true)
  })
}

/** Base URL of the second dev server, which has a 3 s deal preview (playwright.config.ts). */
const PREVIEW_URL = `http://localhost:${Number(process.env.E2E_VITE_PORT ?? 5199) + 1}`

/** The deal preview: the countdown and the review line sit clear of every seat (#22). */
for (const vp of [{ width: 375, height: 667 }, { width: 1127, height: 509 }, { width: 1127, height: 659 }, { width: 1280, height: 800 }]) {
  test(`deal preview clears the seats at ${vp.width}x${vp.height}`, async ({ page }) => {
    await page.setViewportSize(vp)
    await page.goto(`${PREVIEW_URL}/offline`)
    await page.getByTestId('dealing-screen').waitFor({ state: 'visible' })
    const res = await page.evaluate(() => {
      const d = document.querySelector<HTMLElement>('[data-testid="dealing-screen"]')
      const r = d?.firstElementChild?.getBoundingClientRect()
      if (!r) return ['no dealing block']
      const bad: string[] = []
      for (let s = 0; s < 4; s++) {
        const b = document.querySelector<HTMLElement>(`[data-testid="seat-${s}"]`)?.getBoundingClientRect()
        if (b && b.left < r.right && r.left < b.right && b.top < r.bottom && r.top < b.bottom) bad.push(`seat-${s} ${[r.left, r.top, r.right, r.bottom, b.left, b.top, b.right, b.bottom].map(Math.round)}`)
      }
      return bad
    })
    expect(res, 'the preview block covers a seat').toEqual([])
  })
}

/** New Game: the time-per-turn control is on screen above Start Game and Start Game does not cover it (#20). */
for (const vp of [{ width: 375, height: 667 }, { width: 1127, height: 659 }, { width: 1280, height: 800 }]) {
  test(`create game keeps the turn time above Start Game at ${vp.width}x${vp.height}`, async ({ page }) => {
    await page.setViewportSize(vp)
    await mockServer(page, { validRefreshTokens: ['rt-0'], seats: [] })
    await seedStorage(page, 'rt-0', null)
    await page.goto('/')
    await page.getByText('New Game', { exact: true }).click()
    const start = await box(page, 'start-game')
    for (const id of ['time-decrease', 'time-value', 'time-increase', 'time-unit']) {
      const b = await box(page, id)
      expect(b.y + b.height, `${id} inside the window`).toBeLessThanOrEqual(vp.height)
      expect(intersects(b, start), `start game covers ${id}`).toBe(false)
      await assertHittable(page, id)
    }
  })
}

/** A phone held sideways is playable (D68): no rotate hint, 13 cards in one row, nothing covers the hand. */
test('phone held sideways plays: no rotate hint, 13 cards in one row, hand reachable', async ({ browser }) => {
  const phone = await browser.newContext({ viewport: { width: 844, height: 390 }, hasTouch: true, isMobile: true })
  const p = await phone.newPage()
  await p.goto('/offline')
  expect(await p.getByTestId('turn-phone').count()).toBe(0)
  await p.getByTestId('my-hand').waitFor({ state: 'visible' })
  const ids = await p.locator('[data-testid="my-hand"] > [data-testid^="hand-card-"]').evaluateAll((els) => els.map((e) => (e as HTMLElement).dataset.testid ?? ''))
  expect(ids).toHaveLength(13)
  const tops = new Set<number>()
  for (const id of ids) {
    const b = await box(p, id)
    tops.add(Math.round(b.y / 12))
    expect(b.x).toBeGreaterThanOrEqual(0)
    expect(b.x + b.width).toBeLessThanOrEqual(844 + 0.5)
    expect(b.y + b.height).toBeLessThanOrEqual(390 + 0.5)
  }
  expect(tops.size, 'cards sit in one row').toBeLessThanOrEqual(2)
  for (const id of ids) await assertHittable(p, id)
  // The viewer's seat strip and the instruction slot never sit on a card.
  const strip = await box(p, 'table-strip')
  for (const id of ids) expect(intersects(strip, await box(p, id)), `strip overlaps ${id}`).toBe(false)
  await phone.close()
})