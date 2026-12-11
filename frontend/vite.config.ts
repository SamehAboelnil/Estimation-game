import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import path, { dirname } from 'path'
import { appendFileSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'fs'
import { createHash } from 'crypto'

/** Server the dev proxy forwards to (AD46); default is the usual local server. */
const API = process.env.VITE_PROXY_TARGET ?? 'http://localhost:8080'
const WS_API = API.replace(/^http/, 'ws')

/** Fixed history file of SamehTheBot's offline games (dev server only; the path never comes from a request). */
const SAMEH_FILE = path.resolve(__dirname, '../scripts/sameh-the-bot/history/app-games.jsonl')
const SAMEH_MAX_BODY = 64 * 1024
const LOOPBACK = new Set(['127.0.0.1', '::1', '::ffff:127.0.0.1'])
const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])

/** Host name of a `Host` header value, without the port (IPv6 literals keep their brackets). */
function hostnameOf(host: string): string {
  const m = /^(\[[^\]]*\]|[^:]*)(?::\d+)?$/.exec(host.trim().toLowerCase())
  return m?.[1] ?? ''
}

/**
 * `/__sameh-history` (serve only): GET lists the saved games, POST appends one finished game.
 * Loopback clients only, same-origin or no Origin, body at most 64 KB, must be an object with a string `id`.
 */
function samehHistory(): Plugin {
  return {
    name: 'sameh-history',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/__sameh-history', (req, res) => {
        const deny = (code: number): void => {
          res.statusCode = code
          res.end()
        }
        const origin = req.headers.origin
        if (!LOOPBACK.has(req.socket.remoteAddress ?? '')) return deny(403)
        // DNS rebinding: only the loopback host names are accepted, whatever address the client has.
        if (!LOOPBACK_HOSTS.has(hostnameOf(req.headers.host ?? ''))) return deny(403)
        if (origin !== undefined) {
          let host = ''
          try {
            host = new URL(origin).host
          } catch {
            return deny(403) // e.g. Origin: null
          }
          if (host !== req.headers.host) return deny(403)
        }
        if (req.method === 'GET') {
          const lines = existsSync(SAMEH_FILE) ? readFileSync(SAMEH_FILE, 'utf8').split('\n') : []
          const games: unknown[] = []
          for (const l of lines) {
            try {
              if (l.trim() !== '') games.push(JSON.parse(l))
            } catch {
              // skip a damaged line
            }
          }
          res.setHeader('Content-Type', 'application/json')
          res.end(JSON.stringify(games))
          return
        }
        if (req.method !== 'POST') return deny(405)
        let size = 0
        const chunks: Buffer[] = []
        req.on('data', (c: Buffer) => {
          size += c.length
          if (size > SAMEH_MAX_BODY) {
            deny(413)
            req.destroy()
            return
          }
          chunks.push(c)
        })
        req.on('end', () => {
          if (size > SAMEH_MAX_BODY) return
          try {
            const body: unknown = JSON.parse(Buffer.concat(chunks).toString('utf8'))
            if (typeof body !== 'object' || body === null || typeof (body as { id?: unknown }).id !== 'string') return deny(400)
            mkdirSync(dirname(SAMEH_FILE), { recursive: true })
            appendFileSync(SAMEH_FILE, JSON.stringify(body) + '\n')
            res.statusCode = 204
            res.end()
          } catch {
            deny(400)
          }
        })
      })
    },
  }
}

/**
 * Build only: writes `sw.js` next to index.html from `sw/sw.template.js`, with the list of built files
 * (everything in the output folder except sw.js and source maps) and a version that is the hash of their contents.
 */
function serviceWorker(): Plugin {
  let outDir = ''
  return {
    name: 'service-worker',
    apply: 'build',
    configResolved(c) {
      outDir = path.resolve(c.root, c.build.outDir)
    },
    closeBundle: {
      order: 'post',
      handler() {
        const files: string[] = []
        const walk = (dir: string): void => {
          for (const e of readdirSync(dir, { withFileTypes: true })) {
            const p = path.join(dir, e.name)
            if (e.isDirectory()) walk(p)
            else files.push(path.relative(outDir, p).split(path.sep).join('/'))
          }
        }
        walk(outDir)
        const keep = files.filter((f) => f !== 'sw.js' && !f.endsWith('.map')).sort()
        const hash = createHash('sha256')
        for (const f of keep) hash.update(f).update(readFileSync(path.join(outDir, f)))
        const version = hash.digest('hex').slice(0, 16)
        const template = readFileSync(path.resolve(__dirname, 'sw/sw.template.js'), 'utf8')
        const urls = keep.map((f) => '/' + f)
        writeFileSync(
          path.join(outDir, 'sw.js'),
          template.replace('__VERSION__', version).replace('__PRECACHE__', JSON.stringify(urls)),
        )
      },
    },
  }
}

export default defineConfig({
  plugins: [react(), serviceWorker(), ...(process.env.VITEST || process.env.VITE_LOCAL_PACE === 'fast' ? [] : [samehHistory()])],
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
    fs: { allow: ['..'], deny: ['.env', '.env.*', '*.crt', '*.pem', '**/.git/**', '**/.online/**'] },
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
