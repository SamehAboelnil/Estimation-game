import type { ReactNode } from 'react'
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

/** Final standings from the server's FinalResult; tied seats share a rank (D8: ordering only). */
export function GameEndScoreboard({ result, names, mySeat, onHome, onPlayAgain, verifiable, onVerify, renderAction, avatars }: GameEndScoreboardProps) {
  const rows = finalRows(result, names, mySeat)
  const me = rows.find((r) => r.isMe)
  return (
    <div data-testid="game-end-scoreboard" className="w-full h-full overflow-y-auto flex items-start sm:items-center justify-center py-4" style={{ background: 'rgba(8,12,8,0.72)' }}>
      <div className="result-in rounded-2xl flex flex-col overflow-hidden" style={{ background: '#1a1a1a', maxWidth: 440, width: '94%', boxShadow: '0 24px 80px rgba(0,0,0,0.75), 0 0 0 1px rgba(234,179,8,0.25)' }}>
        <div className="pt-5 pb-1 text-center px-5">
          <span style={{ color: '#a1a1aa', fontSize: 12, letterSpacing: 2, textTransform: 'uppercase' }}>Game Over</span>
          <h2 data-testid="result-headline" style={{ fontFamily: 'var(--font-display)', color: '#eab308', fontSize: 28, letterSpacing: 1, marginTop: 4 }}>{resultHeadline(rows)}</h2>
          {me && <p data-testid="result-place" style={{ color: '#e4e4e7', fontSize: 14, marginTop: 4 }}>{TABLE_TEXT.youFinished(placeWord(me.rank))}</p>}
        </div>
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
        <div className="px-5 pb-5 flex flex-col gap-2">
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
