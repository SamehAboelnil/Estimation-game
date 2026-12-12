import { scoreRows } from '../../lib/viewSelectors'
import type { RoundResult } from '../../types/generated/RoundResult'

interface RoundEndScoreboardProps {
  round: number
  totalRounds: number
  /** The scored result; null for a void round. */
  result: RoundResult | null
  /** Set when the round was void (RoundVoid event): everyone passed. */
  voided: { round: number; nextMultiplier: number } | null
  names: string[]
  mySeat: number
  /** Online only (D38): opens the Verify deal dialog for this round. */
  onVerify?: () => void
}

/** Round-end screen. Copies the server's RoundResult (D8): no scoring happens here. */
export function RoundEndScoreboard({ round, totalRounds, result, voided, names, mySeat, onVerify }: RoundEndScoreboardProps) {
  const rows = result ? scoreRows(result, names) : []
  return (
    <div data-testid="round-end-scoreboard" className="w-full h-full overflow-y-auto flex items-start sm:items-center justify-center py-4" style={{ background: 'rgba(8,12,8,0.72)' }}>
      <div className="result-in rounded-2xl flex flex-col overflow-hidden" style={{ background: '#1a1a1a', maxWidth: 500, width: '94%', boxShadow: '0 24px 80px rgba(0,0,0,0.75)' }}>
        <div className="pt-5 pb-2 px-5 text-center">
          <span style={{ color: '#a1a1aa', fontSize: 12, letterSpacing: 2, textTransform: 'uppercase' }}>Round {round} of {totalRounds}</span>
          <h2 style={{ fontFamily: 'var(--font-display)', color: '#fff', fontSize: 22, letterSpacing: 1, marginTop: 4 }}>
            {result === null ? 'Round Void' : 'Round Complete'}
          </h2>
          {result !== null && result.multiplier > 1 && (
            <span data-testid="round-multiplier" style={{ color: '#eab308', fontSize: 12 }}>Scored ×{result.multiplier}</span>
          )}
        </div>

        {result === null && (
          <div data-testid="void-notice" className="mx-5 mb-4 py-3 rounded-lg text-center" style={{ background: '#27272a', border: '1px solid #444' }}>
            <p style={{ color: '#e4e4e7', fontSize: 13 }}>Everyone passed: no play, no score.</p>
            {voided !== null && voided.nextMultiplier > 1 && (
              <p data-testid="next-multiplier" style={{ color: '#eab308', fontSize: 12, marginTop: 4 }}>Next scored round ×{voided.nextMultiplier}</p>
            )}
          </div>
        )}

        {result !== null && result.saaydeh && (
          <div data-testid="saaydeh-banner" className="mx-5 mb-3 py-2 rounded-lg text-center" style={{ background: 'linear-gradient(135deg, #b91c1c, #991b1b)', border: '1px solid #dc2626' }}>
            <span style={{ color: '#fca5a5', fontSize: 13, fontFamily: 'var(--font-display)', letterSpacing: 2 }}>SA'AYDEH — everyone missed, no points</span>
          </div>
        )}

        {result !== null && (
          <>
            <div className="px-5 pb-1">
              <div className="grid grid-cols-5 gap-1 py-2" style={{ borderBottom: '1px solid #333' }}>
                {['Player', 'Bid', 'Won', '±Pts', 'Total'].map((h) => (
                  <span key={h} className="text-center" style={{ color: '#a1a1aa', fontSize: 12, textTransform: 'uppercase', letterSpacing: 1 }}>{h}</span>
                ))}
              </div>
            </div>
            <div className="px-5 pb-4">
              {rows.map((r, i) => (
                <div key={r.seat} data-testid={`round-row-${r.seat}`} className="row-rise grid grid-cols-5 gap-1 py-2 rounded-lg mb-1"
                  style={{
                    background: r.made ? 'rgba(34,197,94,0.08)' : 'rgba(239,68,68,0.08)',
                    border: `1px solid ${r.seat === mySeat ? '#eab308' : r.made ? 'rgba(34,197,94,0.2)' : 'rgba(239,68,68,0.15)'}`,
                    padding: '8px 6px',
                    animationDelay: `${60 + i * 50}ms`,
                  }}>
                  <span className="text-center" style={{ color: '#e4e4e7', fontSize: 13 }}>{r.name || `Player ${r.seat + 1}`}{r.role === 'Dash' ? ' (Dash)' : ''}</span>
                  <span className="text-center" style={{ color: '#a1a1aa', fontSize: 13 }}>{r.estimate}</span>
                  <span className="text-center" style={{ color: '#a1a1aa', fontSize: 13 }}>{r.tricks}</span>
                  <span data-testid={`round-points-${r.seat}`} className="text-center" style={{ color: r.total >= 0 ? '#22c55e' : '#ef4444', fontSize: 13 }}>{r.total >= 0 ? '+' : ''}{r.total}</span>
                  <span className="text-center" style={{ color: '#eab308', fontSize: 13, fontFamily: 'var(--font-display)' }}>{r.scoreAfter}</span>
                </div>
              ))}
            </div>
            {result.next_multiplier > 1 && (
              <p data-testid="next-multiplier" className="px-5 pb-3 text-center" style={{ color: '#eab308', fontSize: 12 }}>Next scored round ×{result.next_multiplier}</p>
            )}
          </>
        )}

        {onVerify && (
          <button data-testid="verify-deal-link" type="button" onClick={onVerify} className="mx-auto mb-2 underline"
            style={{ color: '#a1a1aa', fontSize: 12, background: 'none', border: 'none', cursor: 'pointer' }}>
            Verify deal
          </button>
        )}
        <p className="px-5 pb-5 text-center" style={{ color: '#666', fontSize: 12 }}>Next round starts automatically…</p>
      </div>
    </div>
  )
}
