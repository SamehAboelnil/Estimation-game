import { useNavigate } from 'react-router-dom'
import { ROOM_ERROR_TEXT } from '../../config/roomErrorText'
import { useAuthStore } from '../../store/authStore'
import { useRoomStore } from '../../store/roomStore'

/**
 * Shown when joining a game failed. It says so plainly and offers the ways forward; it never draws seats
 * (the player is not in a room).
 */
export default function RoomErrorScreen() {
  const navigate = useNavigate()
  const code = useRoomStore((s) => s.errorCode)
  const fromQuickJoin = useRoomStore((s) => s.errorFromQuickJoin)
  const quickJoin = useRoomStore((s) => s.quickJoin)
  const reset = useRoomStore((s) => s.reset)
  const navigateToCreateGame = useRoomStore((s) => s.navigateToCreateGame)
  const username = useAuthStore((s) => s.user?.username) ?? 'Player'
  const text = (code !== null ? ROOM_ERROR_TEXT.byCode[code] : undefined) ?? ROOM_ERROR_TEXT.fallback
  const retry = fromQuickJoin && code === 'NETWORK'
  const button = 'w-full py-3 rounded-xl'

  return (
    <div data-testid="room-error" className="w-full h-full flex items-center justify-center px-5"
      style={{ background: 'radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)' }}>
      <div role="alert" className="rounded-2xl flex flex-col items-center w-full gap-3" style={{ background: '#1a1a1a', maxWidth: 400, boxShadow: '0 20px 60px rgba(0,0,0,0.7)', padding: '28px 24px' }}>
        <h2 style={{ fontFamily: 'var(--font-display)', color: '#fff', fontSize: 20, letterSpacing: 1, textAlign: 'center' }}>{ROOM_ERROR_TEXT.title}</h2>
        <p data-testid="room-error-text" style={{ color: '#d4d4d8', fontSize: 14, textAlign: 'center' }}>{text}</p>
        {retry && (
          <button data-testid="room-error-retry" onClick={() => void quickJoin(username)} className={button}
            style={{ background: 'linear-gradient(135deg, #22c55e, #16a34a)', color: '#fff', fontSize: 15, border: 'none', minHeight: 44, cursor: 'pointer' }}>
            {ROOM_ERROR_TEXT.tryAgain}
          </button>
        )}
        <button data-testid="room-error-bots" onClick={() => { reset(); navigate('/offline') }} className={button}
          style={{ background: retry ? '#2a2a2a' : 'linear-gradient(135deg, #22c55e, #16a34a)', color: retry ? '#e4e4e7' : '#fff', fontSize: 15, border: retry ? '1px solid #444' : 'none', minHeight: 44, cursor: 'pointer' }}>
          {ROOM_ERROR_TEXT.playBots}
        </button>
        <button data-testid="room-error-new" onClick={navigateToCreateGame} className={button}
          style={{ background: '#2a2a2a', color: '#e4e4e7', fontSize: 15, border: '1px solid #444', minHeight: 44, cursor: 'pointer' }}>
          {ROOM_ERROR_TEXT.newGame}
        </button>
        <button data-testid="room-error-home" onClick={reset} style={{ color: '#a1a1aa', fontSize: 14, background: 'none', border: 'none', minHeight: 44, cursor: 'pointer' }}>
          {ROOM_ERROR_TEXT.home}
        </button>
      </div>
    </div>
  )
}
