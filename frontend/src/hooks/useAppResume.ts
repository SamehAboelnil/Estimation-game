import { useEffect } from 'react'
import { resumeAudio } from '../lib/sounds'
import { useTableStore } from '../store/tableStore'
import { STALE_HIDDEN_MS } from '../transport/WsTransport'

/** Tells the connected table the app is back (after `hiddenMs` hidden) and unblocks sound. */
export function resumeApp(hiddenMs: number): void {
  resumeAudio()
  useTableStore.getState().transport?.resume?.(hiddenMs)
}

/**
 * MOBILE1 P2: a phone that slept or switched apps may hold a dead socket that looks open. On return
 * (visibilitychange, pageshow, online) reconnect now; a first touch or key also unblocks sound.
 */
export function useAppResume(): void {
  useEffect(() => {
    let hiddenAt: number | null = null
    const onVisibility = (): void => {
      if (document.visibilityState === 'hidden') {
        hiddenAt = Date.now()
        return
      }
      const hiddenMs = hiddenAt === null ? 0 : Date.now() - hiddenAt
      hiddenAt = null
      resumeApp(hiddenMs)
    }
    // A page restored from the back/forward cache lost its sockets: treat it as hidden long enough.
    const onPageShow = (e: PageTransitionEvent): void => resumeApp(e.persisted ? STALE_HIDDEN_MS : 0)
    const onOnline = (): void => resumeApp(0)
    const onGesture = (): void => resumeAudio()
    document.addEventListener('visibilitychange', onVisibility)
    window.addEventListener('pageshow', onPageShow)
    window.addEventListener('online', onOnline)
    // A touch pointerdown is not a user gesture for audio: pointerup and click count too.
    window.addEventListener('pointerdown', onGesture)
    window.addEventListener('pointerup', onGesture)
    window.addEventListener('click', onGesture)
    window.addEventListener('keydown', onGesture)
    return () => {
      document.removeEventListener('visibilitychange', onVisibility)
      window.removeEventListener('pageshow', onPageShow)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('pointerdown', onGesture)
      window.removeEventListener('pointerup', onGesture)
      window.removeEventListener('click', onGesture)
      window.removeEventListener('keydown', onGesture)
    }
  }, [])
}
