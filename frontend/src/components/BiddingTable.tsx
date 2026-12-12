import { useEffect, useState } from 'react'
import { TableShell } from './TableShell'
import { useTableStore } from '../store/tableStore'
import { callGrid, passAction } from '../lib/legal'
import { useDeadlineSeconds } from '../hooks/useDeadline'
import { seatNames, turnSeat } from '../lib/viewSelectors'
import { BID_TEXT } from '../config/bidText'
import type { Trump } from '../types/generated/Trump'

const SUITS: { key: Trump; symbol: string; color: string }[] = [
  { key: 'NoTrump', symbol: '☀', color: '#eab308' },
  { key: 'Spades', symbol: '♠', color: '#fff' },
  { key: 'Hearts', symbol: '♥', color: '#ef4444' },
  { key: 'Diamonds', symbol: '♦', color: '#ef4444' },
  { key: 'Clubs', symbol: '♣', color: '#fff' },
]

/** PASS looks live when legal (secondary button) and like the disabled CALL when not (QA1 #7). */
export const PASS_STYLE = {
  enabled: { background: '#52525b', color: '#fff', border: '1px solid #a1a1aa', cursor: 'pointer' },
  disabled: { background: '#1a1a1a', color: '#444', border: '1px solid #2a2a2a', cursor: 'not-allowed' },
} as const

/** Auction table: number grid + suit buttons enabled only from `callGrid`; PASS and CALL only (D33). */
export function BiddingTable({ overlay }: { overlay?: React.ReactNode }) {
  const view = useTableStore((s) => s.view)
  const room = useTableStore((s) => s.room)
  const deadlineAt = useTableStore((s) => s.deadlineAt)
  const act = useTableStore((s) => s.act)
  const seconds = useDeadlineSeconds(deadlineAt, false)
  const [num, setNum] = useState<number | null>(null)
  const [trump, setTrump] = useState<Trump | null>(null)

  const grid: ReturnType<typeof callGrid> = view ? callGrid(view) : new Map()
  const pass = view ? passAction(view) : undefined
  const isAuction = view?.phase.type === 'Auction'
  const mine = isAuction && (grid.size > 0 || pass !== undefined)
  const legalKey = view?.legal_actions.length ?? 0
  const round = view?.round

  // A new decision (or round) clears the selection; the server's legal set is authoritative.
  useEffect(() => {
    setNum(null)
    setTrump(null)
  }, [legalKey, round])

  const callAction = num !== null && trump !== null ? grid.get(`${num}:${trump}`) : undefined
  const turn = view ? turnSeat(view) : null
  const who = turn !== null ? seatNames(room)[turn] || `Player ${turn + 1}` : 'other player'
  const urgent = seconds !== null && seconds <= 3

  return (
    <TableShell testId="bidding-table" overlay={overlay} popup>
      {isAuction && !mine && (
        <div className="text-center" style={{ color: 'rgba(255,255,255,0.5)', fontFamily: 'var(--font-display)', letterSpacing: 2 }}>
          <p className="text-sm sm:text-base md:text-lg">WAITING...</p>
          <p className="text-xs mt-1" style={{ color: 'rgba(255,255,255,0.3)' }}>{who} is bidding</p>
          {seconds !== null && (
            <p data-testid="waiting-timer" className="text-sm mt-2" style={{ color: urgent ? '#ef4444' : '#6b7280' }}>{seconds}s</p>
          )}
        </div>
      )}
      {mine && (
        <div className="rounded-xl p-2 sm:p-5 md:p-6 [@media(max-height:560px)]:!p-2 max-sm:w-[calc(100%-168px)] sm:min-w-[360px]" style={{ background: 'rgba(26,26,26,0.95)', border: '1px solid #333', boxShadow: '0 20px 60px rgba(0,0,0,0.7)' }}>
          <p data-testid="bid-heading" className="text-xs sm:text-sm text-center mb-2" style={{ color: '#e4e4e7' }}>{BID_TEXT.heading}</p>
          <div className="grid grid-cols-5 sm:grid-cols-7 gap-1 sm:gap-1.5 md:gap-2 mb-2 [@media(max-height:560px)]:!gap-0.5 [@media(max-height:560px)]:!mb-1 justify-items-center">
            {Array.from({ length: 14 }, (_, n) => {
              const enabled = SUITS.some((s) => grid.has(`${n}:${s.key}`))
              return (
                <button key={n} data-testid={`bid-num-${n}`} onClick={() => enabled && setNum(n)} disabled={!enabled}
                  className="w-8 h-8 sm:w-9 sm:h-9 md:w-11 md:h-11 lg:w-12 lg:h-12 [@media(max-height:560px)]:!w-7 [@media(max-height:560px)]:!h-7 rounded-md md:rounded-lg flex items-center justify-center transition-all"
                  style={{
                    fontSize: 'clamp(12px, 1.2vw, 18px)', fontFamily: 'var(--font-display)',
                    background: !enabled ? '#1a1a1a' : num === n ? '#fff' : '#333',
                    color: !enabled ? '#444' : num === n ? '#000' : '#e4e4e7',
                    border: !enabled ? '1px solid #2a2a2a' : num === n ? '2px solid #fff' : '1px solid #444',
                    transform: num === n ? 'scale(1.1)' : 'scale(1)',
                    cursor: enabled ? 'pointer' : 'not-allowed',
                  }}>
                  {n}
                </button>
              )
            })}
          </div>
          <div className="flex justify-center gap-1 sm:gap-3 md:gap-4 mb-1">
            {SUITS.map((s) => {
              const enabled = num === null
                ? Array.from(grid.keys()).some((k) => k.endsWith(`:${s.key}`))
                : grid.has(`${num}:${s.key}`)
              return (
                <button key={s.key} data-testid={`bid-suit-${s.key}`} disabled={!enabled} onClick={() => setTrump(s.key)} className="w-9 h-9 sm:w-10 sm:h-10 md:w-12 md:h-12 lg:w-14 lg:h-14 [@media(max-height:560px)]:!w-8 [@media(max-height:560px)]:!h-8 rounded-lg flex items-center justify-center transition-all" style={{
                  fontSize: 'clamp(16px, 1.5vw, 26px)', background: trump === s.key ? '#2a2a2a' : '#222', color: enabled ? s.color : '#444',
                  border: trump === s.key ? `2px solid ${s.color}` : '1px solid #444',
                  opacity: enabled ? 1 : 0.4,
                  transform: trump === s.key ? 'scale(1.1)' : 'scale(1)',
                }}>
                  {s.symbol}
                </button>
              )
            })}
          </div>
          <p data-testid="bid-suit-help" className="text-xs sm:text-xs text-center mb-1" style={{ color: '#a1a1aa' }}>{BID_TEXT.suitHelp}</p>
          <div className="flex gap-2 sm:gap-3">
            <button onClick={() => pass && act(pass)} data-testid="bid-pass" disabled={pass === undefined} className="flex-1 py-2 sm:py-2.5 md:py-3 [@media(max-height:560px)]:!py-1 rounded-lg min-h-[44px]" style={{ ...(pass ? PASS_STYLE.enabled : PASS_STYLE.disabled), fontSize: 'clamp(14px, 1.3vw, 20px)', fontFamily: 'var(--font-display)' }}>{BID_TEXT.pass}</button>
            <button onClick={() => callAction && act(callAction)} data-testid="bid-call" disabled={callAction === undefined} className="flex-1 py-2 sm:py-2.5 md:py-3 [@media(max-height:560px)]:!py-1 rounded-lg min-h-[44px]" style={{ background: callAction ? 'linear-gradient(135deg, #ef4444, #dc2626)' : '#1a1a1a', color: callAction ? '#fff' : '#444', fontSize: 'clamp(14px, 1.3vw, 20px)', fontFamily: 'var(--font-display)', border: 'none', cursor: callAction ? 'pointer' : 'not-allowed' }}>{BID_TEXT.bid}</button>
          </div>
        </div>
      )}
    </TableShell>
  )
}
