import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Calendar } from 'lucide-react'
import { PlayingCard } from './game/PlayingCard'
import { PlayerAvatar } from './game/PlayerAvatar'
import { ChatPanel } from './ChatPanel'
import { PhraseBubble } from './PhraseBubble'
import { LastTrickEmpty } from './LastTrickEmpty'
import { serverCardToCardData, serverHandToSorted } from '../lib/cardSort'
import { cardKey } from '../lib/legal'
import { HAND_CARD_PX, handAvailablePx, handStepPx } from '../lib/handLayout'
import { useElementWidth } from '../hooks/useElementWidth'
import { DEFAULT_AVATAR_URL } from '../lib/avatars'
import type { Card } from '../types/generated/Card'
import type { CompletedTrick } from '../types/generated/CompletedTrick'
import { playersFromView, playersFromRoom, type SeatPlayer } from '../lib/tableHelpers'
import { turnSeat } from '../lib/viewSelectors'
import { useTableStore } from '../store/tableStore'

// Absolute slot classes of the three opponents, indexed by position relative to the viewer
// minus one (right, across, left). The viewer's own seat is not absolute: it sits in the bottom band.
const SLOT_CLASS = [
  'absolute right-4 sm:right-8 md:right-16 lg:right-24 xl:right-32 top-[30%] sm:top-[32%] md:top-[35%]',
  'absolute top-1 sm:top-2 md:top-4 left-1/2 -translate-x-1/2',
  'absolute left-4 sm:left-8 md:left-16 lg:left-24 xl:left-32 top-[12%] sm:top-[14%] md:top-[16%]',
]

/** Stacking order inside the table (literal class names so Tailwind keeps them). */
export const TABLE_LAYER = {
  felt: 'z-0',
  seats: 'z-10',
  center: 'z-20',
  overlay: 'z-30',
} as const

const formatTime = (s: number) =>
  `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`

interface TableShellProps {
  testId: string
  /** Panel drawn in the middle of the table. */
  children?: ReactNode
  /** Overlays that cover the top 65% of the root (modals). */
  overlay?: ReactNode
  /** Draw the viewer's hand (needs a view). */
  showHand?: boolean
  /** Round label override (lobby shows Round 1). */
  roundLabel?: string
  /** Keys (`cardKey`) of the cards the viewer may play; when set, others are dimmed. */
  playable?: Set<string>
  /** Called when a card in the hand is clicked (the caller decides what a click means). */
  onCardClick?: (card: Card) => void
  /** The most recent finished trick, drawn face up in the LAST TRICK box. */
  lastTrick?: CompletedTrick | null
  /** Local, display-only Avoid hint on the viewer's own seat. */
  localAvoid?: boolean
  /** Extra absolutely-positioned widgets (trump indicator, score widget). */
  extras?: ReactNode
}

/**
 * Common frame of the pre-play tables: felt background, round pill, four avatars
 * (rotated so the viewer is at the bottom), the viewer's hand, chat. Reads tableStore;
 * decides nothing about the game.
 */
export function TableShell({ testId, children, overlay, showHand = true, roundLabel, playable, onCardClick, lastTrick, localAvoid, extras }: TableShellProps) {
  const view = useTableStore((s) => s.view)
  const room = useTableStore((s) => s.room)
  const deadlineAt = useTableStore((s) => s.deadlineAt)
  const [gameTime, setGameTime] = useState(0)

  useEffect(() => {
    const t = setInterval(() => setGameTime((p) => p + 1), 1000)
    return () => clearInterval(t)
  }, [])

  const players: SeatPlayer[] = useMemo(
    () => (view ? playersFromView(view, room) : playersFromRoom(room)),
    [view, room],
  )
  const mySeat = view?.seat ?? 0
  const acting = view ? turnSeat(view) : null
  const hand = useMemo(() => serverHandToSorted(view?.hand ?? []), [view])
  const turnMs = (room?.turn_seconds ?? 10) * 1000
  const bandRef = useRef<HTMLDivElement>(null)
  const bandWidth = useElementWidth(bandRef)
  const step = handStepPx(hand.length, handAvailablePx(bandWidth))

  const renderSeat = (p: SeatPlayer, className: string) => {
    const isActing = acting === p.seat
    return (
      <div key={p.seat} data-testid={`seat-${p.seat}`} className={`${className} ${TABLE_LAYER.seats}`}>
        <PhraseBubble seat={p.seat} />
        <PlayerAvatar
          avatarUrl={DEFAULT_AVATAR_URL}
          name={p.name || '---'}
          score={p.score}
          tricks={view ? p.tricks : undefined}
          isWaiting={!p.hasJoined}
          isCurrentPlayer={isActing}
          hasDash={p.hasDash}
          bidState={p.bidState}
          bidAmount={p.bid ?? undefined}
          bidSuit={p.bidSuit}
          hasAvoid={p.avoid || (localAvoid === true && p.seat === mySeat)}
          away={p.away}
          deadlineAt={isActing ? deadlineAt : null}
          deadlineTotalMs={turnMs}
          showSeconds={isActing && p.seat === mySeat}
        />
      </div>
    )
  }
  const me = players.find((p) => p.seat === mySeat)

  return (
    <div data-testid={testId} className="w-full h-full relative overflow-hidden select-none" style={{ background: 'radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)' }}>
      <div className="absolute inset-0 opacity-15" style={{ backgroundImage: 'repeating-conic-gradient(#1a3a15 0% 25%, transparent 0% 50%)', backgroundSize: '4px 4px' }} />

      <div className="relative z-10 flex items-center justify-center gap-4 pt-2 md:pt-3">
        <div className="px-3 py-1 md:px-4 md:py-1.5 rounded-lg flex items-center gap-2" style={{ background: 'rgba(26,26,26,0.7)', border: '1px solid #333' }}>
          <Calendar className="w-4 h-4 md:w-5 md:h-5" style={{ color: '#22c55e' }} />
          <span data-testid="round-label" className="text-xs sm:text-sm md:text-base" style={{ color: '#e4e4e7', fontFamily: "'Cinzel', serif" }}>
            {roundLabel ?? `Round ${view?.round ?? 1}`}
          </span>
        </div>
      </div>

      <div className="absolute top-2 right-2 sm:right-4 z-10">
        <div className="rounded-lg md:rounded-xl p-1.5 sm:p-2 md:p-3" style={{ background: 'rgba(26,26,26,0.8)', border: '1px solid #333' }}>
          <p className="text-[8px] sm:text-[10px] md:text-xs" style={{ color: '#22c55e', textAlign: 'center', letterSpacing: 2, fontFamily: "'Cinzel', serif" }}>LAST TRICK</p>
          {lastTrick ? (
            <div className="flex -space-x-1 sm:-space-x-2 mt-1">
              {lastTrick.cards.map((pc, i) => (
                <div key={cardKey(pc.card)} data-testid="last-trick-card" style={{ zIndex: i }} className="relative">
                  <PlayingCard card={serverCardToCardData(pc.card)} small />
                </div>
              ))}
            </div>
          ) : (
            <LastTrickEmpty />
          )}
        </div>
      </div>

      <div className="relative z-10 flex items-center justify-center" style={{ height: 'calc(100% - 160px)' }}>

        {players.filter((p) => p.seat !== mySeat).map((p) => renderSeat(p, SLOT_CLASS[((p.seat - mySeat + 4) % 4) - 1]))}

        <div data-testid="table-center" className={`absolute inset-0 ${TABLE_LAYER.center} flex items-center justify-center pointer-events-none [&>*]:pointer-events-auto`}>
          {children}
        </div>
      </div>

      <div ref={bandRef} className="relative z-10 flex items-end justify-center gap-2 px-1 sm:px-2 md:px-4 pb-1 sm:pb-2 -mt-4 sm:-mt-6">
        {me && renderSeat(me, 'absolute left-1/2 -translate-x-1/2 bottom-[calc(100%+4px)] sm:static sm:translate-x-0 shrink-0')}
        {showHand && view ? (
          <div className="flex items-end" data-testid="my-hand">
            {hand.map((card, i) => {
              const mid = (hand.length - 1) / 2
              const server = view.hand.find((c) => serverCardToCardData(c).id === card.id)
              const dim = playable !== undefined && server !== undefined && !playable.has(cardKey(server))
              return (
                <div key={card.id} data-testid={`hand-card-${card.id}`} data-playable={playable === undefined ? undefined : String(!dim)}
                  style={{ transform: `rotate(${(i - mid) * 2}deg) translateY(${Math.abs(i - mid) * 2}px)`, zIndex: i, marginLeft: i === 0 ? 0 : -(HAND_CARD_PX - step), opacity: dim ? 0.45 : 1, cursor: dim ? 'not-allowed' : undefined }}
                  className="relative transition-transform duration-150">
                  <PlayingCard card={card} onClick={onCardClick && server ? () => onCardClick(server) : undefined} />
                </div>
              )
            })}
          </div>
        ) : (
          <p className="pb-3" style={{ color: 'rgba(255,255,255,0.2)', fontSize: 12, fontFamily: "'Cinzel', serif", letterSpacing: 2 }}>
            CARDS DEALT WHEN GAME STARTS
          </p>
        )}
      </div>

      {extras}
      <div data-testid="table-overlay" className={`absolute inset-0 ${TABLE_LAYER.overlay} pointer-events-none [&>*]:pointer-events-auto`}>
        {overlay}
      </div>
      <ChatPanel playerCount={4} viewerCount={0} elapsedTime={formatTime(gameTime)} />
    </div>
  )
}
