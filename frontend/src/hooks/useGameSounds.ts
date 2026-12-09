import { useEffect } from 'react'
import { useTableStore } from '../store/tableStore'
import { playSound } from '../lib/sounds'
import type { Event } from '../types/generated/Event'

/** Maps one server event to a sound (display only). `mySeat` picks win/fail from the server's round total. */
export function soundForEvent(e: Event, mySeat: number | null): 'play' | 'trick' | 'avoid' | 'win' | 'fail' | null {
  switch (e.type) {
    case 'CardPlayed': return 'play'
    case 'TrickWon': return 'trick'
    case 'Avoid': return 'avoid'
    case 'RoundScored': {
      const mine = mySeat === null ? undefined : e.payload.result.players.find((p) => p.seat === mySeat)
      if (mine === undefined || mine.total === 0) return null
      return mine.total > 0 ? 'win' : 'fail'
    }
    default: return null
  }
}

/** Drains the table's event FIFO and plays the matching sounds. Mount once while a game is shown. */
export function useGameSounds(): void {
  const pending = useTableStore((s) => s.events)
  const takeEvents = useTableStore((s) => s.takeEvents)
  useEffect(() => {
    if (pending.length === 0) return
    const mySeat = useTableStore.getState().view?.seat ?? null
    for (const e of takeEvents()) {
      const name = soundForEvent(e, mySeat)
      if (name !== null) playSound(name)
    }
  }, [pending, takeEvents])
}
