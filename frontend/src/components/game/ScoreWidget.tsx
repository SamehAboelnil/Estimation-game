import type { OverUnder } from '../../types/generated/OverUnder'

export interface ScoreWidgetRow {
  seat: number
  name: string
  /** Estimate once made, else null. */
  estimate: number | null
  tricks: number
  score: number
  active: boolean
}

interface ScoreWidgetProps {
  round: number
  totalRounds: number
  overUnder: OverUnder | null
  rows: ScoreWidgetRow[]
}

/** Top-left widget: round, OVER/UNDER pill, Bid / Won / Score per seat. Renders server numbers only. */
export function ScoreWidget({ round, totalRounds, overUnder, rows }: ScoreWidgetProps) {
  return (
    <div data-testid="score-widget" className="rounded-xl overflow-hidden"
      style={{ background: 'rgba(26,26,26,0.92)', border: '1px solid #333', backdropFilter: 'blur(4px)', minWidth: 180, maxWidth: 230 }}>
      <div className="px-3 py-1.5 flex items-center justify-between gap-2" style={{ borderBottom: '1px solid #2a2a2a' }}>
        <span style={{ color: '#eab308', fontSize: 12, fontFamily: 'var(--font-display)', letterSpacing: 1 }}>R{round}/{totalRounds}</span>
        {overUnder !== null && (
          <span data-testid="over-under-pill" className="px-2 rounded-full"
            style={{ fontSize: 12, letterSpacing: 1, color: '#fff', background: overUnder === 'Over' ? '#b91c1c' : '#1d4ed8' }}>
            {overUnder === 'Over' ? 'OVER' : 'UNDER'}
          </span>
        )}
      </div>
      <div className="px-2 py-1">
        <div className="flex items-center justify-between gap-2 px-1 whitespace-nowrap" style={{ color: '#888', fontSize: 12, letterSpacing: 1 }}>
          <span>PLAYER</span><span>BID · WON · SCORE</span>
        </div>
        {rows.map((p) => (
          <div key={p.seat} data-testid={`score-widget-row-${p.seat}`} className="flex items-center justify-between py-1 px-1 rounded"
            style={{ background: p.active ? 'rgba(234,179,8,0.1)' : 'transparent', borderLeft: p.active ? '2px solid #eab308' : '2px solid transparent' }}>
            <span style={{ color: p.active ? '#eab308' : '#a1a1aa', fontSize: 13, maxWidth: 92, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{p.name}</span>
            <div className="flex items-center gap-2" style={{ fontSize: 13 }}>
              <span style={{ color: '#a1a1aa' }}>{p.estimate ?? '—'}</span>
              <span style={{ color: '#a1a1aa' }}>{p.tricks}</span>
              <span style={{ color: '#e4e4e7', fontFamily: 'monospace', minWidth: 28, textAlign: 'right' }}>{p.score}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  )
}
