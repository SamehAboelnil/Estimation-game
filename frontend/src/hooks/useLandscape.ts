import { useEffect, useState } from 'react'

/** The Tailwind `land:` screen (tailwind.config.ts): a phone held sideways. */
export const LAND_QUERY = '(orientation: landscape) and (max-height: 520px)'

/** True while the `land:` media query matches. False where `matchMedia` does not exist (tests, old webviews). */
export function useLandscape(): boolean {
  const read = (): boolean => typeof window !== 'undefined' && typeof window.matchMedia === 'function' && window.matchMedia(LAND_QUERY).matches
  const [land, setLand] = useState<boolean>(read)
  useEffect(() => {
    if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return
    const mq = window.matchMedia(LAND_QUERY)
    const on = (): void => setLand(mq.matches)
    on()
    mq.addEventListener('change', on)
    return () => mq.removeEventListener('change', on)
  }, [])
  return land
}
