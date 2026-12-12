import { useEffect, useLayoutEffect, useMemo, useRef, useState, type RefObject } from 'react'
import { PlayingCard } from './game/PlayingCard'
import { TrumpIndicator } from './game/TrumpIndicator'
import { ScoreWidget } from './game/ScoreWidget'
import { TableShell } from './TableShell'
import { CoachTips } from './game/CoachTips'
import { buzz } from '../lib/haptics'
import { useSettingsStore } from '../store/settingsStore'
import { InstructionLine } from './game/InstructionLine'
import { tickDelay, type ScoreEffect } from './game/ScoreTicker'
import { RoundEndScoreboard } from './game/RoundEndScoreboard'
import { ROUND_TEXT } from '../config/roundText'
import type { CardMetrics } from '../lib/cardMetrics'
import { useTableStore } from '../store/tableStore'
import { cardKey, playableKeys } from '../lib/legal'
import { serverCardToCardData } from '../lib/cardSort'
import { balance, isMyTurn, seatNames, turnSeat } from '../lib/viewSelectors'
import type { Card } from '../types/generated/Card'
import { PLAY_TEXT, SUIT_COLOR, SUIT_GLYPH, SUIT_WORD } from '../config/playText'
import type { PlayedCard } from '../types/generated/PlayedCard'

// Slot offset from the pot centre per position relative to the viewer: 0 bottom (me), 1 right, 2 top, 3 left.
const POT_OFFSET: ReadonlyArray<(m: CardMetrics) => { x: number; y: number }> = [
  (m) => ({ x: 0, y: m.tv }), (m) => ({ x: m.tx, y: 0 }), (m) => ({ x: 0, y: -m.tv }), (m) => ({ x: -m.tx, y: 0 }),
]
/** Where a played card slides in from, per position: the side of its seat. */
const POT_FROM: ReadonlyArray<{ x: number; y: number }> = [{ x: 0, y: 240 }, { x: 200, y: -20 }, { x: 0, y: -200 }, { x: -200, y: -20 }]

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
    const root = el?.closest('[data-table-root]')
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
    const root = ref.current?.closest('[data-table-root]')
    if (!root || typeof ResizeObserver === 'undefined') return
    const ro = new ResizeObserver(() => measureRef.current())
    ro.observe(root)
    return () => ro.disconnect()
  }, [ref])
  return shift
}
/** How long the must-follow warning stays up. */
const HINT_MS = 2400
/** Gap kept between the across seat and the top pot slot. */
const CLEARANCE_PX = 6

interface PlayingTableProps {
  /** Test id of the table root ('round-end-table' while the round is shown scored). */
  testId?: string
  /** Set while the round just ended: the same table with score tickers, a result line and a Details sheet (D69). */
  roundEnd?: { onVerify?: () => void }
}

/**
 * Play phase: hand from `view.hand` (only keys in `playableKeys` are playable), 4 fixed pot
 * slots (the finished trick while the sweep is active, else `current_trick`), last trick,
 * trump indicator and score widget. An illegal click only shows the Avoid hint (D8).
 */
export function PlayingTable({ testId = 'playing-table', roundEnd }: PlayingTableProps = {}) {
  const view = useTableStore((s) => s.view)
  const room = useTableStore((s) => s.room)
  const sweep = useTableStore((s) => s.sweep)
  const act = useTableStore((s) => s.act)
  const sweeping = useSweepActive(sweep?.until ?? null)
  const potRef = useRef<HTMLDivElement>(null)
  const potShift = useClearOfAcrossSeat(potRef, ((view?.seat ?? 0) + 2) % 4)
  const [shake, setShake] = useState<string | null>(null)
  const [hint, setHint] = useState(false)
  const [details, setDetails] = useState(false)
  const voided = useTableStore((s) => s.voided)
  const coachSeen = useSettingsStore((s) => s.coachSeen)
  useEffect(() => {
    if (!hint) return
    const t = setTimeout(() => { setHint(false); setShake(null) }, HINT_MS)
    return () => clearTimeout(t)
  }, [hint])

  const playable = useMemo(() => (view ? playableKeys(view) : new Set<string>()), [view])
  // Round end: each seat's score counts in place (to and delta are the server's numbers; from = to - delta).
  const result = view !== null && roundEnd !== undefined && view.last_result !== null && view.last_result.round === view.round ? view.last_result : null
  const scoreEffects = useMemo(() => {
    const out = new Map<number, ScoreEffect>()
    if (result === null) return out
    // The viewer counts first, then the others clockwise (D78); to and delta are the server's numbers.
    const me = view?.seat ?? 0
    result.players.forEach((p) => {
      if (p.total === 0) return
      out.set(p.seat, { to: result.scores_after[p.seat] ?? 0, delta: p.total, made: p.made, delay: tickDelay(p.seat, me) })
    })
    return out
  }, [result, view?.seat])
  // A short buzz when it becomes the viewer's turn to play (settings: vibration).
  const myPlayTurn = view !== null && roundEnd === undefined && isMyTurn(view) && view.phase.type === 'Playing'
  useEffect(() => { if (myPlayTurn) buzz(30) }, [myPlayTurn])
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
      buzz([20, 40, 20])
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
        <div className="absolute top-24 sm:top-32 md:top-36 right-2 sm:right-4 land:left-[142px] land:right-auto land:top-[68px] z-20">
          <TrumpIndicator trump={trump} overUnder={bal?.over_under ?? null} n={bal?.n ?? null} />
        </div>
      )}
    </>
  )

  const winnerSeat = sweeping && sweep !== null ? sweep.trick.winner : null

  const mineScore = result?.players.find((p) => p.seat === mySeat)
  const detailsButton = (
    <span data-testid="round-details" className="inline-flex shrink-0">
      <button type="button" data-testid="round-scores-button" onClick={() => setDetails(true)} className="min-h-11 shrink-0 rounded-full border border-white/20 px-3 text-sm font-semibold text-chalk">
        {ROUND_TEXT.details}
      </button>
    </span>
  )
  const roundLine = roundEnd === undefined ? null : result === null ? (
    <InstructionLine tone="info" text={ROUND_TEXT.void(view.round)} action={detailsButton} />
  ) : (
    <InstructionLine
      tone={mineScore?.made === true ? 'win' : 'info'}
      text={
        <span data-testid="round-end-line">
          {ROUND_TEXT.scored(view.round)}{' '}
          {result.saaydeh || mineScore === undefined
            ? ROUND_TEXT.saaydeh
            : mineScore.role === 'Dash'
            ? (mineScore.made ? ROUND_TEXT.dashMade(mineScore.total) : ROUND_TEXT.dashMissed(mineScore.total))
            : (mineScore.made ? ROUND_TEXT.made(mineScore.total) : ROUND_TEXT.missed(mineScore.total))}
        </span>
      }
      action={detailsButton}
    />
  )
  const instruction = roundEnd !== undefined ? roundLine : !mine ? undefined : hint && following && ledSuit !== null ? (
    <InstructionLine tone="warn" text={<span data-testid="follow-hint">{PLAY_TEXT.mustFollow(SUIT_WORD[ledSuit])}</span>} />
  ) : (
    <InstructionLine
      tone="turn"
      text={
        <span data-testid="your-turn">
          {PLAY_TEXT.yourTurn}
          {following && ledSuit !== null
            ? <> - {PLAY_TEXT.play(SUIT_WORD[ledSuit])}<span data-testid="led-suit" style={{ color: SUIT_COLOR[ledSuit] }}> {SUIT_GLYPH[ledSuit]}</span></>
            : <> - {PLAY_TEXT.anyCard}</>}
        </span>
      }
    />
  )

  const sheet = roundEnd === undefined ? null : (
    <div data-testid="round-details-sheet" className="absolute inset-x-0 top-0 h-[65%] z-40">
      <RoundEndScoreboard
        round={view.round}
        totalRounds={view.total_rounds}
        result={result}
        voided={voided !== null && voided.round === view.round ? voided : null}
        names={names}
        mySeat={mySeat}
        onVerify={roundEnd.onVerify}
      />
      <button type="button" data-testid="round-details-close" onClick={() => setDetails(false)} aria-label={ROUND_TEXT.closeDetails}
        className="absolute right-3 top-3 grid h-11 w-11 place-items-center rounded-full border border-white/20 bg-black/60 text-lg text-chalk">✕</button>
    </div>
  )

  return (
    <TableShell testId={testId} panel={roundEnd === undefined && !coachSeen ? <CoachTips /> : undefined} scoreEffects={scoreEffects} overlay={details ? sheet : undefined} playable={playable} onCardClick={onCardClick} lastTrick={view.last_trick} extras={extras} shakeCard={shake} instruction={instruction}>
      {(m) => (
      <div ref={potRef} className="absolute max-sm:flex max-sm:flex-col" style={{ left: '50%', top: m.tTop ?? '50%', transform: `translate(-50%, calc(-50% + ${potShift}px))` }}>
        <div data-testid="pot" className="relative mx-auto" style={{ width: m.tw + 2 * m.tx, height: m.th + 2 * m.tv }}>
          {[0, 1, 2, 3].map((rel) => {
            const seat = (mySeat + rel) % 4
            const played = potCards.find((p) => p.seat === seat)
            const off = POT_OFFSET[rel](m)
            const won = played !== undefined && winnerSeat === seat
            return (
              <div key={rel} data-testid={`pot-slot-${rel}`} className="absolute flex items-center justify-center rounded-[9px]"
                style={{
                  width: m.tw, height: m.th, left: (m.tw + 2 * m.tx - m.tw) / 2 + off.x, top: (m.th + 2 * m.tv - m.th) / 2 + off.y,
                  ...(played ? {} : { border: '1px dashed rgba(255,255,255,0.18)' }),
                  ...(won ? { transform: 'scale(1.08)', zIndex: 2, boxShadow: '0 0 0 2px #E8C96A, 0 0 26px rgba(232,201,106,0.6)' } : {}),
                }}>
                {played && (
                  <div key={cardKey(played.card)} className="card-land rounded-[9px]"
                    style={{
                      ['--from-x' as string]: `${POT_FROM[rel].x}px`, ['--from-y' as string]: `${POT_FROM[rel].y}px`,
                    }}>
                    <PlayingCard card={serverCardToCardData(played.card)} widthPx={m.tw} />
                  </div>
                )}
              </div>
            )
          })}
        </div>
      </div>
      )}
    </TableShell>
  )
}
