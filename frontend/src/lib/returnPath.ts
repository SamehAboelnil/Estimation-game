// Remembers the page a signed-out visitor came for across the Google/Apple round trip.
const KEY = 'estimation.returnPath'

/** Accepts only same-site relative paths ("/x?y#z"); anything else (other origins, "//host", backslashes) becomes "/". */
export function safeReturnPath(raw: string | null | undefined): string {
  if (!raw || !raw.startsWith('/') || raw.startsWith('//') || raw.includes('\\') || [...raw].some((c) => c.charCodeAt(0) < 32)) return '/'
  return raw
}

/** Stores the path before leaving for the provider. */
export function stashReturnPath(path: string): void {
  try { sessionStorage.setItem(KEY, safeReturnPath(path)) } catch { /* storage blocked: Home is the fallback */ }
}

/** Reads the stored path without clearing it (StrictMode runs effects twice); "/" when none or unsafe. */
export function peekReturnPath(): string {
  try { return safeReturnPath(sessionStorage.getItem(KEY)) } catch { return '/' }
}

/** Forgets the stored path. */
export function clearReturnPath(): void {
  try { sessionStorage.removeItem(KEY) } catch { /* nothing to clear */ }
}

/** Reads and clears the stored path; "/" when none or unsafe. */
export function takeReturnPath(): string {
  const v = peekReturnPath()
  clearReturnPath()
  return v
}
