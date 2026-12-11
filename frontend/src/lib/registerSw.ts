import { useTableStore } from '../store/tableStore'

/** How often a running app looks for a new deployment and for a quiet moment to switch to it. */
const CHECK_MS = 30 * 60 * 1000
const IDLE_POLL_MS = 60 * 1000

/** True while a table (online or offline) is connected: the app must not be swapped under the player. */
function gameOpen(): boolean {
  return useTableStore.getState().transport !== null
}

/** Tells a waiting new version to take over, but only when no game is open. Returns whether it did. */
export function activateIfIdle(reg: Pick<ServiceWorkerRegistration, 'waiting'>, isGameOpen: () => boolean = gameOpen): boolean {
  if (reg.waiting === null || isGameOpen()) return false
  reg.waiting.postMessage('SKIP_WAITING')
  return true
}

/**
 * Registers `/sw.js` in production builds of the web app only. Not in dev (leftover workers are removed, so
 * Vite and Playwright runs never see one) and not inside Tauri, which ships its own files.
 */
export function registerServiceWorker(): void {
  if (!('serviceWorker' in navigator)) return
  if (!import.meta.env.PROD) {
    void navigator.serviceWorker.getRegistrations().then((rs) => rs.forEach((r) => void r.unregister()))
    return
  }
  if ('__TAURI_INTERNALS__' in window) return
  const hadController = navigator.serviceWorker.controller !== null
  let reloading = false
  navigator.serviceWorker.addEventListener('controllerchange', () => {
    // The first install claims the page without a reload; only a replaced version reloads, and only when idle.
    if (!hadController || reloading || gameOpen()) return
    reloading = true
    window.location.reload()
  })
  const start = (): void => {
    void navigator.serviceWorker.register('/sw.js', { updateViaCache: 'none' }).then((reg) => {
      const tryNow = (): void => { activateIfIdle(reg) }
      reg.addEventListener('updatefound', () => {
        reg.installing?.addEventListener('statechange', tryNow)
      })
      document.addEventListener('visibilitychange', () => {
        if (document.visibilityState !== 'visible') return
        void reg.update().catch(() => undefined)
        tryNow()
      })
      window.setInterval(() => void reg.update().catch(() => undefined), CHECK_MS)
      window.setInterval(tryNow, IDLE_POLL_MS)
      tryNow()
    }).catch(() => undefined)
  }
  if (document.readyState === 'complete') start()
  else window.addEventListener('load', start, { once: true })
}
