import { useEffect, useRef, useState } from 'react'
import { occupantName } from '../lib/seatLabels'
import type { RoomStateMsg } from '../types/generated/RoomStateMsg'

/** How long the pop and ring of a freshly taken seat last. */
export const ARRIVAL_MS = 1200
/** How long the "sat down" toast stays. */
export const SAT_TOAST_MS = 2400

/** Who sits in each seat, as a comparable key ('' = empty). */
const keyOf = (o: RoomStateMsg['seats'][number]): string => (o === 'Empty' ? '' : typeof o === 'object' ? `H:${o.Human.user_id}` : o)

/**
 * Seats that just filled (Empty or somebody else before, somebody now) between two server snapshots, and a
 * "<name> sat down" line for a person who joined. Display only: the first snapshot never counts, so a player who
 * walks into a half-full room sees no pops.
 */
export function useSeatArrivals(room: RoomStateMsg | null): { arrived: ReadonlySet<number>; toast: string | null } {
  const prev = useRef<string[] | null>(null)
  const [arrived, setArrived] = useState<ReadonlySet<number>>(new Set())
  const [toast, setToast] = useState<string | null>(null)

  useEffect(() => {
    if (room === null) { prev.current = null; return }
    const now = room.seats.map(keyOf)
    const before = prev.current
    prev.current = now
    if (before === null) return
    const fresh = now.flatMap((k, i) => (k !== '' && k !== before[i] ? [i] : []))
    if (fresh.length === 0) return
    setArrived(new Set(fresh))
    const human = fresh.find((i) => typeof room.seats[i] === 'object')
    if (human !== undefined) setToast(occupantName(room.seats[human], human))
  }, [room])

  useEffect(() => {
    if (arrived.size === 0) return
    const t = setTimeout(() => setArrived(new Set()), ARRIVAL_MS)
    return () => clearTimeout(t)
  }, [arrived])
  useEffect(() => {
    if (toast === null) return
    const t = setTimeout(() => setToast(null), SAT_TOAST_MS)
    return () => clearTimeout(t)
  }, [toast])

  return { arrived, toast }
}