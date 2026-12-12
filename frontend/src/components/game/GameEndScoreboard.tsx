import type { ReactNode } from 'react'
import { UNWIRED_UI } from '../../config/features'
import { UNWIRED_TEXT } from '../../config/unwiredText'
import { RewardsTally, type Rewards } from './RewardsTally'
import { Crown } from 'lucide-react'
import { useReduceMotion } from '../../hooks/useReduceMotion'
import { useTween } from '../../hooks/useTween'
import { TABLE_TEXT } from '../../config/tableText'
import { finalRows, type FinalRow } from '../../lib/viewSelectors'
import type { FinalResult } from '../../types/generated/FinalResult'

interface GameEndScoreboardProps {
  result: FinalResult
  names: string[]
  mySeat: number
  onHome: () => void
  /** Offline only: start a fresh game (D30). */
  onPlayAgain?: () => void
  /** Not wired yet (D74): shown only with the unwired-UI flag on and a handler. */
  onRematch?: () => void
  /** Not wired yet (D74): coins and XP earned, shown only with the flag on. */
  rewards?: Rewards
  /** Online only (D38): revealed rounds that can be verified, in order. */
  verifiable?: { round: number; void: boolean }[]
  onVerify?: (round: number) => void
  /** Online only: something shown beside a seat's name (the Add friend button). */
  renderAction?: (seat: number) => ReactNode
  /** Portrait for each seat, same order as the room. */
  avatars?: string[]
}

function placeWord(rank: number): string {
  if (rank === 1) return '1st'
  if (rank === 2) return '2nd'
  if (rank === 3) return '3rd'
  return `${rank}th`
}

function resultHeadline(rows: FinalRow[]): string {
  const winners = rows.filter((r) => r.winner)
  const me = rows.find((r) => r.isMe)
  if (me?.winner && winners.length === 1) return TABLE_TEXT.youWon
  if (me?.winner) return TABLE_TEXT.youTied
  if (winners.length === 1) {
    const name = winners[0].name || `Player ${winners[0].seat + 1}`
    return TABLE_TEXT.theyWon(name)
  }
  return TABLE_TEXT.sharedWin
}

const RANK_STYLES: Record<number, { bg: string; border: string; accent: string; label: string }> = {
  1: { bg: 'linear-gradient(135deg, rgba(234,179,8,0.15), rgba(202,138,4,0.08))', border: '#eab308', accent: '#eab308', label: '🏆' },
  2: { bg: 'linear-gradient(135deg, rgba(192,192,192,0.1), rgba(150,150,150,0.05))', border: '#999', accent: '#ccc', label: '🥈' },
  3: { bg: 'linear-gradient(135deg, rgba(205,127,50,0.1), rgba(180,100,30,0.05))', border: '#b87333', accent: '#cd7f32', label: '🥉' },
  4: { bg: 'rgba(40,40,40,0.5)', border: '#333', accent: '#666', label: '4th' },
}

/** Stage timing (ms): everything has landed well inside the 3 s the winner moment may take (D76). */
const STAGE_COUNT_MS = 1200
const STAGE_LEAD_MS = 350

/** One winner on the stage: crown, portrait, name and a score that counts up. A tie shows every first place. */
function WinnerCard({ row, picture, reduce, index }: { row: FinalRow; picture: string | undefined; reduce: boolean; index: number }) {
  const shown = useTween(0, row.score, STAGE_COUNT_MS, STAGE_LEAD_MS + index * 120, reduce)
  const name = row.name || `Player ${row.seat + 1}`
  return (
    <div data-testid={`winner-card-${row.seat}`} className="relative flex w-28 flex-col items-center gap-1 land:w-24">
      <Crown aria-hidden className={`h-7 w-7 text-gold drop-shadow-[0_2px_6px_rgba(232,201,106,0.7)] ${reduce ? '' : 'animate-rise'}`} style={reduce ? undefined : { animationDelay: `${STAGE_LEAD_MS + index * 120}ms` }} />
      {picture !== undefined
        ? <img data-testid={`winner-portrait-${row.seat}`} src={picture} alt="" width={72} height={72} className="h-[72px] w-[72px] rounded-2xl object-cover land:h-14 land:w-14" style={{ border: '3px solid #E8C96A', boxShadow: '0 0 24px rgba(232,201,106,0.55)' }} />
        : <span className="grid h-[72px] w-[72px] place-items-center rounded-2xl text-2xl font-display land:h-14 land:w-14" style={{ border: '3px solid #E8C96A', background: '#121E16', color: '#E8C96A' }}>{name.slice(0, 1).toUpperCase()}</span>}
      <span className="max-w-full truncate text-sm text-chalk">{name}</span>
      <span data-testid={`winner-score-${row.seat}`} className="font-num text-2xl font-bold text-gold">{shown}</span>
    </div>
  )
}

/** The staged winner moment: rays behind the winner portraits, crowns dropping in, scores counting up. */
function WinnerStage({ rows, avatars }: { rows: FinalRow[]; avatars?: string[] }) {
  const reduce = useReduceMotion()
  const winners = rows.filter((r) => r.winner)
  if (winners.length === 0) return null
  return (
    <div data-testid="winner-stage" className="relative mx-5 mb-1 mt-3 flex flex-wrap items-end justify-center gap-4 overflow-hidden rounded-2xl py-4 land:py-2" style={{ background: 'rgba(232,201,106,0.06)' }}>
      <div aria-hidden data-testid="winner-rays" className={`pointer-events-none absolute left-1/2 top-1/2 h-[420px] w-[420px] -translate-x-1/2 -translate-y-1/2 opacity-40 ${reduce ? '' : 'animate-rays'}`}
        style={{ background: 'repeating-conic-gradient(from 0deg, rgba(232,201,106,0.5) 0deg 8deg, transparent 8deg 24deg)', maskImage: 'radial-gradient(circle, #000 0%, transparent 62%)', WebkitMaskImage: 'radial-gradient(circle, #000 0%, transparent 62%)' }} />
      {winners.map((w, i) => <WinnerCard key={w.seat} row={w} picture={avatars?.[w.seat]} reduce={reduce} index={i} />)}
    </div>
  )
}
/** Final standings from the server's FinalResult; tied seats share a rank (D8: ordering only). */
export function GameEndScoreboard({ result, names, mySeat, onHome, onPlayAgain, onRematch, rewards, verifiable, onVerify, renderAction, avatars }: GameEndScoreboardProps) {
  const rows = finalRows(result, names, mySeat)
  const me = rows.find((r) => r.isMe)
  return (
    <div data-testid="game-end-scoreboard" className="w-full h-full overflow-y-auto flex items-start sm:items-center justify-center py-4" style={{ background: 'rgba(8,12,8,0.72)' }}>
      <div className="result-in rounded-2xl flex flex-col overflow-hidden" style={{ background: '#1a1a1a', maxWidth: 440, width: '94%', boxShadow: '0 24px 80px rgba(0,0,0,0.75), 0 0 0 1px rgba(234,179,8,0.25)' }}>
        <div className="pt-5 pb-1 text-center px-5">
          <span style={{ color: '#a1a1aa', fontSize: 12, letterSpacing: 2, textTransform: 'uppercase' }}>Game Over</span>
          <h2 data-testid="result-headline" style={{ fontFamily: 'var(--font-display)', color: '#eab308', fontSize: 28, letterSpacing: 1, marginTop: 4 }}>{resultHeadline(rows)}</h2>
          {me && (
            <div className="mt-1 flex items-center justify-center gap-2">
              <span data-testid="place-pill" className="rounded-full px-2.5 py-0.5 text-xs font-bold" style={{ background: me.winner ? '#E8C96A' : '#2a2a2a', color: me.winner ? '#0B1410' : '#e4e4e7', border: '1px solid rgba(232,201,106,0.5)' }}>{placeWord(me.rank)}</span>
              <p data-testid="result-place" style={{ color: '#e4e4e7', fontSize: 14 }}>{TABLE_TEXT.youFinished(placeWord(me.rank))}</p>
            </div>
          )}
        </div>
        <WinnerStage rows={rows} avatars={avatars} />
        <div className="px-5 py-4 flex flex-col gap-2">
          {rows.map((r, i) => {
            const s = RANK_STYLES[Math.min(r.rank, 4)]
            const picture = avatars?.[r.seat]
            return (
              <div key={r.seat} data-testid={`final-row-${r.seat}`} data-rank={r.rank} className="row-rise flex items-center gap-3 rounded-xl px-4 py-3"
                style={{ background: s.bg, border: `1px solid ${r.isMe ? '#eab308' : s.border}40`, boxShadow: r.winner ? '0 0 18px rgba(234,179,8,0.2)' : 'none', animationDelay: `${80 + i * 70}ms` }}>
                <span style={{ fontSize: r.rank <= 3 ? 22 : 14, width: 32, textAlign: 'center', color: s.accent }}>{s.label}</span>
                {picture && <img data-testid={`final-avatar-${r.seat}`} src={picture} alt="" width={40} height={40} className="rounded-lg object-cover shrink-0" style={{ width: 40, height: 40, border: r.winner ? '2px solid #eab308' : '2px solid #333' }} />}
                <div className="flex-1 min-w-0">
                  <span style={{ color: r.isMe ? '#eab308' : '#e4e4e7', fontSize: 14 }}>
                    {r.name || `Player ${r.seat + 1}`} {r.isMe && <span style={{ fontSize: 12, color: '#a1a1aa' }}>(You)</span>}
                  </span>
                </div>
                {!r.isMe && renderAction?.(r.seat)}
                <span style={{ color: s.accent, fontSize: 18, fontFamily: 'var(--font-display)' }}>{r.score}</span>
              </div>
            )
          })}
        </div>
        {verifiable !== undefined && verifiable.length > 0 && onVerify && (
          <div data-testid="verify-rounds" className="px-5 pb-3">
            <div style={{ color: '#a1a1aa', fontSize: 12, letterSpacing: 1, textTransform: 'uppercase' }}>Verify deals</div>
            <div className="flex flex-wrap gap-1 mt-1">
              {verifiable.map((r) => (
                <button key={r.round} type="button" data-testid={`verify-round-${r.round}`} onClick={() => onVerify(r.round)}
                  className="px-2 py-1 rounded" title={r.void ? 'Void round' : undefined}
                  style={{ background: '#2a2a2a', border: '1px solid #444', color: '#e4e4e7', fontSize: 12, cursor: 'pointer' }}>
                  R{r.round}{r.void ? ' (void)' : ''}
                </button>
              ))}
            </div>
          </div>
        )}
        <RewardsTally rewards={rewards} />
        <div className="px-5 pb-5 flex flex-col gap-2">
          {UNWIRED_UI && onRematch && (
            <button data-testid="game-end-rematch" onClick={onRematch} className="w-full py-3 rounded-xl min-h-11"
              style={{ background: 'linear-gradient(135deg, #22c55e, #16a34a)', color: '#fff', fontSize: 14, fontFamily: 'var(--font-display)', border: 'none', cursor: 'pointer' }}>
              {UNWIRED_TEXT.rematch}
            </button>
          )}
          {onPlayAgain && (
            <button data-testid="game-end-play-again" onClick={onPlayAgain} className="w-full py-3 rounded-xl"
              style={{ background: 'linear-gradient(135deg, #22c55e, #16a34a)', color: '#fff', fontSize: 14, fontFamily: 'var(--font-display)', border: 'none', cursor: 'pointer' }}>
              PLAY AGAIN
            </button>
          )}
          <button data-testid="game-end-home" onClick={onHome} className="w-full py-3 rounded-xl"
            style={{ background: '#2a2a2a', color: '#a1a1aa', fontSize: 14, fontFamily: 'var(--font-display)', border: '1px solid #444', cursor: 'pointer' }}>
            HOME
          </button>
        </div>
      </div>
    </div>
  )
}
