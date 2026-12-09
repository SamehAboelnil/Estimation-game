import { useEffect, useRef, useState } from 'react'
import { playSound } from '../lib/sounds'

/**
 * Whole seconds left until `deadlineAt` (a performance.now() timestamp), ticking 4x/s.
 * Returns null when there is no deadline. When `tick` is set, plays the tick sound once
 * per second at <= 3 s. Display only: the server owns the deadline (D32).
 */
export function useDeadlineSeconds(deadlineAt: number | null, tick: boolean): number | null {
  const calc = (): number | null =>
    deadlineAt === null ? null : Math.max(0, Math.ceil((deadlineAt - performance.now()) / 1000))
  const [seconds, setSeconds] = useState<number | null>(calc)
  const lastTicked = useRef<number | null>(null)

  useEffect(() => {
    setSeconds(calc())
    lastTicked.current = null
    if (deadlineAt === null) return
    const id = setInterval(() => setSeconds(calc()), 250)
    return () => clearInterval(id)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [deadlineAt])

  useEffect(() => {
    if (!tick || seconds === null || seconds > 3 || seconds <= 0) return
    if (lastTicked.current === seconds) return
    lastTicked.current = seconds
    playSound('tick')
  }, [tick, seconds])

  return seconds
}
