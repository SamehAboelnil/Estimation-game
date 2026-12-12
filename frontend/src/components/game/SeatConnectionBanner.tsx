import { UNWIRED_UI } from '../../config/features'
import { UNWIRED_TEXT } from '../../config/unwiredText'
import type { SeatConnection } from '../../hooks/useSeatConnection'

/** "<name> lost connection" / "<name> is back" for another person at the table. Renders nothing unless the flag is on. */
export function SeatConnectionBanner({ change }: { change: SeatConnection | null }) {
  if (!UNWIRED_UI || change === null) return null
  return (
    <div data-testid="seat-connection-banner" role="status" data-away={String(change.away)}
      className="pointer-events-none absolute inset-x-0 top-12 z-30 flex justify-center px-3 land:top-10">
      <span className="rounded-full px-4 py-1.5 text-sm animate-rise" style={{ background: change.away ? 'rgba(42,20,18,0.92)' : 'rgba(16,36,26,0.92)', border: `1px solid ${change.away ? '#FF6B6B' : '#4EBA6F'}`, color: '#F5F3EC' }}>
        {change.away ? UNWIRED_TEXT.lostConnection(change.name) : UNWIRED_TEXT.backOnline(change.name)}
      </span>
    </div>
  )
}