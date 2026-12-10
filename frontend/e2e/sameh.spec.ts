import { expect, test } from '@playwright/test'
import { createPublicGame, loginViaUi, playRoundToScoreboard, registerUser } from './helpers'

const TRANSPORT = process.env.E2E_TRANSPORT === 'server' ? 'server' : 'local'
const SERVER_URL = process.env.E2E_SERVER_URL ?? 'http://localhost:8080'
const SHOT_DIR = process.env.E2E_SHOT_DIR

// D45: every game with a bot seat has exactly one SamehTheBot, shown by name; the other bots stay "Bot N".
test(`shows SamehTheBot exactly once (${TRANSPORT})`, async ({ page }) => {
  if (TRANSPORT === 'local') {
    await page.goto('/offline')
  } else {
    const user = await registerUser(SERVER_URL)
    await loginViaUi(page, user.email, user.password)
    await createPublicGame(page)
  }
  await expect(page.getByTestId('my-hand')).toBeVisible({ timeout: 30_000 })
  await expect(page.getByText('SamehTheBot', { exact: true })).toHaveCount(1)
  await expect(page.getByText('Bot 3', { exact: true })).toHaveCount(1)
  await expect(page.getByText('Bot 4', { exact: true })).toHaveCount(1)
  await expect(page.getByText('Bot 2', { exact: true })).toHaveCount(0)
  if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/sameh-table-${TRANSPORT}.png` })
})

// D46: an offline game is saved in the browser after every round and survives a reload.
test('offline record survives a reload and shows on /sameh', async ({ page }) => {
  test.skip(TRANSPORT !== 'local', 'offline only')
  await page.goto('/offline')
  await expect(page.getByTestId('my-hand')).toBeVisible({ timeout: 30_000 })
  await playRoundToScoreboard(page)
  await page.goto('/sameh')
  await expect(page.getByTestId('sameh-unfinished')).toHaveText('Unfinished 1')
  await page.reload()
  await expect(page.getByTestId('sameh-unfinished')).toHaveText('Unfinished 1')
  const row = page.locator('[data-testid^="sameh-game-"]')
  await expect(row).toHaveCount(1)
  await row.locator('button').first().click()
  await expect(page.getByTestId('sameh-round-1')).toBeVisible()
  if (SHOT_DIR) await page.screenshot({ path: `${SHOT_DIR}/sameh-page.png` })
})
