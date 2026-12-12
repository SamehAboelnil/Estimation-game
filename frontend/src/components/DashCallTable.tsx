import { TableShell } from './TableShell'
import { useTableStore } from '../store/tableStore'
import { dashChoices } from '../lib/legal'
import { useDeadlineSeconds } from '../hooks/useDeadline'
import { seatNames, turnSeat } from '../lib/viewSelectors'
import { BID_TEXT } from '../config/bidText'
import { PANEL_STYLE } from './game/panelStyle'

/** Dash decision panel. Buttons enable only from `view.legal_actions` (D8). */
export function DashCallTable() {
  const view = useTableStore((s) => s.view)
  const room = useTableStore((s) => s.room)
  const deadlineAt = useTableStore((s) => s.deadlineAt)
  const act = useTableStore((s) => s.act)
  const seconds = useDeadlineSeconds(deadlineAt, false)

  const choices = view ? dashChoices(view) : {}
  const mine = choices.dash !== undefined || choices.continue !== undefined
  const turn = view ? turnSeat(view) : null
  const who = turn !== null ? seatNames(room)[turn] || `Player ${turn + 1}` : ''

  const sheet = mine ? (
    <div className="rounded-2xl p-4 text-center" style={PANEL_STYLE}>
      <p className="text-xl mb-1 flex items-baseline justify-center gap-2" style={{ color: '#fff', fontFamily: 'var(--font-display)' }}>
        Dash Call?
        {seconds !== null && (
          <span data-testid="dash-timer" className="text-sm" style={{ color: seconds <= 3 ? '#ef4444' : '#6b7280' }}>{seconds}s</span>
        )}
      </p>
      <p data-testid="dash-explain" className="text-sm mb-3" style={{ color: '#a1a1aa' }}>{BID_TEXT.dashExplain}</p>
      <div className="flex gap-3 justify-center">
        <button onClick={() => choices.dash && act(choices.dash)} disabled={choices.dash === undefined} data-testid="dash-yes" className="flex flex-1 items-center justify-center gap-2 px-5 py-2 rounded-lg min-h-11" style={{ background: '#222', color: choices.dash ? '#e4e4e7' : '#555', fontSize: 16, border: '1px solid #333' }}>
          <span className="w-6 h-6 rounded flex items-center justify-center text-sm" style={{ background: '#22c55e' }}>✓</span> {BID_TEXT.dashYes}
        </button>
        <button onClick={() => choices.continue && act(choices.continue)} disabled={choices.continue === undefined} aria-label={BID_TEXT.dashNoLabel} data-testid="dash-no" className="flex flex-1 items-center justify-center gap-2 px-5 py-2 rounded-lg min-h-11" style={{ background: '#222', color: choices.continue ? '#e4e4e7' : '#555', fontSize: 16, border: '1px solid #333' }}>
          <span className="w-6 h-6 rounded flex items-center justify-center text-sm" style={{ background: '#ef4444' }}>✕</span> {BID_TEXT.dashNo}
        </button>
      </div>
    </div>
  ) : null

  return (
    <TableShell testId="dash-call-table" popup="low" decidingSeat={turn} panel={sheet}>
      {!mine && (
        <div data-testid="dash-waiting" className="text-center" style={{ color: 'rgba(255,255,255,0.5)', fontFamily: 'var(--font-display)', letterSpacing: 2 }}>
          <p className="text-sm sm:text-base md:text-lg">DASH DECISION</p>
          <p className="text-xs mt-1" style={{ color: 'rgba(255,255,255,0.3)' }}>{who} is deciding</p>
        </div>
      )}
    </TableShell>
  )
}