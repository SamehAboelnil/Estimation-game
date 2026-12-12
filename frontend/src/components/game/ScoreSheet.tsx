import { SHEET_TEXT } from '../../config/sheetText'
import type { PlayerView } from '../../types/generated/PlayerView'

interface ScoreSheetProps {
  view: PlayerView
  /** Display names by seat. */
  names: string[]
  onClose: () => void
}

/** Standings sheet: bid, tricks won and total per seat, plus the points of the last scored round. Server numbers only. */
export function ScoreSheet({ view, names, onClose }: ScoreSheetProps) {
  const last = view.last_result
  return (
    <div data-testid="score-sheet" role="dialog" aria-label={SHEET_TEXT.scores}
      className="absolute inset-x-2 top-10 z-40 mx-auto max-w-md rounded-2xl p-3" style={{ background: 'rgba(21,28,23,0.97)', border: '1px solid #243329', maxHeight: '60%', overflowY: 'auto' }}>
      <div className="mb-2 flex items-center justify-between">
        <h2 className="font-display text-lg text-gold">{SHEET_TEXT.scores} <span className="text-sm text-mist">R{view.round}/{view.total_rounds}</span></h2>
        <button type="button" data-testid="score-sheet-close" aria-label={SHEET_TEXT.close} onClick={onClose} className="grid h-11 w-11 place-items-center rounded-full text-chalk" style={{ border: '1px solid #243329' }}>✕</button>
      </div>
      <table className="w-full text-left text-sm text-chalk">
        <thead className="text-xs uppercase tracking-wide text-mist">
          <tr>
            <th className="py-1 font-normal">{SHEET_TEXT.player}</th>
            <th className="py-1 text-right font-normal">{SHEET_TEXT.bid}</th>
            <th className="py-1 text-right font-normal">{SHEET_TEXT.won}</th>
            {last !== null && <th className="py-1 text-right font-normal">{SHEET_TEXT.lastRound(last.round)}</th>}
            <th className="py-1 text-right font-normal">{SHEET_TEXT.total}</th>
          </tr>
        </thead>
        <tbody>
          {view.seats.map((s) => {
            const pts = last?.players.find((p) => p.seat === s.seat)?.total
            return (
              <tr key={s.seat} data-testid={`score-sheet-row-${s.seat}`} style={{ background: s.seat === view.seat ? 'rgba(232,201,106,0.08)' : undefined }}>
                <td className="max-w-[110px] truncate py-1.5">{s.seat === view.seat ? SHEET_TEXT.you : names[s.seat] || `Player ${s.seat + 1}`}</td>
                <td className="py-1.5 text-right font-num">{s.estimate ?? '-'}</td>
                <td className="py-1.5 text-right font-num">{s.tricks}</td>
                {last !== null && (
                  <td className="py-1.5 text-right font-num" data-testid={`score-sheet-last-${s.seat}`}>{pts === undefined ? '-' : pts > 0 ? `+${pts}` : pts < 0 ? `\u2212${-pts}` : SHEET_TEXT.noPoints}</td>
                )}
                <td className="py-1.5 text-right font-num font-bold" style={{ fontSize: 14 }}>{s.score}</td>
              </tr>
            )
          })}
        </tbody>
      </table>
    </div>
  )
}