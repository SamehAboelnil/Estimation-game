/* Service worker of the installable web app (MOBILE1 P4). `vite build` writes it to dist/sw.js with the
 * placeholders below filled in: a version (hash of all built files) and the list of files to keep.
 *
 * (Cache lookups ignore Vary: the preview server sends Vary: Origin and module scripts send an Origin header.)
 * Rules, kept simple on purpose:
 *  - Never touches anything but same-origin GETs. /api, /auth (except the page /auth/callback), /ws,
 *    /metrics and /health are never answered here: the browser goes straight to the network.
 *  - Built files (hashed scripts, wasm, icons) are served from the cache for this version.
 *  - Pages try the network first (4 s), then fall back to the cached index.html, so a new deployment
 *    is picked up at once when online and the app still starts offline.
 *  - A new version installs in the background and waits; the page tells it to take over only when no
 *    game is open (see src/lib/registerSw.ts). Old caches are deleted on activation.
 */
const VERSION = '__VERSION__'
const PRECACHE = __PRECACHE__
const CACHE = 'app-' + VERSION
const NAVIGATE_TIMEOUT_MS = 4000
const NEVER = ['/api', '/ws', '/metrics', '/health', '/auth']

function isBypassed(url) {
  const p = url.pathname
  if (p === '/auth/callback' || p.startsWith('/auth/callback/')) return false
  return NEVER.some((n) => p === n || p.startsWith(n + '/'))
}

async function fromNetworkThenCache(req) {
  const cache = await caches.open(CACHE)
  const fallback = async () => (await cache.match('/index.html', { ignoreVary: true })) || Response.error()
  try {
    const res = await Promise.race([
      fetch(req),
      new Promise((_, reject) => setTimeout(() => reject(new Error('timeout')), NAVIGATE_TIMEOUT_MS)),
    ])
    return res.status >= 500 ? await fallback() : res
  } catch {
    return fallback()
  }
}

async function fromCacheThenNetwork(req) {
  const cache = await caches.open(CACHE)
  return (await cache.match(req, { ignoreVary: true })) || fetch(req)
}

self.addEventListener('install', (event) => {
  event.waitUntil(
    caches.open(CACHE).then((c) => c.addAll(PRECACHE.map((u) => new Request(u, { cache: 'reload' })))),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((k) => k.startsWith('app-') && k !== CACHE).map((k) => caches.delete(k))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('message', (event) => {
  if (event.data === 'SKIP_WAITING') self.skipWaiting()
})

self.addEventListener('fetch', (event) => {
  const req = event.request
  if (req.method !== 'GET') return
  const url = new URL(req.url)
  if (url.origin !== self.location.origin || isBypassed(url)) return
  event.respondWith(req.mode === 'navigate' ? fromNetworkThenCache(req) : fromCacheThenNetwork(req))
})
