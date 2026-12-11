import { expect, test } from '@playwright/test'
import { mockServer, seedStorage } from './mockServer'

const SEATS = [{ Human: { user_id: 'u1', username: 'Ann', connected: true, avatar: { face: 0, color: 0 } } }, 'Empty', 'Empty', 'Empty']

test('a join link reaches the room for a signed-in player without showing login (#12)', async ({ page }) => {
  const log = await mockServer(page, { validRefreshTokens: ['rt-0'], seats: SEATS })
  await seedStorage(page, 'rt-0', null)
  await page.goto('/join/room-1?ref=mail')
  await expect(page.getByTestId('waiting-table')).toBeVisible({ timeout: 15_000 })
  expect(log.joins).toEqual(['room-1'])
  expect(log.navigations.filter((p) => p.startsWith('/auth'))).toEqual([])
  // React StrictMode runs the restore twice in dev; the rotating token must be spent once.
  expect(log.refreshCalls).toBe(1)
  expect(log.refreshRejected).toBe(0)
})

test('refreshing /game rejoins the room socket (#12)', async ({ page }) => {
  const log = await mockServer(page, { validRefreshTokens: ['rt-0'], seats: SEATS })
  await seedStorage(page, 'rt-0', 'room-1')
  await page.goto('/game')
  await expect(page.getByTestId('waiting-table')).toBeVisible({ timeout: 15_000 })
  expect(log.wsUrls).toHaveLength(1)
  expect(log.wsUrls[0]).toContain('room_id=room-1')
  await page.reload()
  await expect(page.getByTestId('waiting-table')).toBeVisible({ timeout: 15_000 })
  expect(log.wsUrls.length).toBeGreaterThanOrEqual(2)
  expect(log.refreshRejected, 'the rotated token is used on the second load').toBe(0)
  expect(log.navigations.filter((p) => p.startsWith('/auth'))).toEqual([])
})

test('the Entry/splash flow lands on Home when the refresh token is valid (#12)', async ({ page }) => {
  const log = await mockServer(page, { validRefreshTokens: ['rt-0'], seats: SEATS })
  await seedStorage(page, 'rt-0', null)
  await page.goto('/')
  await expect(page.getByText('New Game', { exact: true })).toBeVisible({ timeout: 20_000 })
  expect(log.navigations.filter((p) => p.startsWith('/auth'))).toEqual([])
})

test('a rejected refresh token shows login; a dead network does not (#12)', async ({ page }) => {
  await mockServer(page, { validRefreshTokens: [], seats: SEATS })
  await seedStorage(page, 'rt-0', null)
  await page.goto('/profile')
  await expect(page).toHaveURL(/\/auth/)
  expect(await page.evaluate(() => localStorage.getItem('refresh_token'))).toBeNull()
})

test('network failure keeps the token and offers a retry instead of login (#12)', async ({ page }) => {
  await mockServer(page, { validRefreshTokens: ['rt-0'], seats: SEATS, refreshNetworkDown: true })
  await seedStorage(page, 'rt-0', null)
  await page.goto('/profile')
  await expect(page.getByTestId('session-unreachable')).toBeVisible({ timeout: 15_000 })
  expect(new URL(page.url()).pathname).toBe('/profile')
  expect(await page.evaluate(() => localStorage.getItem('refresh_token'))).toBe('rt-0')
})
