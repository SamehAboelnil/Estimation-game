import { useEffect, useState } from 'react'

/** Eased integer from `from` to `to` over `ms` after `delay`; the final value at once under reduced motion. */
export function useTween(from: number, to: number, ms: number, delay: number, instant: boolean): number {
  const [v, setV] = useState(instant ? to : from)
  useEffect(() => {
    if (instant || from === to) { setV(to); return }
    setV(from)
    let raf = 0
    let start = 0
    const t = window.setTimeout(() => {
      const tick = (now: number): void => {
        if (start === 0) start = now
        const p = Math.min(1, (now - start) / ms)
        setV(Math.round(from + (to - from) * (1 - Math.pow(1 - p, 3))))
        if (p < 1) raf = requestAnimationFrame(tick)
      }
      raf = requestAnimationFrame(tick)
    }, delay)
    // A hidden tab pauses animation frames: the final number must still land.
    const done = window.setTimeout(() => setV(to), delay + ms + 80)
    return () => { window.clearTimeout(t); window.clearTimeout(done); cancelAnimationFrame(raf) }
  }, [from, to, ms, delay, instant])
  return v
}
