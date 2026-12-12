import type { ReactNode } from 'react'
import { ArrowDown, Crown } from 'lucide-react'
import { useDeadlineSeconds } from '../../hooks/useDeadline'
import { useReduceMotion } from '../../hooks/useReduceMotion'
import { MY_SEAT_TEXT } from '../../config/mySeatText'
import type { SeatPlayer } from '../../lib/tableHelpers'
import { ScoreTicker, type ScoreEffect } from './ScoreTicker'

/** Seconds at or under which the turn countdown turns red (the strip's own ring plays the tick sound). */
const URGENT_SECONDS = 3

interface MySeatCardProps {
  player: SeatPlayer
  /** It is the viewer's turn to act (bid, call or play). */
  turn: boolean
  /** performance.now()-based deadline of the viewer's turn, shown as plain seconds (D32). */
  deadlineAt: number | null
  /** A round has just been scored: the score ticks in place and the card glows (made) or dims (missed). */
  scoreEffect?: ScoreEffect
  /** The live 3D picture (a `SeatPicture` drawn into the shared canvas), or null for the 2D portrait. */
  live: ReactNode | null
}

/**
 * The viewer's own seat as a big 128 px card in the top-left corner of a phone held sideways (D80, `land:` only).
 * Name, score badge (14 px bold, D61), bid and tricks, Dash and Avoid, King/Kouz and the turn tag all live on it.
 * No emote button while the unwired UI is off (D74), no settings or info (D42), and no backdrop-filter, which would
 * blur the 3D canvas drawn under it. Display only: every number is the server's.
 */
export function MySeatCard({ player, turn, deadlineAt, scoreEffect, live }: MySeatCardProps) {
  const reduce = useReduceMotion()
  const seconds = useDeadlineSeconds(turn ? deadlineAt : null, false)
  const scored = scoreEffect !== undefined
  const status = scored ? (scoreEffect.made ? 'made' : 'missed') : undefined
  const chip = player.bid !== null ? MY_SEAT_TEXT.bid(player.bid, player.tricks) : player.passed ? MY_SEAT_TEXT.passed : player.tricks > 0 ? MY_SEAT_TEXT.won(player.tricks) : '\u00a0'
  const chipClass = 'min-w-8 h-8 px-1.5 rounded-md flex items-center justify-center shrink-0'
  const score = scoreEffect !== undefined ? (
    <ScoreTicker effect={scoreEffect} className={chipClass} testId="my-seat-score" />
  ) : (
    <div
      data-testid="my-seat-score"
      className={chipClass}
      style={{
        background: player.score < 0 ? 'linear-gradient(180deg, #dc2626, #7f1d1d)' : 'linear-gradient(180deg, #16a34a, #14532d)',
        color: '#fff',
        border: player.score < 0 ? '2px solid #f87171' : '2px solid #22c55e',
        boxShadow: '0 2px 8px rgba(0,0,0,0.5)',
      }}
    >
      <span className="text-sm font-bold">{player.score}</span>
    </div>
  )

  return (
    <div
      data-testid="my-seat-card"
      data-turn={turn ? 'true' : 'false'}
      data-score-result={status}
      className={`absolute left-2 top-1 z-30 hidden w-[128px] flex-col rounded-2xl land:flex${scored ? (scoreEffect.made ? ' seat-glow' : ' seat-dim') : ''}`}
      style={{
        border: `2px solid ${turn ? '#eab308' : 'rgba(232,201,106,0.4)'}`,
        animation: turn && !reduce ? 'pulse-border 1.5s ease-in-out infinite' : undefined,
        animationDelay: scored ? `${scoreEffect.delay}ms` : undefined,
      }}
    >
      {/* The picture: no background of its own, so the shared 3D canvas under the table shows through it. */}
      <div className="relative h-[124px]">
        {live !== null ? (
          <div data-testid="my-seat-3d" className="absolute inset-0 overflow-hidden rounded-t-xl">{live}</div>
        ) : (
          <div className="grid h-full place-items-center rounded-t-xl" style={{ background: 'radial-gradient(circle at 50% 35%, rgba(232,201,106,0.2), rgba(0,0,0,0.3) 70%)' }}>
            <img data-testid="my-seat-portrait" src={player.avatarUrl} alt={player.name} className="h-[84px] w-[84px] rounded-2xl object-cover" style={{ border: '3px solid rgba(255,255,255,0.3)' }} />
          </div>
        )}
        {status === 'missed' && <div aria-hidden className="pointer-events-none absolute inset-0 rounded-t-xl bg-black/35" />}
        {(player.hasDash || player.avoid) && (
          <div className="pointer-events-none absolute inset-x-0 top-1 z-20 flex flex-col items-center gap-1">
            {player.hasDash && (
              <span data-testid="my-seat-dash" className="rounded-md px-2 py-0.5 text-xs font-bold" style={{ background: 'linear-gradient(135deg, #b45309, #78350f)', color: '#fbbf24', letterSpacing: 2, border: '1px solid #d97706' }}>{MY_SEAT_TEXT.dash}</span>
            )}
            {player.avoid && (
              <span data-testid="my-seat-avoid" className="animate-pulse rounded-md px-2 py-0.5 text-xs font-bold" style={{ background: '#dc2626', color: '#fff', letterSpacing: 2, border: '1px solid #fca5a5' }}>{MY_SEAT_TEXT.avoid}</span>
            )}
          </div>
        )}
        {player.standing !== null && (
          <span
            data-testid="my-seat-standing"
            role="img"
            aria-label={`${MY_SEAT_TEXT.you}: ${player.standing === 'King' ? MY_SEAT_TEXT.king : MY_SEAT_TEXT.kouz}`}
            className="absolute right-1 top-1 z-20 flex h-6 w-6 items-center justify-center rounded-full"
            style={player.standing === 'King' ? { background: '#111', border: '2px solid #eab308', color: '#eab308' } : { background: '#dc2626', border: '2px solid #fff', color: '#fff' }}
          >
            {player.standing === 'King' ? <Crown className="h-3.5 w-3.5" /> : <ArrowDown className="h-3.5 w-3.5" />}
          </span>
        )}
        {turn && (
          <span data-testid="my-seat-turn" className="absolute bottom-1.5 left-1.5 z-20 rounded-full px-2 py-0.5 text-xs font-semibold" style={{ background: '#eab308', color: '#0A120D' }}>
            {MY_SEAT_TEXT.yourTurn}
            {seconds !== null && <span data-testid="my-seat-seconds" className="ml-1 font-num" style={{ color: seconds <= URGENT_SECONDS ? '#991b1b' : undefined }}>{MY_SEAT_TEXT.seconds(seconds)}</span>}
          </span>
        )}
      </div>
      {/* Text part: solid enough to read over the felt (no backdrop-filter). */}
      <div className="rounded-b-[14px] px-2 pb-1 pt-1.5" style={{ background: 'rgba(8,12,8,0.72)' }}>
        <div className="flex items-center justify-between gap-1">
          <span className="truncate text-sm font-semibold text-chalk">{MY_SEAT_TEXT.you}</span>
          {score}
        </div>
        <div data-testid="my-seat-chip" className="truncate font-num text-xs text-sage">{chip}</div>
      </div>
    </div>
  )
}
