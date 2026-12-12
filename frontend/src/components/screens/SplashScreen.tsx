import { useEffect, useState } from 'react'
import { BRAND_NAME } from '../../config/brand'

interface SplashScreenProps {
  /** Called after the splash completes (default 2 s). */
  onDone: () => void
  durationMs?: number
}

/**
 * Full-screen black splash shown on app launch.
 * Card icon, title, animated loading bar.
 */
export default function SplashScreen({ onDone, durationMs = 2000 }: SplashScreenProps) {
  const [fading, setFading] = useState(false)

  useEffect(() => {
    const fade = setTimeout(() => setFading(true), durationMs - 600)
    const done = setTimeout(onDone, durationMs)
    return () => { clearTimeout(fade); clearTimeout(done) }
  }, [durationMs, onDone])

  return (
    <div
      style={{
        position: 'fixed', inset: 0, zIndex: 1000,
        background: '#000',
        display: 'flex', flexDirection: 'column', alignItems: 'center', justifyContent: 'center',
        transition: 'opacity 0.6s ease',
        opacity: fading ? 0 : 1,
        pointerEvents: fading ? 'none' : 'auto',
      }}
    >
      {/* Logo */}
      <div style={{
        width: 120, height: 120, borderRadius: 24,
        background: '#111', border: '3px solid #333',
        display: 'flex', alignItems: 'center', justifyContent: 'center',
        marginBottom: 24, fontSize: 52,
        boxShadow: '0 0 40px rgba(255,255,255,0.08)',
      }}>
        🃏
      </div>

      {/* Title */}
      <div style={{
        color: '#fff',
        fontFamily: 'var(--font-display)',
        fontSize: 28, fontWeight: 700, letterSpacing: 4,
        lineHeight: 1.3, textAlign: 'center',
      }}>
        {BRAND_NAME.toUpperCase()}
      </div>

      {/* Loading bar */}
      <div style={{
        width: 160, height: 4, background: '#222',
        borderRadius: 2, marginTop: 32, overflow: 'hidden',
      }}>
        <div style={{
          height: '100%', background: '#fff', borderRadius: 2,
          animation: `splashLoad ${durationMs}ms ease forwards`,
        }} />
      </div>

      <style>{`
        @keyframes splashLoad {
          from { width: 0 }
          to   { width: 100% }
        }
      `}</style>
    </div>
  )
}
