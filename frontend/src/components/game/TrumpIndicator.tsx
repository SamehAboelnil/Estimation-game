import type { OverUnder } from '../../types/generated/OverUnder'
import type { Trump } from '../../types/generated/Trump'

/** Display symbol per trump (D8: pure mapping). */
export const TRUMP_SYMBOL: Record<Trump, string> = {
  NoTrump: '☀', Spades: '♠', Hearts: '♥', Diamonds: '♦', Clubs: '♣',
}

const TRUMP_COLOR: Record<Trump, string> = {
  NoTrump: '#eab308', Spades: '#fff', Hearts: '#ef4444', Diamonds: '#ef4444', Clubs: '#fff',
}

interface TrumpIndicatorProps {
  trump: Trump
  /** Server-supplied Over/Under of the round, with the distance `n` from 13. */
  overUnder: OverUnder | null
  n: number | null
}

/** Top-right badge: trump symbol plus +N (red, Over) or -N (blue, Under). Shows what the server sent. */
export function TrumpIndicator({ trump, overUnder, n }: TrumpIndicatorProps) {
  const over = overUnder === 'Over'
  const label = overUnder === null || n === null ? null : n === 0 ? '=' : over ? `+${n}` : `−${n}`
  const color = n === 0 ? '#fff' : over ? '#ef4444' : '#3b82f6'
  return (
    <div data-testid="trump-indicator" className="inline-flex items-center gap-2 rounded-xl px-3 py-1.5"
      style={{ background: 'rgba(26,26,26,0.9)', border: '1px solid #333', backdropFilter: 'blur(4px)' }}>
      <span data-testid="trump-symbol" style={{ fontSize: 18, color: TRUMP_COLOR[trump] }}>{TRUMP_SYMBOL[trump]}</span>
      {label !== null && (
        <>
          <div style={{ width: 1, height: 18, background: '#444' }} />
          <span data-testid="trump-balance" style={{ fontSize: 13, fontFamily: 'monospace', color }}>{label}</span>
        </>
      )}
    </div>
  )
}
