import { defineConfig, devices } from '@playwright/test'

/** Local-only E2E (AD37): `E2E_TRANSPORT=local|server npm run e2e`. Not run in CI. */
const PORT = Number(process.env.E2E_VITE_PORT ?? 5199)
const SERVER_URL = process.env.E2E_SERVER_URL ?? 'http://localhost:8080'

/** Device settings the e2e runs start with: no first-game tips over the table, and 2D portraits (no WebGL in the way). */
const SETTINGS = JSON.stringify({ state: { coachSeen: true, avatars: '2d' }, version: 0 })
const origins = [PORT, PORT + 1].map((p) => ({ origin: `http://localhost:${p}`, localStorage: [{ name: 'thirteen.settings.v1', value: SETTINGS }] }))

export default defineConfig({
  testDir: './e2e',
  testIgnore: 'pwa.spec.ts',
  timeout: 150_000,
  fullyParallel: false,
  workers: 1,
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure', storageState: { cookies: [], origins } },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'] } }],
  // Second dev server, PORT+1, with a real 3 s deal preview (layout.spec.ts checks the preview clears the seats).
  webServer: [
    {
      command: `npm run dev -- --port ${PORT} --strictPort`,
      url: `http://localhost:${PORT}`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        VITE_LOCAL_PACE: 'fast',
        VITE_PREVIEW_MS: '0',
        VITE_SERVER_URL: SERVER_URL,
        VITE_PROXY_TARGET: SERVER_URL,
      },
    },
    {
      command: `npm run dev -- --port ${PORT + 1} --strictPort`,
      url: `http://localhost:${PORT + 1}`,
      reuseExistingServer: false,
      timeout: 180_000,
      env: {
        VITE_PREVIEW_MS: '3000',
        VITE_SERVER_URL: SERVER_URL,
        VITE_PROXY_TARGET: SERVER_URL,
      },
    },
  ],
})
