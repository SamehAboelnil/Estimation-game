import { useEffect, useState } from 'react'
import { START_TEXT } from '../config/startText'
import { useSnapshotCountdown } from '../hooks/useSnapshotCountdown'
import { ApiError } from '../lib/api'
import { seatOfUser } from '../lib/tableHelpers'
import { useAuthStore } from '../store/authStore'
import { useRoomStore } from '../store/roomStore'
import { useTableStore } from '../store/tableStore'

/** True when the signed-in user is the room's host (the server names the host seat, D56). */
export function useIsHost(): boolean {
  const room = useTableStore((s) => s.room)
  const meId = useAuthStore((s) => s.user?.id)
  const mine = seatOfUser(room, meId)
  return room !== null && mine !== null && room.host === mine
}

/**
 * "Start now with bots": the main green button of a waiting table, shown only to the host (`room.host`) while the
 * room is still waiting. Disabled with "in 14s" while the server's `start_in_ms` runs. After the press it shows
 * "Starting…" until the room moves on.
 */
export function StartNowButton() {
  const isHost = useIsHost()
  const startNow = useRoomStore((s) => s.startNow)
  const room = useTableStore((s) => s.room)
  const status = room?.status ?? null
  const left = useSnapshotCountdown(room?.start_in_ms ?? null, room)
  const [pressed, setPressed] = useState(false)
  const [error, setError] = useState<string | null>(null)

  // A start that went through leaves Waiting; if the room is waiting again (a stale press), the button is usable again.
  useEffect(() => { if (status !== 'Waiting') setPressed(false) }, [status])
  if (!isHost || status !== 'Waiting') return null

  const wait = left !== null && left > 0 ? Math.ceil(left / 1000) : 0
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
    <div className="flex flex-col items-center gap-1">
      <button
        data-testid="start-now"
        onClick={() => void press()}
        disabled={pressed || wait > 0}
        className="px-6 rounded-lg"
        style={{
          minHeight: 48, background: 'linear-gradient(135deg, #22c55e, #16a34a)', color: '#fff',
          fontFamily: 'var(--font-display)', fontWeight: 700, letterSpacing: 1, fontSize: 14, opacity: pressed || wait > 0 ? 0.6 : 1,
        }}
      >
        {pressed ? START_TEXT.starting : wait > 0 ? START_TEXT.buttonIn(wait) : START_TEXT.button}
      </button>
      {error && <p role="alert" style={{ color: '#f87171', fontSize: 12 }}>{error}</p>}
    </div>
  )
}

/** Seconds a non-host waits before the table says it is waiting for the host. */
export const WAITING_FOR_HOST_AFTER_MS = 5000

/** Small line for everyone who cannot start the table: shown 5 s after the table opens, while it is still waiting. */
export function WaitingForHost() {
  const isHost = useIsHost()
  const room = useTableStore((s) => s.room)
  const [late, setLate] = useState(false)
  useEffect(() => {
    const t = setTimeout(() => setLate(true), WAITING_FOR_HOST_AFTER_MS)
    return () => clearTimeout(t)
  }, [])
  if (room === null || isHost || room.host === null || room.status !== 'Waiting' || !late) return null
  return <p data-testid="waiting-for-host" style={{ color: 'rgba(255,255,255,0.5)', fontSize: 12 }}>{START_TEXT.waitingForHost}</p>
}
