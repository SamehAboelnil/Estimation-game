import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

/** Server the dev proxy forwards to (AD46); default is the usual local server. */
const API = process.env.VITE_PROXY_TARGET ?? 'http://localhost:8080'
const WS_API = API.replace(/^http/, 'ws')

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
    },
  },
  test: {
    environment: 'jsdom',
    globals: true,
    exclude: ['e2e/**', 'node_modules/**', 'dist/**'],
    setupFiles: ['./src/tests/setup.ts'],
  },
  worker: { format: 'es' },
  // docs/rules.md is imported with ?raw (RulesScreen)

  server: {
    port: 5173,
    fs: { allow: ['..'] },
    proxy: {
      '/auth': {
        target: API,
        // Let the SPA handle /auth/callback — it's a React route, not an API endpoint.
        bypass(req) {
          if (req.url?.startsWith('/auth/callback')) return req.url
        },
      },
      '/api': API,
      '/ws': { target: WS_API, ws: true },
    },
  },
})
