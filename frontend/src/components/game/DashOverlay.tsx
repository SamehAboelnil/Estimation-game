import { useEffect } from 'react'
import { motion } from 'framer-motion'
import { useCountdown } from '../../hooks/useCountdown'
import { playSound } from '../../lib/sounds'

interface DashOverlayProps {
  onDash: () => void
  onNoDash: () => void
  timeoutSeconds: number | null
}

export default function DashOverlay({ onDash, onNoDash, timeoutSeconds }: DashOverlayProps) {
  const { secondsLeft, isWarning, progress } = useCountdown({
    durationSeconds: timeoutSeconds,
    active: true,
    onExpire: onNoDash,
  })

  useEffect(() => {
    if (isWarning && secondsLeft !== null && secondsLeft > 0) playSound('tick')
  }, [secondsLeft, isWarning])

  return (
    <div
      style={{
        position: 'absolute',
        inset: 0,
        zIndex: 90,
        background: 'rgba(0,0,0,0.78)',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        backdropFilter: 'blur(3px)',
        borderRadius: 14,
      }}
    >
      <motion.div
        initial={{ opacity: 0, scale: 0.95 }}
        animate={{ opacity: 1, scale: 1 }}
        transition={{ duration: 0.2 }}
        style={{
          background: '#1a2a1e',
          border: '1px solid rgba(201,168,76,0.35)',
          borderRadius: 14,
          padding: '28px 32px',
          width: 'min(380px, 90%)',
          textAlign: 'center',
        }}
      >
        <div style={{ fontFamily: 'var(--font-display)', fontSize: 18, color: '#c9a84c', marginBottom: 6, letterSpacing: 1 }}>
          Dash Declaration
        </div>
        <div style={{ fontSize: 15, color: 'rgba(255,255,255,0.45)', marginBottom: 8, fontStyle: 'italic', lineHeight: 1.5 }}>
          Before bidding begins — do you want to declare a Dash?
        </div>
        <div style={{ fontSize: 12, color: 'rgba(255,255,255,0.28)', marginBottom: 22, fontFamily: 'var(--font-display)', letterSpacing: 0.5 }}>
          A Dash means you bid zero before seeing others' bids
        </div>

        <div style={{ display: 'flex', gap: 10 }}>
          <button
            onClick={onNoDash}
            style={{
              flex: 1, background: 'rgba(255,255,255,0.07)', border: '1px solid rgba(255,255,255,0.2)',
              borderRadius: 8, padding: 14, fontFamily: 'var(--font-display)', fontSize: 14,
              color: 'rgba(255,255,255,0.7)', cursor: 'pointer', letterSpacing: 1,
            }}
          >
            No — I'll Bid
          </button>
          <button
            onClick={onDash}
            style={{
              flex: 1, background: 'rgba(140,80,200,0.18)', border: '1px solid rgba(140,80,200,0.45)',
              borderRadius: 8, padding: 14, fontFamily: 'var(--font-display)', fontSize: 14,
              color: '#c090f0', cursor: 'pointer', letterSpacing: 1,
            }}
          >
            Dash ⚡
          </button>
        </div>

        {secondsLeft !== null && (
          <div className="timer-bar-wrap">
            <div className="timer-bar">
              <div className={`t-fill${isWarning ? ' warn' : ''}`} style={{ width: `${progress * 100}%` }} />
            </div>
            <div className={`t-secs${isWarning ? ' warn' : ''}`}>{secondsLeft}</div>
          </div>
        )}
      </motion.div>
    </div>
  )
}
