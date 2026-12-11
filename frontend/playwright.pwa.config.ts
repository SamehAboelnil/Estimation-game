import { defineConfig, devices } from '@playwright/test'

/**
 * Installable-web-app checks (MOBILE1 P4) against a production build served by `vite preview`:
 * `npx playwright test -c playwright.pwa.config.ts`. The normal config runs the dev server, which never has a service worker.
 */
const PORT = Number(process.env.E2E_PWA_PORT ?? 5299)

export default defineConfig({
  testDir: './e2e',
  testMatch: 'pwa.spec.ts',
  timeout: 120_000,
  workers: 1,
  reporter: 'list',
  use: { baseURL: `http://localhost:${PORT}`, trace: 'retain-on-failure' },
  projects: [{ name: 'chromium', use: { ...devices['Desktop Chrome'], serviceWorkers: 'allow' } }],
  webServer: {
    command: `npx vite build --outDir dist-pwa && npx vite preview --outDir dist-pwa --port ${PORT} --strictPort`,
    url: `http://localhost:${PORT}`,
    reuseExistingServer: false,
    timeout: 240_000,
    env: { VITE_LOCAL_PACE: 'fast', VITE_PREVIEW_MS: '0' },
  },
})
