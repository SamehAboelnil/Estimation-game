import { useRoomStore, useRoomPhase } from '../../store/roomStore'
import { useAuthStore } from '../../store/authStore'
import { WEEKLY_TEXT } from '../../config/weeklyText'

/** Confirmation overlay shown before leaving a room. */
export default function ExitConfirmModal({ onLeft }: { onLeft?: () => void } = {}) {
  const { leaveRoom, setShowExitConfirm } = useRoomStore()
  const phase = useRoomPhase()
  const weekly = useRoomStore((s) => s.weekly)
  const user = useAuthStore((s) => s.user)

  async function handleConfirm() {
    await leaveRoom(user?.username ?? 'Player')
    onLeft?.()
  }

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 2000,
      background: 'rgba(0,0,0,0.7)',
      display: 'flex', alignItems: 'center', justifyContent: 'center',
      fontFamily: 'var(--font-display)',
    }}>
      <div style={{
        background: 'linear-gradient(135deg,#0d1b6e,#1a2fa0)',
        border: '1px solid rgba(255,255,255,0.2)',
        borderRadius: 20, padding: '32px 40px',
        maxWidth: 340, width: '90%', textAlign: 'center',
        boxShadow: '0 20px 60px rgba(0,0,0,0.5)',
      }}>
        <div style={{ fontSize: 36, marginBottom: 12 }}>🚪</div>
        <div style={{ fontSize: 18, fontWeight: 700, color: '#fff', marginBottom: 8, letterSpacing: 1 }}>
          LEAVE GAME?
        </div>
        <div data-testid={weekly ? 'weekly-leave-note' : undefined} style={{ fontSize: 12, color: 'rgba(255,255,255,0.5)', marginBottom: 28, lineHeight: 1.6 }}>
          {weekly
            ? WEEKLY_TEXT.leaveNote
            : phase === 'in_game'
            ? 'A bot will take your place for the rest of the game.'
            : 'You will be removed from the waiting room.'}
        </div>

        <div style={{ display: 'flex', gap: 12 }}>
          <button
            onClick={() => setShowExitConfirm(false)}
            style={{
              flex: 1, padding: '12px 0',
              background: 'rgba(255,255,255,0.1)',
              border: '1px solid rgba(255,255,255,0.2)',
              borderRadius: 10, color: '#fff',
              fontFamily: 'var(--font-display)', fontSize: 13, fontWeight: 700,
              cursor: 'pointer', letterSpacing: 1,
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.2)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(255,255,255,0.1)')}
          >
            STAY
          </button>
          <button
            onClick={handleConfirm}
            style={{
              flex: 1, padding: '12px 0',
              background: 'rgba(231,76,60,0.2)',
              border: '1px solid rgba(231,76,60,0.5)',
              borderRadius: 10, color: '#e74c3c',
              fontFamily: 'var(--font-display)', fontSize: 13, fontWeight: 700,
              cursor: 'pointer', letterSpacing: 1,
            }}
            onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(231,76,60,0.35)')}
            onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(231,76,60,0.2)')}
          >
            LEAVE
          </button>
        </div>
      </div>
    </div>
  )
}
