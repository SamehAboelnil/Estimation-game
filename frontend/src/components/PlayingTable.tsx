import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { PlayingCard } from './game/PlayingCard'
import { TrumpIndicator } from './game/TrumpIndicator'
import { ScoreWidget } from './game/ScoreWidget'
import { TableShell } from './TableShell'
import { useTableStore } from '../store/tableStore'
import { cardKey, playableKeys } from '../lib/legal'
import { serverCardToCardData } from '../lib/cardSort'
import { balance, isMyTurn, seatNames, turnSeat } from '../lib/viewSelectors'
import type { Card } from '../types/generated/Card'
import { PLAY_TEXT, SUIT_COLOR, SUIT_GLYPH, SUIT_WORD } from '../config/playText'
import type { PlayedCard } from '../types/generated/PlayedCard'

// Grid cell per position relative to the viewer: 0 bottom (me), 1 right, 2 top, 3 left.
const POT_CELL = [
  'col-start-2 row-start-3', 'col-start-3 row-start-2', 'col-start-2 row-start-1', 'col-start-1 row-start-2',
]

/** Re-renders once when the sweep window of the finished trick ends. */
function useSweepActive(until: number | null): boolean {
  const [, bump] = useState(0)
  useEffect(() => {
    if (until === null) return
    const left = until - performance.now()
    if (left <= 0) return
    const id = setTimeout(() => bump((n) => n + 1), left)
    return () => clearTimeout(id)
  }, [until])
  return until !== null && performance.now() < until
}

/**
 * How far (px) the pot must move (down is positive) so its top slot clears the seat across the table and its bottom slot the viewer's own seat. The seat is
 * taller than the free space on short windows, so a centred pot would sit under it (#16). Measured,
 * not guessed: 0 when the pot already clears the seat.
 */
function useClearOfAcrossSeat(ref: RefObject<HTMLDivElement>, acrossSeat: number): number {
  const [shift, setShift] = useState(0)
  const shiftRef = useRef(0)
  const measureRef = useRef<() => void>(() => undefined)
  measureRef.current = (): void => {
    const el = ref.current
    const root = el?.closest('[data-testid="playing-table"]')
    const pot = el?.querySelector('[data-testid="pot"]')?.getBoundingClientRect()
    const across = root?.querySelector(`[data-testid="seat-${acrossSeat}"]`)?.getBoundingClientRect()
    const mine = root?.querySelector(`[data-testid="seat-${(acrossSeat + 2) % 4}"]`)?.getBoundingClientRect()
    if (!pot || !across || across.height === 0) return
    // Where the pot would sit with no shift.
    const top = pot.top - shiftRef.current
    const bottom = pot.bottom - shiftRef.current
    // Down enough to clear the across seat; up (if there is room above) when the viewer's seat sits under it.
    const lo = Math.ceil(across.bottom + CLEARANCE_PX - top)
    const under = mine !== undefined && mine.left < pot.right && pot.left < mine.right
    const hi = under ? Math.floor(mine.top - CLEARANCE_PX - bottom) : 0
    const next = Math.max(lo, Math.min(0, hi))
    if (next !== shiftRef.current) { shiftRef.current = next; setShift(next) }
  }
  // After every render (a badge can make the seat taller) and whenever the table is resized.
  useLayoutEffect(() => { measureRef.current() })
  useLayoutEffect(() => {
    const root = ref.current?.closest('[data-testid="playing-table"]')
    if (!root || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => measureRef.current())
    ro.observe(root)
    return () => ro.disconnect()
  }, [ref])
  return shift
}
/** Gap kept between the across seat and the top pot slot. */
const CLEARANCE_PX = 6

/**
 * Play phase: hand from `view.hand` (only keys in `playableKeys` are playable), 4 fixed pot
 * slots (the finished trick while the sweep is active, else `current_trick`), last trick,
 * trump indicator and score widget. An illegal click only shows the Avoid hint (D8).
 */
export function PlayingTable() {
  const view = useTableStore((s) => s.view)
  const room = useTableStore((s) => s.room)
  const sweep = useTableStore((s) => s.sweep)
  const act = useTableStore((s) => s.act)
  const sweeping = useSweepActive(sweep?.until ?? null)
  const potRef = useRef<HTMLDivElement>(null)
  const potShift = useClearOfAcrossSeat(potRef, ((view?.seat ?? 0) + 2) % 4)
  const [shake, setShake] = useState<string | null>(null)
  const [hint, setHint] = useState(false)
  useEffect(() => {
    if (!hint) return
    const t = setTimeout(() => { setHint(false); setShake(null) }, 2000)
    return () => clearTimeout(t)
  }, [hint])

  const playable = useMemo(() => (view ? playableKeys(view) : new Set<string>()), [view])
  // A new decision or trick clears the hint.
  useEffect(() => { setHint(false); setShake(null) }, [view])

  if (view === null) return null
  const mySeat = view.seat
  const names = seatNames(room)
  const mine = isMyTurn(view)
  const acting = turnSeat(view)
  const potCards: PlayedCard[] = sweeping && sweep !== null ? sweep.trick.cards : view.current_trick
  const bal = balance(view)
  const trump = view.trump ?? view.preset_trump
  // Display only: the server's legal plays decide. If they all share the led suit, I must follow it.
  const ledSuit = view.current_trick[0]?.card.suit ?? null
  const plays = view.legal_actions.filter((a) => a.type === 'Play')
  const following = ledSuit !== null && plays.length > 0 && plays.every((a) => a.type === 'Play' && a.payload.card.suit === ledSuit)

  function onCardClick(card: Card): void {
    if (view === null || !mine) return
    const legal = view.legal_actions.find((a) => a.type === 'Play' && cardKey(a.payload.card) === cardKey(card))
    if (legal) {
      act(legal)
    } else {
      setShake(cardKey(card))
      setHint(true)
    }
  }

  const extras = (
    <>
      <div data-testid="score-widget-slot" className="absolute top-2 left-2 sm:left-4 z-20 origin-top-left scale-[0.75] sm:scale-100 [@media(max-height:560px)]:!scale-[0.6] land:hidden">
        <ScoreWidget
          round={view.round}
          totalRounds={view.total_rounds}
          overUnder={view.over_under}
          rows={view.seats.map((s) => ({
            seat: s.seat,
            name: names[s.seat] || `Player ${s.seat + 1}`,
            estimate: s.estimate,
            tricks: s.tricks,
            score: s.score,
            active: acting === s.seat,
          }))}
        />
      </div>
      {trump !== null && (
        <div className="absolute top-24 sm:top-32 md:top-36 right-2 sm:right-4 land:top-11 z-20">
          <TrumpIndicator trump={trump} overUnder={bal?.over_under ?? null} n={bal?.n ?? null} />
        </div>
      )}
    </>
  )

  return (
    <TableShell testId="playing-table" playable={playable} onCardClick={onCardClick} lastTrick={view.last_trick} extras={extras} shakeCard={shake}>
      <div ref={potRef} className="absolute max-sm:flex max-sm:flex-col" style={{ left: '50%', top: '50%', transform: `translate(-50%, calc(-50% + ${potShift}px))` }}>
        <div data-testid="pot" className="grid grid-cols-3 grid-rows-3 gap-1 place-items-center w-max mx-auto [@media(max-height:560px)]:scale-[0.5]">
          {[0, 1, 2, 3].map((rel) => {
            const seat = (mySeat + rel) % 4
            const played = potCards.find((p) => p.seat === seat)
            return (
              <div key={rel} data-testid={`pot-slot-${rel}`} className={`${POT_CELL[rel]} w-14 h-20 flex items-center justify-center rounded-lg`}
                style={played ? undefined : { border: '2px dashed rgba(255,255,255,0.2)' }}>
                {played && (
                  <div key={cardKey(played.card)} className="card-land">
                    <PlayingCard card={serverCardToCardData(played.card)} small />
                  </div>
                )}
              </div>
            )
          })}
        </div>
        <div className="max-sm:order-first max-sm:mb-1">
        {mine && (
          <p data-testid="your-turn" className="text-center mt-2 text-xs whitespace-nowrap" style={{ color: '#22c55e', fontFamily: 'var(--font-display)', letterSpacing: 2 }}>
            {PLAY_TEXT.yourTurn}
            {following && ledSuit !== null
              ? <> - {PLAY_TEXT.play(SUIT_WORD[ledSuit])}<span data-testid="led-suit" style={{ color: SUIT_COLOR[ledSuit] }}> {SUIT_GLYPH[ledSuit]}</span></>
              : <> - {PLAY_TEXT.anyCard}</>}
          </p>
        )}
        {hint && following && ledSuit !== null && (
          <p data-testid="follow-hint" role="status" className="text-center mt-1 text-xs" style={{ color: '#fca5a5' }}>{PLAY_TEXT.mustFollow(SUIT_WORD[ledSuit])}</p>
        )}
        </div>
      </div>
    </TableShell>
  )
}
