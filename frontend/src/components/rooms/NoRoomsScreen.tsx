import { useRoomStore } from '../../store/roomStore'
import { useUserStore } from '../../store/userStore'

/**
 * No-rooms screen — shown when Quick Join timed out (60 s)
 * without finding / filling a room.
 */
export default function NoRoomsScreen() {
  const { quickJoin, reset } = useRoomStore()
  const user = useUserStore((s) => s.user)

  const username = user?.username ?? 'Player'

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1000,
      background: 'linear-gradient(135deg,#0d1b6e 0%,#1a2fa0 50%,#0d1b6e 100%)',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      gap: 24, fontFamily: "'Cinzel', serif", padding: 20,
      textAlign: 'center',
    }}>
      <div style={{ fontSize: 56 }}>😴</div>

      <div>
        <div style={{ fontSize: 20, fontWeight: 700, color: '#fff', letterSpacing: 2, marginBottom: 8 }}>
          NO GAMES FOUND
        </div>
        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)', maxWidth: 260, lineHeight: 1.6 }}>
          No open games were found within 60 seconds. Try again or create a new room.
        </div>
      </div>

      <div style={{ display: 'flex', flexDirection: 'column', gap: 12, width: '100%', maxWidth: 240 }}>
        <button
          onClick={() => quickJoin(username)}
          style={{
            padding: '14px 0',
            background: '#27ae60', border: 'none',
            borderRadius: 12, color: '#fff',
            fontFamily: "'Cinzel', serif", fontSize: 14, fontWeight: 700,
            cursor: 'pointer', letterSpacing: 1,
            boxShadow: '0 4px 16px rgba(39,174,96,0.3)',
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = '#2ecc71')}
          onMouseLeave={(e) => (e.currentTarget.style.background = '#27ae60')}
        >
          TRY AGAIN
        </button>

        <button
          onClick={reset}
          style={{
            padding: '12px 0',
            background: 'rgba(255,255,255,0.08)',
            border: '1px solid rgba(255,255,255,0.2)',
            borderRadius: 12, color: 'rgba(255,255,255,0.7)',
            fontFamily: "'Cinzel', serif", fontSize: 13, fontWeight: 700,
            cursor: 'pointer', letterSpacing: 1,
          }}
          onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.15)')}
          onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.08)')}
        >
          BACK TO HOME
        </button>
      </div>
    </div>
  )
}
