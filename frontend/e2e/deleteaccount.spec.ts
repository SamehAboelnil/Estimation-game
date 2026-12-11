import { expect, test } from '@playwright/test'
import { loginViaUi, registerUser } from './helpers'

/** Delete Account on a real server, with an account this test registered; afterwards login is refused. */
const SERVER_URL = process.env.E2E_SERVER_URL ?? 'http://localhost:8080'
test.skip(process.env.E2E_TRANSPORT !== 'server', 'needs a real server')

test('Delete Account: two steps, lands on /auth, the account can no longer log in', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 })
  const user = await registerUser(SERVER_URL)
  await loginViaUi(page, user.email, user.password)
  await page.goto('/profile')
  await page.getByRole('button', { name: /manage account/i }).click()
  await page.getByTestId('delete-account').click()
  await expect(page.getByTestId('delete-confirm')).toBeVisible()
  await page.getByTestId('delete-confirm-yes').click()
  await expect(page).toHaveURL(/\/auth/, { timeout: 15_000 })
  const res = await page.request.post(`${SERVER_URL}/auth/login`, { data: { email: user.email, password: user.password } })
  expect(res.ok()).toBe(false)
})
