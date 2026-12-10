import { expect, test, type Page } from '@playwright/test'
import { assertHittable, playRoundToScoreboard } from './helpers'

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
}

for (const vp of [{ width: 375, height: 667 }, { width: 1280, height: 650 }]) {
  test(`table layout at ${vp.width}x${vp.height}`, async ({ page }) => {
    await page.setViewportSize(vp)
    await page.goto('/offline')

    const done = { dealt: false, auction: false, dash: false, sawEmpty: false, sawFour: false, playing: false }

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
      if (await p.getByTestId('last-trick-empty').isVisible()) {
        expect(four, 'no face-up cards while the placeholder shows').toBe(0)
        done.sawEmpty = true
      } else if (four > 0) {
        expect(four).toBe(4)
        done.sawFour = true
      }
      if (await p.getByTestId('playing-table').isVisible()) {
        done.playing = true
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
    expect(done.sawEmpty, 'placeholder seen before the first trick').toBe(true)
    expect(done.playing, `a played round within ${MAX_ROUNDS} rounds`).toBe(true)
    expect(done.sawFour, 'a won trick shows four face-up cards').toBe(true)
  })
}
