import { expect, test } from '@playwright/test'
import { loginViaUi, registerUser } from './helpers'

/** UX review 1 fixes: Home on a phone, join-by-code, Create wording, friendly sign-in error (needs a server). */
const SERVER_URL = process.env.E2E_SERVER_URL ?? 'http://localhost:8080'

test.skip(process.env.E2E_TRANSPORT !== 'server', 'needs a real server')

test.use({ viewport: { width: 375, height: 800 } })

test('wrong password shows a friendly message', async ({ page }) => {
  const user = await registerUser(SERVER_URL)
  await page.goto('/')
  await page.getByRole('button', { name: 'Login', exact: true }).first().click()
  await page.getByPlaceholder('your@email.com').fill(user.email)
  await page.getByPlaceholder('••••••••').fill('not-the-password')
  await expect(page.getByPlaceholder('your@email.com')).toHaveValue(user.email)
  await page.locator('button[type="submit"]').click()
  await expect(page.getByText('Wrong email or password.')).toBeVisible()
  await expect(page.getByText('unauthorized')).toHaveCount(0)
})

test('Home fits a phone, play buttons come first, unknown code says so', async ({ page }) => {
  const user = await registerUser(SERVER_URL)
  await loginViaUi(page, user.email, user.password)

  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(375)
  const newGame = page.getByText('New Game', { exact: true })
  await expect(newGame).toBeInViewport()
  await expect(page.getByTestId('play-vs-bots')).toBeInViewport()
  for (const fake of ['Championship', 'Kamiloz', 'GHORILLA', 'BOOSTED', 'SUBSCRIBE']) {
    await expect(page.getByText(fake)).toHaveCount(0)
  }

  await page.getByTestId('join-code-input').fill('ZZZ-999')
  await page.getByTestId('join-code-submit').click()
  await expect(page.getByTestId('join-code-error')).toHaveText('No game with that code.')
  await expect(page.getByText('New Game', { exact: true })).toBeVisible()
})

test('Create screen wording follows the Public/Private switch', async ({ page }) => {
  const user = await registerUser(SERVER_URL)
  await loginViaUi(page, user.email, user.password)
  await page.getByText('New Game', { exact: true }).click()
  await expect(page.getByText('PUBLIC GAME')).toBeVisible()
  await page.getByTestId('visibility-toggle').click()
  await expect(page.getByText('PRIVATE GAME')).toBeVisible()
  await expect(page.getByText(/You'll get a code to share next/)).toBeVisible()
  await expect(page.getByText('18 rounds (13 normal + 5 colors) · 4 players')).toBeVisible()
})
