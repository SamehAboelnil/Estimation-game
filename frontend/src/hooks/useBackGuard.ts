import { useEffect, useRef } from 'react'

/** Marks a history entry as the guard. */
const GUARD_KEY = 'estBackGuard'

const isGuard = (): boolean => (window.history.state as Record<string, unknown> | null)?.[GUARD_KEY] === true

let releasing: Promise<void> | null = null

/**
 * Pops the guard entry when it is on top, without opening the confirm. Resolves once the browser has moved back
 * (or after a short timeout), so the caller can then replace the real entry. Safe to call twice at once.
 */
export function releaseBackGuard(): Promise<void> {
  if (releasing) return releasing
  if (!isGuard()) return Promise.resolve()
  releasing = new Promise<void>((resolve) => {
    const done = () => {
      window.removeEventListener('popstate', done)
      clearTimeout(timer)
      // Keep the flag one tick longer so the hook's own popstate handler (same event) still sees "releasing".
      setTimeout(() => { releasing = null; resolve() }, 0)
    }
    const timer = setTimeout(done, 300)
    window.addEventListener('popstate', done)
    window.history.back()
  })
  return releasing
}

/**
 * While `active`, phone/browser Back calls `onBack` instead of leaving the page. One extra entry with the same URL sits on
 * top of the real one; Back lands on the real entry, so the guard puts one back. A reload on the guard entry reuses it
 * (no double entries), and Forward onto it is ignored. The entry is pushed at once if the page already had a tap
 * (browsers may skip entries pushed without one), else on the first tap. When `active` ends the guard is popped again.
 */
export function useBackGuard(active: boolean, onBack: () => void): void {
  const cb = useRef(onBack)
  cb.current = onBack
  useEffect(() => {
    if (!active) return
    const push = () => window.history.pushState({ ...(window.history.state as Record<string, unknown> | null), [GUARD_KEY]: true }, '')
    const ensure = () => { if (!isGuard()) push() }
    if (navigator.userActivation?.hasBeenActive !== false) ensure()
    const onPop = () => {
      if (releasing || isGuard()) return
      push()
      cb.current()
    }
    window.addEventListener('popstate', onPop)
    window.addEventListener('pointerdown', ensure, { once: true })
    return () => {
      window.removeEventListener('popstate', onPop)
      window.removeEventListener('pointerdown', ensure)
      void releaseBackGuard()
    }
  }, [active])
}
