import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { Settings, Info, Calendar } from 'lucide-react'
import { PlayingCard } from './game/PlayingCard'
import { PlayerAvatar } from './game/PlayerAvatar'
import { ChatPanel } from './ChatPanel'
import { PhraseBubble } from './PhraseBubble'
import { serverCardToCardData, serverHandToSorted } from '../lib/cardSort'
import { cardKey } from '../lib/legal'
import type { Card } from '../types/generated/Card'
import type { CompletedTrick } from '../types/generated/CompletedTrick'
import { playersFromView, playersFromRoom, type SeatPlayer } from '../lib/tableHelpers'
import { turnSeat } from '../lib/viewSelectors'
import { useTableStore } from '../store/tableStore'

// Absolute slot classes, indexed by position relative to the viewer
// (0 = me, then counterclockwise: right, across, left).
const SLOT_CLASS = [
  'absolute left-6 sm:left-12 md:left-20 lg:left-32 xl:left-40 bottom-[100px] sm:bottom-[120px] md:bottom-[140px] lg:bottom-[160px]',
  'absolute right-4 sm:right-8 md:right-16 lg:right-24 xl:right-32 top-[30%] sm:top-[32%] md:top-[35%]',
  'absolute top-1 sm:top-2 md:top-4 left-1/2 -translate-x-1/2',
  'absolute left-4 sm:left-8 md:left-16 lg:left-24 xl:left-32 top-[12%] sm:top-[14%] md:top-[16%]',
]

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
          <div className="flex -space-x-1 sm:-space-x-2 mt-1">
            {lastTrick
              ? lastTrick.cards.map((pc, i) => (
                  <div key={cardKey(pc.card)} data-testid="last-trick-card" style={{ zIndex: i }} className="relative">
                    <PlayingCard card={serverCardToCardData(pc.card)} small />
                  </div>
                ))
              : [0, 1, 2, 3].map((i) => (
                  <PlayingCard key={i} card={{ suit: 'spades', rank: 'A', id: `ph-${i}` }} faceDown small />
                ))}
          </div>
        </div>
      </div>

      <div className="relative z-10 flex items-center justify-center" style={{ height: 'calc(100% - 160px)' }}>
        <button className="absolute left-2 sm:left-3 md:left-4 top-1/2 -translate-y-1/2 w-8 h-8 sm:w-10 sm:h-10 md:w-12 md:h-12 rounded-full flex items-center justify-center" style={{ background: 'rgba(26,26,26,0.5)', border: '1px solid #333', color: '#666' }}>
          <Settings className="w-4 h-4 sm:w-5 sm:h-5 md:w-6 md:h-6" />
        </button>
        <button className="absolute right-2 sm:right-4 bottom-1 sm:bottom-2 w-6 h-6 sm:w-7 sm:h-7 md:w-8 md:h-8 rounded-full flex items-center justify-center" style={{ background: 'rgba(26,26,26,0.3)', border: '1px solid #333', color: '#555' }}>
          <Info className="w-3 h-3 sm:w-4 sm:h-4 md:w-5 md:h-5" />
        </button>

        {players.map((p) => {
          const rel = (p.seat - mySeat + 4) % 4
          const isActing = acting === p.seat
          return (
            <div key={p.seat} data-testid={`seat-${p.seat}`} className={SLOT_CLASS[rel]}>
              <PhraseBubble seat={p.seat} />
              <PlayerAvatar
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
        })}

        {children}
      </div>

      {showHand && view ? (
        <div className="relative z-10 flex items-end justify-center px-1 sm:px-2 md:px-4 pb-1 sm:pb-2 -mt-4 sm:-mt-6">
          <div className="flex items-end" data-testid="my-hand">
            {hand.map((card, i) => {
              const mid = (hand.length - 1) / 2
              const server = view.hand.find((c) => serverCardToCardData(c).id === card.id)
              const dim = playable !== undefined && server !== undefined && !playable.has(cardKey(server))
              return (
                <div key={card.id} data-testid={`hand-card-${card.id}`} data-playable={playable === undefined ? undefined : String(!dim)}
                  style={{ transform: `rotate(${(i - mid) * 2}deg) translateY(${Math.abs(i - mid) * 2}px)`, zIndex: i, marginLeft: i === 0 ? 0 : 'clamp(-20px, -2.5vw, -12px)', opacity: dim ? 0.45 : 1, cursor: dim ? 'not-allowed' : undefined }}
                  className="relative transition-transform duration-150">
                  <PlayingCard card={card} onClick={onCardClick && server ? () => onCardClick(server) : undefined} />
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="relative z-10 flex items-end justify-center pb-4">
          <p style={{ color: 'rgba(255,255,255,0.2)', fontSize: 12, fontFamily: "'Cinzel', serif", letterSpacing: 2 }}>
            CARDS DEALT WHEN GAME STARTS
          </p>
        </div>
      )}

      {extras}
      {overlay}
      <ChatPanel playerCount={4} viewerCount={0} elapsedTime={formatTime(gameTime)} />
    </div>
  )
}
