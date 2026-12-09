import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import path from 'path'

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
        target: 'http://localhost:8080',
        // Let the SPA handle /auth/callback — it's a React route, not an API endpoint.
        bypass(req) {
          if (req.url?.startsWith('/auth/callback')) return req.url
        },
      },
      '/api': 'http://localhost:8080',
      '/ws': { target: 'ws://localhost:8080', ws: true },
    },
  },
})
