import { useEffect, useRef, useState } from 'react'

/** How long the banner stays up. */
export const CONNECTION_BANNER_MS = 4000

/** One other person's connection change. */
export interface SeatConnection {
  seat: number
  name: string
  away: boolean
}

interface SeatLike {
  seat: number
  name: string
  away: boolean
  /** Only people can lose connection; bots and empty seats never do. */
  isPerson: boolean
}

/**
 * Compares `SeatInfo.away` (via the room snapshot) between renders and reports the latest change of another person.
 * The first reading never counts and the viewer's own seat is ignored. Display only.
 */
export function useSeatConnection(seats: readonly SeatLike[], mySeat: number): SeatConnection | null {
  const prev = useRef<Map<number, boolean> | null>(null)
  const [change, setChange] = useState<SeatConnection | null>(null)
  useEffect(() => {
    const now = new Map(seats.filter((s) => s.isPerson).map((s) => [s.seat, s.away]))
    const before = prev.current
    prev.current = now
    if (before === null) return
    for (const s of seats) {
      if (!s.isPerson || s.seat === mySeat) continue
      const was = before.get(s.seat)
      if (was !== undefined && was !== s.away) setChange({ seat: s.seat, name: s.name, away: s.away })
    }
  }, [seats, mySeat])
  useEffect(() => {
    if (change === null) return
    const t = setTimeout(() => setChange(null), CONNECTION_BANNER_MS)
    return () => clearTimeout(t)
  }, [change])
  return change
}