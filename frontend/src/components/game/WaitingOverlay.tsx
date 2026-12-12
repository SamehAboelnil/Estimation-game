interface WaitingOverlayProps {
  visible: boolean
}

/**
 * "WAITING... / For Other Players" display, shown centred on the table
 * only during the bidding phase when it is another player's turn to bid.
 * Uses pointer-events:none so cards beneath remain accessible.
 */
export default function WaitingOverlay({ visible }: WaitingOverlayProps) {
  if (!visible) return null

  return (
    <div style={{
      position: 'absolute', top: '50%', left: '50%',
      transform: 'translate(-50%,-50%)',
      zIndex: 60, textAlign: 'center',
      pointerEvents: 'none',
    }}>
      <div style={{
        fontSize: 48, marginBottom: 6, opacity: 0.6, letterSpacing: 8,
      }}>
        ♠ ♥
      </div>
      <div style={{
        fontFamily: 'var(--font-display)',
        fontSize: 32, fontWeight: 900, color: '#fff',
        textShadow: '0 2px 12px rgba(0,0,0,0.8)',
        letterSpacing: 3, marginBottom: 4,
      }}>
        WAITING...
      </div>
      <div style={{
        fontFamily: 'var(--font-display)',
        fontSize: 14, color: '#fff', fontWeight: 600,
        textShadow: '0 2px 8px rgba(0,0,0,0.8)',
        letterSpacing: 2,
      }}>
        For Other Players
      </div>
    </div>
  )
}
