import { useRoomStore } from '../../store/roomStore'

/**
 * Searching screen — shown while the HTTP quick-join request is in-flight
 * or while waiting for a room to become available (up to 60 s).
 *
 * Design: dark blue (#0d1b6e) background, green spinner, elapsed progress bar.
 */
export default function SearchingScreen() {
  const { searchElapsed, setShowExitConfirm } = useRoomStore()

  const pct = Math.min(100, (searchElapsed / 60) * 100)

  return (
    <div style={{
      position: 'fixed', inset: 0, zIndex: 1000,
      background: 'linear-gradient(135deg,#0d1b6e 0%,#1a2fa0 50%,#0d1b6e 100%)',
      display: 'flex', flexDirection: 'column',
      alignItems: 'center', justifyContent: 'center',
      gap: 32, fontFamily: "'Cinzel', serif",
    }}>
      {/* Spinner */}
      <div style={{ position: 'relative', width: 80, height: 80 }}>
        <div style={{
          width: 80, height: 80, borderRadius: '50%',
          border: '4px solid rgba(39,174,96,0.2)',
          borderTopColor: '#27ae60',
          animation: 'spin 1s linear infinite',
        }} />
        <style>{`@keyframes spin { to { transform: rotate(360deg); } }`}</style>
      </div>

      <div style={{ textAlign: 'center' }}>
        <div style={{ fontSize: 22, fontWeight: 700, color: '#fff', letterSpacing: 2, marginBottom: 8 }}>
          SEARCHING FOR GAME
        </div>
        <div style={{ fontSize: 13, color: 'rgba(255,255,255,0.5)', letterSpacing: 1 }}>
          {searchElapsed}s elapsed
        </div>
      </div>

      {/* Progress bar */}
      <div style={{ width: 260, height: 6, background: 'rgba(255,255,255,0.1)', borderRadius: 3, overflow: 'hidden' }}>
        <div style={{
          height: '100%', width: `${pct}%`,
          background: 'linear-gradient(90deg,#27ae60,#2ecc71)',
          borderRadius: 3, transition: 'width 0.9s linear',
        }} />
      </div>

      {/* Cancel button */}
      <button
        onClick={() => setShowExitConfirm(true)}
        style={{
          marginTop: 8, padding: '10px 28px',
          background: 'rgba(231,76,60,0.15)',
          border: '1px solid rgba(231,76,60,0.4)',
          borderRadius: 10, color: '#e74c3c',
          fontFamily: "'Cinzel', serif", fontSize: 13, fontWeight: 700,
          cursor: 'pointer', letterSpacing: 1,
        }}
        onMouseEnter={(e) => (e.currentTarget.style.background = 'rgba(231,76,60,0.25)')}
        onMouseLeave={(e) => (e.currentTarget.style.background = 'rgba(231,76,60,0.15)')}
      >
        CANCEL
      </button>
    </div>
  )
}
