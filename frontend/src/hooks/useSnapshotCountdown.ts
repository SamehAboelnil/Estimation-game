import { useEffect, useRef, useState } from 'react'

/**
 * Milliseconds left of a server countdown (`bots_in_ms`, `start_in_ms`). The server sends "ms from now" with each
 * snapshot, so the clock restarts whenever a new snapshot arrives (`snapshot` changes) and ticks every second in
 * between. `null` in, `null` out (no countdown).
 */
export function useSnapshotCountdown(ms: number | null, snapshot: unknown): number | null {
  const seen = useRef<{ snapshot: unknown; at: number } | null>(null)
  if (seen.current === null || seen.current.snapshot !== snapshot) seen.current = { snapshot, at: Date.now() }
  const [, tick] = useState(0)
  useEffect(() => {
    if (ms === null) return
    const t = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(t)
  }, [ms, snapshot])
  if (ms === null) return null
  return Math.max(0, ms - (Date.now() - seen.current.at))
}
