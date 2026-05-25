import { useEffect, useRef, useState } from 'react'

interface UseCountdownOptions {
  durationSeconds: number | null  // null = disabled, hook does nothing
  active: boolean                  // starts/stops the timer
  onExpire: () => void             // called once when timer hits 0
}

interface UseCountdownResult {
  secondsLeft: number | null  // null when disabled
  progress: number            // 1.0 = full, 0.0 = expired
  isWarning: boolean          // true when secondsLeft <= 3
}

export function useCountdown({
  durationSeconds,
  active,
  onExpire,
}: UseCountdownOptions): UseCountdownResult {
  // Keep onExpire stable to avoid stale closures
  const onExpireRef = useRef(onExpire)
  useEffect(() => {
    onExpireRef.current = onExpire
  }, [onExpire])

  const [secondsLeft, setSecondsLeft] = useState<number | null>(
    durationSeconds !== null && active ? durationSeconds : null
  )

  // Reset when active flips false → true
  useEffect(() => {
    if (durationSeconds === null) {
      setSecondsLeft(null)
      return
    }
    if (active) {
      setSecondsLeft(durationSeconds)
    } else {
      setSecondsLeft(null)
    }
  }, [active, durationSeconds])

  // Tick interval
  useEffect(() => {
    if (durationSeconds === null || !active) return

    const id = setInterval(() => {
      setSecondsLeft((prev) => {
        if (prev === null || prev <= 0) return prev
        const next = prev - 1
        if (next === 0) {
          clearInterval(id)
          // Fire onExpire after render cycle
          setTimeout(() => onExpireRef.current(), 0)
          return 0
        }
        return next
      })
    }, 1000)

    return () => clearInterval(id)
  }, [active, durationSeconds])

  if (durationSeconds === null || secondsLeft === null) {
    return { secondsLeft: null, progress: 1, isWarning: false }
  }

  const progress = durationSeconds > 0 ? secondsLeft / durationSeconds : 0
  const isWarning = secondsLeft <= 3

  return { secondsLeft, progress, isWarning }
}
