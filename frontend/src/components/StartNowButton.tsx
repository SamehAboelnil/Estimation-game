import { useEffect, useState } from 'react'
import { START_TEXT } from '../config/startText'
import { ApiError } from '../lib/api'
import { useRoomStore } from '../store/roomStore'
import { useTableStore } from '../store/tableStore'

/**
 * "Start now with bots": the main green button of a waiting table, shown only to the person who opened it
 * (`canStart`) while the room is still waiting. After the press it shows "Starting…" until the room moves on.
 */
export function StartNowButton() {
  const canStart = useRoomStore((s) => s.canStart)
  const startNow = useRoomStore((s) => s.startNow)
  const status = useTableStore((s) => s.room?.status ?? null)
  const [pressed, setPressed] = useState(false)
  const [error, setError] = useState<string | null>(null)

  if (!canStart || status !== 'Waiting') return null

  const press = async () => {
    setPressed(true)
    setError(null)
    try {
      await startNow()
    } catch (e) {
      setPressed(false)
      setError(e instanceof ApiError ? (START_TEXT.errors[e.code] ?? START_TEXT.fallbackError) : START_TEXT.fallbackError)
    }
  }

  return (
    <div className="flex flex-col items-center gap-1 mt-3">
      <button
        data-testid="start-now"
        onClick={() => void press()}
        disabled={pressed}
        className="px-6 rounded-lg"
        style={{
          minHeight: 48, background: 'linear-gradient(135deg, #22c55e, #16a34a)', color: '#fff',
          fontFamily: "'Cinzel', serif", fontWeight: 700, letterSpacing: 1, fontSize: 14, opacity: pressed ? 0.6 : 1,
        }}
      >
        {pressed ? START_TEXT.starting : START_TEXT.button}
      </button>
      {error && <p role="alert" style={{ color: '#f87171', fontSize: 12 }}>{error}</p>}
    </div>
  )
}

/** Seconds a non-host waits before the table says it is waiting for the host. */
export const WAITING_FOR_HOST_AFTER_MS = 5000

/** Small line for everyone who cannot start the table: shown 5 s after the table opens, while it is still waiting. */
export function WaitingForHost() {
  const canStart = useRoomStore((s) => s.canStart)
  const status = useTableStore((s) => s.room?.status ?? null)
  // Quick Join rooms have no host (bots start them after 60 s), so the line would be false there.
  const isPrivate = useTableStore((s) => s.room?.private === true)
  const [late, setLate] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setLate(true), WAITING_FOR_HOST_AFTER_MS)
    return () => clearTimeout(t)
  }, [])
  if (canStart || !isPrivate || status !== 'Waiting' || !late) return null
  return <p data-testid="waiting-for-host" className="mt-2" style={{ color: 'rgba(255,255,255,0.5)', fontSize: 12 }}>{START_TEXT.waitingForHost}</p>
}
