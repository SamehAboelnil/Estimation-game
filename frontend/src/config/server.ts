// The one place that decides where the server lives (MOBILE1 P1). API calls, the WebSocket and the links
// we hand out all read their address from here.

/** The server's address for API calls: `VITE_SERVER_URL` without a trailing slash, else '' (same origin; dev uses the Vite proxy). */
export function apiBase(): string {
  const env = import.meta.env.VITE_SERVER_URL
  return typeof env === 'string' ? env.trim().replace(/\/+$/, '') : ''
}

/** The WebSocket address: `VITE_SERVER_URL` with http turned into ws (https into wss), else the page's own host. */
export function wsBase(): string {
  const api = apiBase()
  if (api !== '') return api.replace(/^http/, 'ws')
  return `${location.protocol === 'https:' ? 'wss' : 'ws'}://${location.host}`
}

/** A link to give to other people: `VITE_PUBLIC_URL` (else the page's origin) plus `path`, which starts with '/'. */
export function publicUrl(path: string): string {
  const env = import.meta.env.VITE_PUBLIC_URL
  const base = typeof env === 'string' && env.trim() !== '' ? env.trim().replace(/\/+$/, '') : location.origin
  return `${base}${path}`
}
