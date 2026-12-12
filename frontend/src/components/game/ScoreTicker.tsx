import { motion } from 'motion/react'
import { useReduceMotion } from '../../hooks/useReduceMotion'
import { useTween } from '../../hooks/useTween'
import { signed } from '../../lib/signed'

/** What a seat's score chip shows when a round has just been scored: two server numbers and the server's `made`. */
export interface ScoreEffect {
  /** New total (`scores_after[seat]`). */
  to: number
  /** This round's points for the seat (`players[i].total`); the chip counts from `to - delta`. */
  delta: number
  /** The bid was made (`players[i].made`): glow and pop; otherwise red flash and shake. */
  made: boolean
  /** Stagger before this seat starts, in ms. */
  delay: number
}

/** Stagger between seats (ms). */
export const TICK_STAGGER_MS = 180
/** Start delay (ms) of a seat's ticker: the viewer first, then the others clockwise (D78). */
export function tickDelay(seat: number, mySeat: number): number {
  return ((seat - mySeat + 4) % 4) * TICK_STAGGER_MS
}

const COUNT_MS = 1100
const LEAD_MS = 250

interface ScoreTickerProps {
  effect: ScoreEffect
  /** Test id of the chip (`seat-<seat>-score` or `my-seat-score`); the floating delta gets `<testId>-delta` (D78). */
  testId: string
  /** Position and size of the chip (the caller owns where it sits). */
  className: string
}

/**
 * A seat's score counting in place after a round: a made bid glows green, pops and floats "+N"; a miss flashes red,
 * shakes and floats "−N". Display of two server numbers only (to and delta); nothing is scored here. The chip text
 * is at least 14 px bold (D61).
 */
export function ScoreTicker({ effect, className, testId }: ScoreTickerProps) {
  const reduce = useReduceMotion()
  const { to, delta, made, delay } = effect
  const v = useTween(to - delta, to, COUNT_MS, delay + LEAD_MS, reduce)
  const win = made
  const sign = signed(delta)
  const style = win
    ? { background: 'linear-gradient(180deg, #1f9d4d, #14532d)', border: '2px solid #4ADE80', boxShadow: '0 0 14px rgba(78,186,111,0.75)' }
    : { background: 'linear-gradient(180deg, #dc2626, #7f1d1d)', border: '2px solid #f87171', boxShadow: '0 0 12px rgba(255,107,107,0.55)' }
  return (
    <motion.div
      data-testid={testId}
      data-result={win ? 'win' : 'loss'}
      role="status"
      aria-label={`${sign} points, total ${to}`}
      initial={{ scale: 1, x: 0 }}
      animate={reduce ? undefined : win ? { scale: [1, 1.35, 1] } : { x: [0, -5, 5, -4, 4, 0] }}
      transition={{ duration: win ? 0.6 : 0.45, delay: (delay + LEAD_MS) / 1000 }}
      className={`${className} relative`}
      style={{ ...style, color: '#fff' }}
    >
      <span data-testid="score-chip" data-result={win ? 'win' : 'loss'} className="text-sm font-bold md:text-base lg:text-lg">{v}</span>
      <motion.span
        data-testid={`${testId}-delta`}
        aria-hidden
        initial={reduce ? false : { opacity: 0, y: 4, scale: 0.8 }}
        animate={reduce ? undefined : { opacity: [0, 1, 1, 0], y: [4, -14, -22, -34], scale: [0.8, 1.15, 1, 1] }}
        transition={{ duration: 2.4, times: [0, 0.15, 0.7, 1], delay: delay / 1000 }}
        className="pointer-events-none absolute -top-3 left-1/2 z-20 -translate-x-1/2 whitespace-nowrap text-base font-bold drop-shadow-[0_2px_4px_rgba(0,0,0,0.9)]"
        style={{ color: delta >= 0 ? '#4ADE80' : '#FF6B6B' }}
      >
        <span data-testid="score-delta">{sign}</span>
      </motion.span>
    </motion.div>
  )
}