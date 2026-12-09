import { useEffect, useState } from 'react'

/** Whole seconds until the start, ticking from the moment each RoomState snapshot arrived. */
export function useStartCountdown(startsInMs: number | null): number {
  const [now, setNow] = useState(() => performance.now())
  const [anchor, setAnchor] = useState(() => performance.now())
  useEffect(() => {
    setAnchor(performance.now())
    setNow(performance.now())
    if (startsInMs === null) return
    const id = setInterval(() => setNow(performance.now()), 250)
    return () => clearInterval(id)
  }, [startsInMs])
  if (startsInMs === null) return 3
  return Math.max(0, Math.ceil((startsInMs - (now - anchor)) / 1000))
}
