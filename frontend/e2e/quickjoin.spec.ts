import { expect, test, type Page } from '@playwright/test'
import { loginViaUi, registerUser } from './helpers'

/** Quick Join on the real server: a refused join is an error screen; a joined player sits at once and Leave really leaves. */
const SERVER_URL = process.env.E2E_SERVER_URL ?? 'http://localhost:8080'
const SHOTS = process.env.E2E_SHOTS_DIR
test.skip(process.env.E2E_TRANSPORT !== 'server', 'needs a real server')

async function shot(page: Page, name: string): Promise<void> {
  if (SHOTS) await page.screenshot({ path: `${SHOTS}/${name}.png` })
}

async function token(email: string, password: string): Promise<string> {
  const res = await fetch(`${SERVER_URL}/auth/login`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ email, password }) })
  const body = (await res.json()) as { data: { tokens: { access_token: string } } }
  return body.data.tokens.access_token
}

async function openRooms(tok: string): Promise<string[]> {
  const res = await fetch(`${SERVER_URL}/api/rooms`, { headers: { Authorization: `Bearer ${tok}` } })
  const body = (await res.json()) as { data: { id: string }[] }
  return body.data.map((r) => r.id)
}

for (const vp of [{ width: 375, height: 667 }, { width: 1280, height: 800 }]) {
  test(`an account without beta access gets a plain error, not a waiting room (${vp.width})`, async ({ page }) => {
    await page.setViewportSize(vp)
    const user = await registerUser(SERVER_URL)
    await loginViaUi(page, user.email, user.password)
    await page.getByText('Quick Join', { exact: true }).click()
    await expect(page.getByTestId('room-error')).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('room-error-text')).toContainText('Quick Join is not open to your account yet')
    await expect(page.getByText('BETA_ONLY')).toHaveCount(0)
    await expect(page.getByText('players joined')).toHaveCount(0)
    await shot(page, `quickjoin-error-${vp.width}`)
    await page.getByTestId('room-error-bots').click()
    await expect(page).toHaveURL(/\/offline/)
  })

  // The beta gate cannot be lifted from a test, so the Quick Join call is answered by opening a public room for the
  // same player on the real server: the same reply shape (room id, seat 0, no code).
  test(`joined player sits at once, Leave leaves with no question, Home, and the server room is gone (${vp.width})`, async ({ page }) => {
    await page.setViewportSize(vp)
    const user = await registerUser(SERVER_URL)
    const tok = await token(user.email, user.password)
    let roomId = ''
    await page.route('**/api/rooms/quick-join', async (route) => {
      const res = await fetch(`${SERVER_URL}/api/rooms`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: route.request().headers()['authorization'] ?? '' },
        body: JSON.stringify({ is_private: false, turn_seconds: 10, username: user.username }),
      })
      const made = (await res.json()) as { data: { room_id: string } }
      roomId = made.data.room_id
      await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ data: { room_id: roomId, slot: 0, invite_code: null }, error: null }) })
    })
    await loginViaUi(page, user.email, user.password)
    await page.getByText('Quick Join', { exact: true }).click()

    // Me, seated, with the others Empty
    await expect(page.getByTestId('waiting-table').or(page.getByTestId('invite-table'))).toBeVisible({ timeout: 15_000 })
    await expect(page.getByTestId('seat-0')).toContainText(user.username)
    await expect(page.getByText('WAITING', { exact: true })).toHaveCount(3)
    await expect(page.getByTestId('start-now')).toBeVisible({ timeout: 10_000 })
    await expect(page.getByTestId('waiting-line')).toContainText(/Bots join in|Waiting for friends/)
    await shot(page, `quickjoin-seated-${vp.width}`)
    expect(await openRooms(tok)).toContain(roomId)

    await page.getByTestId('online-leave').click()
    await expect(page.getByText('LEAVE GAME?')).toHaveCount(0)
    await expect(page.getByText('Quick Join', { exact: true })).toBeVisible({ timeout: 10_000 })
    expect(new URL(page.url()).pathname).toBe('/')
    await expect.poll(async () => (await openRooms(tok)).includes(roomId), { timeout: 10_000 }).toBe(false)
  })
}
