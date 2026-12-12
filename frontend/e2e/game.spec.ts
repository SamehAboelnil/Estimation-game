import { expect, test } from '@playwright/test'
import { createPublicGame, loginViaUi, playRoundToScoreboard, registerUser } from './helpers'

const TRANSPORT = process.env.E2E_TRANSPORT === 'server' ? 'server' : 'local'
const SERVER_URL = process.env.E2E_SERVER_URL ?? 'http://localhost:8080'

test(`plays round 1 through the scoreboard and starts round 2 (${TRANSPORT})`, async ({ page }) => {
  if (TRANSPORT === 'local') {
    await page.goto('/offline')
  } else {
    const user = await registerUser(SERVER_URL)
    await loginViaUi(page, user.email, user.password)
    await createPublicGame(page)
    // Bots fill the empty seats after the (fast) bot-fill delay; the game then starts.
    await expect(page.getByTestId('my-hand')).toBeVisible({ timeout: 30_000 })
  }

  const obs = await playRoundToScoreboard(page)
  expect(obs.handFaceUpAtDeal, 'hand shows 13 face-up cards at deal').toBe(13)

  // Round 1 may be void (no rows); a scored round lists all four seats.
  // The round is shown scored in place (no panel); Details opens the full table.
  await expect(page.getByTestId('round-end-table')).toBeVisible()
  await page.getByTestId('round-details').click()
  await expect(page.getByTestId('round-end-scoreboard')).toBeVisible()
  if ((await page.getByTestId('void-notice').count()) === 0) {
    await expect(page.locator('[data-testid^="round-row-"]')).toHaveCount(4)
    expect(obs.trumpSeen, 'trump indicator visible during play').toBe(true)
  }

  await expect(page.getByTestId('round-label')).toContainText('2', { timeout: 60_000 })
})

// A person dropping: reload mid-game goes through the real session-refresh path (QA2).
test('reload mid-game restores the table without login and reaches round 2 (server)', async ({ page }) => {
  test.skip(TRANSPORT !== 'server', 'needs a real session and server')
  const user = await registerUser(SERVER_URL)
  await loginViaUi(page, user.email, user.password)
  await createPublicGame(page)
  await expect(page.getByTestId('my-hand')).toBeVisible({ timeout: 30_000 })

  await page.reload()
  await expect(page.getByTestId('round-label')).toBeVisible({ timeout: 15_000 })
  await expect(page.getByPlaceholder('your@email.com')).toHaveCount(0)
  await expect(page.getByTestId('session-unreachable')).toHaveCount(0)

  // The seat may have been taken over by the bot while away; the game still goes on.
  await playRoundToScoreboard(page)
  await expect(page.getByTestId('round-label')).toContainText('2', { timeout: 60_000 })
})
