import { expect, test, type Page } from '@playwright/test'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

// MOBILE1 P4 on a production build (see playwright.pwa.config.ts): installable, starts offline, updates safely.
const DIST = join(process.cwd(), 'dist-pwa')
const SW = join(DIST, 'sw.js')
const INDEX = join(DIST, 'index.html')

let originalSw = ''
let originalIndex = ''
test.beforeAll(() => {
  originalSw = readFileSync(SW, 'utf8')
  originalIndex = readFileSync(INDEX, 'utf8')
})
test.afterEach(() => {
  writeFileSync(SW, originalSw)
  writeFileSync(INDEX, originalIndex)
})

/** Loads the app and waits until the service worker controls the page (second load after install). */
async function controlled(page: Page, url = '/'): Promise<void> {
  await page.goto(url)
  await page.evaluate(() => navigator.serviceWorker.ready.then(() => undefined))
  await page.reload()
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
}

const versionOf = (src: string): string => /const VERSION = '([^']+)'/.exec(src)?.[1] ?? ''

/** Pretends a new deployment: new sw.js version and a marked index.html, written into the served folder. */
function deployNewVersion(): string {
  const v2 = 'v2-' + versionOf(originalSw).slice(0, 6)
  writeFileSync(SW, originalSw.replace(/const VERSION = '[^']+'/, `const VERSION = '${v2}'`))
  writeFileSync(INDEX, originalIndex.replace('</head>', `<meta name="build" content="${v2}"></head>`))
  return v2
}

test('installable: manifest, icons, brand name, no installability errors', async ({ page }) => {
  await page.goto('/')
  const href = await page.locator('link[rel="manifest"]').getAttribute('href')
  const res = await page.request.get(href ?? '/manifest.webmanifest')
  expect(res.ok()).toBe(true)
  const m = (await res.json()) as { name: string; display: string; start_url: string; icons: { src: string; sizes: string; purpose: string }[] }
  expect(m.name).toBe('Thirteen')
  expect(m.display).toBe('standalone')
  expect(m.icons.some((i) => i.sizes === '192x192')).toBe(true)
  expect(m.icons.some((i) => i.sizes === '512x512' && i.purpose === 'maskable')).toBe(true)
  for (const i of m.icons) {
    const r = await page.request.get(i.src)
    expect(r.ok(), i.src).toBe(true)
    expect(r.headers()['content-type']).toContain('image/png')
  }
  expect((await page.request.get('/apple-touch-icon.png')).ok()).toBe(true)
  await controlled(page)
  const cdp = await page.context().newCDPSession(page)
  const { installabilityErrors } = (await cdp.send('Page.getInstallabilityErrors')) as { installabilityErrors: { errorId: string }[] }
  expect(installabilityErrors.map((e) => e.errorId)).toEqual([])
})

test('offline start reaches the offline game; API, auth and sockets are never cached', async ({ page, context }) => {
  await controlled(page)
  await context.setOffline(true)
  await page.goto('/offline')
  await expect(page.getByTestId('my-hand')).toBeVisible({ timeout: 30_000 })
  await page.goto('/')
  await expect(page.locator('#root')).not.toBeEmpty()
  // A server call fails like a normal offline call: the worker never answers it from a cache.
  expect(await page.evaluate(() => fetch('/api/weekly').then(() => 'answered', () => 'failed'))).toBe('failed')
  expect(await page.evaluate(() => fetch('/auth/me').then(() => 'answered', () => 'failed'))).toBe('failed')
  await context.setOffline(false)
  const cached = await page.evaluate(async () => {
    const out: string[] = []
    for (const k of await caches.keys()) for (const r of await (await caches.open(k)).keys()) out.push(new URL(r.url).pathname)
    return out
  })
  expect(cached.length).toBeGreaterThan(5)
  expect(cached.filter((p) => /^\/(api|auth|ws|metrics|health)(\/|$)/.test(p))).toEqual([])
})

test('an updated build replaces the old one once no game is open', async ({ page }) => {
  await controlled(page)
  const v1 = versionOf(originalSw)
  const v2 = deployNewVersion()
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()))
  // The idle page switches by itself and reloads into the new build; the old cache is gone.
  await expect.poll(async () => page.locator('meta[name="build"]').count(), { timeout: 30_000 }).toBe(1)
  await expect.poll(() => page.evaluate(() => caches.keys()), { timeout: 15_000 }).toEqual([`app-${v2}`])
  expect(await page.evaluate(() => navigator.serviceWorker.controller !== null)).toBe(true)
  expect(v1).not.toBe(v2)
})

test('an updated build waits while a game is open, then takes over', async ({ page }) => {
  await controlled(page, '/offline')
  await expect(page.getByTestId('my-hand')).toBeVisible({ timeout: 30_000 })
  const v1 = versionOf(originalSw)
  const v2 = deployNewVersion()
  await page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.update()))
  await expect.poll(() => page.evaluate(() => navigator.serviceWorker.getRegistration().then((r) => r?.waiting !== null && r?.waiting !== undefined)), { timeout: 15_000 }).toBe(true)
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
  await page.waitForTimeout(3_000)
  // Still the old app, still waiting, the game is untouched.
  await expect(page.getByTestId('my-hand')).toBeVisible()
  expect(await page.locator('meta[name="build"]').count()).toBe(0)
  expect(await page.evaluate(() => caches.keys())).toContain(`app-${v1}`)
  // Leaving the game (a fresh page load) lets the waiting version take over.
  await page.goto('/')
  await expect.poll(async () => page.locator('meta[name="build"]').count(), { timeout: 30_000 }).toBe(1)
  await expect.poll(() => page.evaluate(() => caches.keys()), { timeout: 15_000 }).toEqual([`app-${v2}`])
})
