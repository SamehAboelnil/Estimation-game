import { TableShell } from './TableShell'
import { useTableStore } from '../store/tableStore'
import { dashChoices } from '../lib/legal'
import { useDeadlineSeconds } from '../hooks/useDeadline'
import { seatNames, turnSeat } from '../lib/viewSelectors'
import { BID_TEXT } from '../config/bidText'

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

  return (
    <TableShell testId="dash-call-table" popup="low" decidingSeat={turn}>
      {mine ? (
        <div className="rounded-xl p-2 sm:p-6 md:p-8 text-center max-sm:w-[255px]" style={{ background: 'rgba(26,26,26,0.95)', border: '1px solid #333', boxShadow: '0 20px 60px rgba(0,0,0,0.7)' }}>
          <p className="text-lg sm:text-xl md:text-2xl lg:text-3xl mb-1 flex items-baseline justify-center gap-2" style={{ color: '#fff', fontFamily: 'var(--font-display)' }}>
            Dash Call?
            {seconds !== null && (
              <span data-testid="dash-timer" className="text-sm" style={{ color: seconds <= 3 ? '#ef4444' : '#6b7280' }}>{seconds}s</span>
            )}
          </p>
          <p data-testid="dash-explain" className="text-xs sm:text-sm mb-2 sm:mb-4" style={{ color: '#a1a1aa' }}>{BID_TEXT.dashExplain}</p>
          <div className="flex gap-3 sm:gap-4 md:gap-5 justify-center">
            <button onClick={() => choices.dash && act(choices.dash)} disabled={choices.dash === undefined} data-testid="dash-yes" className="flex items-center gap-2 px-5 sm:px-6 md:px-8 py-2 sm:py-2.5 md:py-3 rounded-lg min-h-[44px]" style={{ background: '#222', color: choices.dash ? '#e4e4e7' : '#555', fontSize: 'clamp(14px, 1.2vw, 20px)', border: '1px solid #333' }}>
              <span className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7 rounded flex items-center justify-center text-xs sm:text-sm" style={{ background: '#22c55e' }}>✓</span> Yes
            </button>
            <button onClick={() => choices.continue && act(choices.continue)} disabled={choices.continue === undefined} data-testid="dash-no" className="flex items-center gap-2 px-5 sm:px-6 md:px-8 py-2 sm:py-2.5 md:py-3 rounded-lg min-h-[44px]" style={{ background: '#222', color: choices.continue ? '#e4e4e7' : '#555', fontSize: 'clamp(14px, 1.2vw, 20px)', border: '1px solid #333' }}>
              <span className="w-5 h-5 sm:w-6 sm:h-6 md:w-7 md:h-7 rounded flex items-center justify-center text-xs sm:text-sm" style={{ background: '#ef4444' }}>✕</span> No
            </button>
          </div>
        </div>
      ) : (
        <div data-testid="dash-waiting" className="text-center" style={{ color: 'rgba(255,255,255,0.5)', fontFamily: 'var(--font-display)', letterSpacing: 2 }}>
          <p className="text-sm sm:text-base md:text-lg">DASH DECISION</p>
          <p className="text-xs mt-1" style={{ color: 'rgba(255,255,255,0.3)' }}>{who} is deciding</p>
        </div>
      )}
    </TableShell>
  )
}
