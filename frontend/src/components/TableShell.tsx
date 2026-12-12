import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react'
import { Calendar } from 'lucide-react'
import { PlayingCard } from './game/PlayingCard'
import { PlayerAvatar } from './game/PlayerAvatar'
import type { ScoreEffect } from './game/ScoreTicker'
import { ChatPanel } from './ChatPanel'
import { SeatCanvas, SeatPicture, useAvatars3d } from './Avatar3dLazy'
import { ImageWithFallback } from './game/figma/ImageWithFallback'
import { ScoreSheet } from './game/ScoreSheet'
import { LastTrickSheet } from './game/LastTrickSheet'
import { SHEET_TEXT } from '../config/sheetText'
import { EmoteBar } from './game/EmoteBar'
import { UNWIRED_UI } from '../config/features'
import { SeatConnectionBanner } from './game/SeatConnectionBanner'
import { MySeatCard } from './game/MySeatCard'
import { useLandscape } from '../hooks/useLandscape'
import { useSeatConnection } from '../hooks/useSeatConnection'
import { PhraseBubble } from './PhraseBubble'
import { serverCardToCardData, serverHandToSorted } from '../lib/cardSort'
import { cardKey } from '../lib/legal'
import { cardMetrics, type CardMetrics } from '../lib/cardMetrics'
import { useElementSize } from '../hooks/useElementSize'
import type { Card } from '../types/generated/Card'
import type { CompletedTrick } from '../types/generated/CompletedTrick'
import { playersFromView, playersFromRoom, type SeatPlayer } from '../lib/tableHelpers'
import { trickCounter, turnSeat } from '../lib/viewSelectors'
import { useTableStore } from '../store/tableStore'
import { useAuthStore } from '../store/authStore'
import { useSettingsStore } from '../store/settingsStore'
import type { RoomStateMsg } from '../types/generated/RoomStateMsg'

// Absolute slot classes of the three opponents, indexed by position relative to the viewer
// minus one (right, across, left). The viewer's own seat is not absolute: it sits in the bottom band.
const SLOT_CLASS = [
  'absolute right-4 sm:right-8 md:right-16 lg:right-24 xl:right-32 top-[30%] sm:top-[32%] md:top-[35%] land:right-3 land:top-[22%]',
  'absolute top-1 sm:top-2 md:top-4 left-1/2 -translate-x-1/2 land:top-0',
  'absolute left-4 sm:left-8 md:left-16 lg:left-24 xl:left-32 top-[30%] sm:top-[32%] md:top-[35%] land:left-[146px] land:top-[58%]',
]

/** Stacking order inside the table (literal class names so Tailwind keeps them). */
export const TABLE_LAYER = {
  felt: 'z-0',
  seats: 'z-10',
  center: 'z-20',
  overlay: 'z-30',
} as const

/** Playable cards rise by this share of the card height and wear a gold ring; the rest are darkened, never see-through (D68). */
const LIFT_SHARE = 0.14
const LIFT_RING = '0 0 0 2px #E8C96A, 0 4px 14px rgba(232,201,106,0.45)'
const DIM_FILTER = 'brightness(0.5) saturate(0.5)'

const formatTime = (s: number) =>
  `${Math.floor(s / 60).toString().padStart(2, '0')}:${(s % 60).toString().padStart(2, '0')}`

interface TableShellProps {
  testId: string
  /** Panel drawn in the middle of the table; a function receives the card metrics (so the trick can be sized to the free felt). */
  children?: ReactNode | ((m: CardMetrics) => ReactNode)
  /** Overlays that cover the top 65% of the root (the game-end sheet, in-table sheets). Phase panels use panel instead. */
  overlay?: ReactNode
  /** A phase panel (dash, auction, confirm, estimation): docks to the bottom of the felt and never covers the hand (D68). */
  panel?: ReactNode
  /** Draw the viewer's hand (needs a view). */
  showHand?: boolean
  /** Round label override (lobby shows Round 1). */
  roundLabel?: string
  /** Keys (`cardKey`) of the cards the viewer may play; when set, others are dimmed. */
  playable?: Set<string>
  /** The one-sentence instruction pill above the hand (InstructionLine); the viewer's seat strip sits beside it in landscape. */
  instruction?: ReactNode
  /** Called when a card in the hand is clicked (the caller decides what a click means). */
  onCardClick?: (card: Card) => void
  /** The most recent finished trick, drawn face up in the LAST TRICK box. */
  lastTrick?: CompletedTrick | null
  /** Extra absolutely-positioned widgets (trump indicator, score widget). */
  extras?: ReactNode
  /** Phrase button; false in the waiting room, where nobody has anything to say yet. */
  chat?: boolean
  /** On phones the centre panel is a pop-up: it sits right under the seat across the table ('low': under the side seats instead, for a short panel). */
  popup?: boolean | 'low'
  /** `cardKey` of a card that was just tapped while illegal: it shakes. */
  shakeCard?: string | null
  /** A provisional lobby snapshot, used until the server's first one arrives (own seat shown at once). */
  roomOverride?: RoomStateMsg | null
  /** The "cards dealt when the game starts" line under an empty hand. Off once the game has been played. */
  handNote?: boolean
  /** Seats that were just taken (waiting room): they pop in with a green ring. */
  arrived?: ReadonlySet<number>
  /** Round-end score effects by seat: the score chip counts in place. */
  scoreEffects?: ReadonlyMap<number, ScoreEffect>
  /** Seat whose Dash Call turn it is: shows a small "deciding" cue on it (#45). */
  decidingSeat?: number | null
}

/**
 * Common frame of the pre-play tables: felt background, round pill, four avatars
 * (rotated so the viewer is at the bottom), the viewer's hand, chat. Reads tableStore;
 * decides nothing about the game.
 */
export function TableShell({ testId, children, overlay, panel, showHand = true, roundLabel, playable, onCardClick, lastTrick, extras, chat = true, popup = false, shakeCard = null, roomOverride = null, decidingSeat = null, handNote = true, instruction, arrived, scoreEffects }: TableShellProps) {
  const view = useTableStore((s) => s.view)
  const storeRoom = useTableStore((s) => s.room)
  const room = storeRoom ?? roomOverride
  const meId = useAuthStore((s) => s.user?.id)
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
  // Before the game the viewer is wherever the snapshot seats them, not always seat 0.
  const seated = room?.seats.findIndex((o) => typeof o === 'object' && o.Human.user_id === meId) ?? -1
  const mySeat = view?.seat ?? (seated >= 0 ? seated : 0)
  const acting = view ? turnSeat(view) : null
  const hand = useMemo(() => serverHandToSorted(view?.hand ?? []), [view])
  const turnMs = (room?.turn_seconds ?? 10) * 1000
  const rootRef = useRef<HTMLDivElement | null>(null)
  // The root element is also state: the shared 3D canvas needs it as its event source once it exists.
  const [rootEl, setRootEl] = useState<HTMLDivElement | null>(null)
  const setRoot = useCallback((el: HTMLDivElement | null) => {
    rootRef.current = el
    setRootEl(el)
  }, [])
  const size = useElementSize(rootRef)
  const cardSize = useSettingsStore((s) => s.cardSize)
  const avatars3d = useAvatars3d()
  const leftHanded = useSettingsStore((s) => s.leftHanded)
  // The land: media query as state: only it decides where the viewer's 3D picture is drawn (card or strip).
  const landscape = useLandscape()
  // In-table sheets live in the overlay layer and give way as soon as it is the viewer's turn (AD64f).
  const [sheet, setSheet] = useState<'scores' | 'last' | null>(null)
  const m = cardMetrics({ widthPx: size.width, heightPx: size.height }, cardSize)

  const hasHand = showHand && view !== null
  const liftPx = Math.round(LIFT_SHARE * m.ch)
  const renderSeat = (p: SeatPlayer, className: string) => {
    const isActing = acting === p.seat
    return (
      <div key={p.seat} data-testid={`seat-${p.seat}`} className={`${className} ${TABLE_LAYER.seats}`}>
        <PhraseBubble seat={p.seat} />
        {arrived?.has(p.seat) && <span data-testid={`seat-arrived-${p.seat}`} aria-hidden className="seat-ring pointer-events-none absolute -inset-1 rounded-2xl" />}
        {decidingSeat === p.seat && (
          <div data-testid="deciding-cue" className="absolute bottom-full mb-2 left-1/2 -translate-x-1/2 z-40 px-2 py-0.5 rounded-full whitespace-nowrap text-xs" style={{ background: 'rgba(234,179,8,0.9)', color: '#000' }}>deciding…</div>
        )}
        <div className={arrived?.has(p.seat) ? 'seat-pop' : undefined}>
        <PlayerAvatar
          avatarUrl={p.avatarUrl}
          name={p.name || '---'}
          score={p.score}
          tricks={view ? p.tricks : undefined}
          isWaiting={!p.hasJoined}
          isCurrentPlayer={isActing}
          hasDash={p.hasDash}
          bidState={p.bidState}
          bidAmount={p.bid ?? undefined}
          bidSuit={p.bidSuit}
          hasAvoid={p.avoid}
          standing={p.standing}
          away={p.away}
          deadlineAt={isActing ? deadlineAt : null}
          deadlineTotalMs={turnMs}
          showSeconds={isActing && p.seat === mySeat}
          compact={p.seat === mySeat && hasHand}
          scoreEffect={scoreEffects?.get(p.seat)}
          scoreTestId={`seat-${p.seat}-score`}
          visual={avatars3d && p.avatar !== null && p.hasJoined && !(landscape && p.seat === mySeat && hasHand) ? (
            <SeatPicture seat={p.seat} choice={p.avatar} tricks={view ? p.tricks : undefined} made={scoreEffects?.get(p.seat)?.made} fallback={<ImageWithFallback src={p.avatarUrl} alt={p.name} className="w-full h-full object-cover" />} />
          ) : undefined}
        />
        </div>
      </div>
    )
  }
  const me = players.find((p) => p.seat === mySeat)
  // The viewer's big seat card (land: only, D80): 3D when on, drawn only while it is visible so the shared canvas holds one View for the viewer.
  const myLive = me !== undefined && avatars3d && me.avatar !== null && me.hasJoined
    ? (landscape ? <SeatPicture seat={me.seat} choice={me.avatar} wide tricks={view ? me.tricks : undefined} made={scoreEffects?.get(me.seat)?.made} fallback={<ImageWithFallback src={me.avatarUrl} alt={me.name} className="w-full h-full object-cover" />} /> : <span />)
    : null
  const myTurn = view !== null && acting === mySeat
  useEffect(() => { if (myTurn) setSheet(null) }, [myTurn, view])
  const counter = view ? trickCounter(view) : null
  const names = players.map((p) => p.name)
  const connection = useSeatConnection(
    players.map((p) => ({ seat: p.seat, name: p.name, away: p.away, isPerson: room !== null && typeof room.seats[p.seat] === 'object' })),
    mySeat,
  )

  return (
    <div ref={setRoot} data-testid={testId} data-table-root className="w-full h-full relative overflow-hidden select-none flex flex-col" style={{ background: 'radial-gradient(ellipse at center, #2d5a27 0%, #1a3a15 50%, #0f1f0d 100%)' }}>
      <div className="absolute inset-0 opacity-15" style={{ backgroundImage: 'repeating-conic-gradient(#1a3a15 0% 25%, transparent 0% 50%)', backgroundSize: '4px 4px' }} />
      {/* Canvas mounts after the felt pattern and above seats (z-15 inside SeatStage) so View busts are visible. */}
      {avatars3d && players.some((p) => p.avatar !== null && p.hasJoined) && <SeatCanvas eventSource={rootEl} />}

      {/* Top bar: a row above the felt; in landscape it floats over the felt (D68). */}
      <div data-testid="table-topbar" className={`relative z-10 shrink-0 flex items-center justify-center gap-4 pt-2 md:pt-3 land:absolute land:inset-x-0 land:top-0 land:flex-col land:items-start land:gap-1 land:pl-[142px] land:pt-1.5 land:pointer-events-none`}>
        <div className="flex flex-col items-center gap-0.5 land:items-start land:gap-1">
        <div data-testid="round-pill" className="px-3 py-1 md:px-4 md:py-1.5 rounded-lg flex items-center gap-2" style={{ background: 'rgba(26,26,26,0.7)', border: '1px solid #333' }}>
          <Calendar className="w-4 h-4 md:w-5 md:h-5" style={{ color: '#22c55e' }} />
          <span data-testid="round-label" className="text-xs sm:text-sm md:text-base font-display" style={{ color: '#e4e4e7' }}>
            {roundLabel ?? `Round ${view?.round ?? 1}`}
          </span>
        </div>
        {counter !== null && <span data-testid="trick-counter" className="text-xs text-sage land:rounded-lg land:bg-black/50 land:px-2 land:py-1">{SHEET_TEXT.trick(counter.n, counter.total)}</span>}
        </div>
        {view !== null && (
          <div className="hidden land:flex land:absolute land:right-3 land:top-1.5 items-center gap-2 pointer-events-auto">
            <button type="button" data-testid="open-scores" onClick={() => setSheet(sheet === 'scores' ? null : 'scores')} className="min-h-11 rounded-lg bg-black/50 px-3 text-xs text-chalk" style={{ border: '1px solid #333' }}>{SHEET_TEXT.scores}</button>
            {lastTrick && <button type="button" data-testid="open-last-trick" onClick={() => setSheet(sheet === 'last' ? null : 'last')} className="min-h-11 rounded-lg bg-black/50 px-3 text-xs text-chalk" style={{ border: '1px solid #333' }}>{SHEET_TEXT.lastTrick}</button>}
          </div>
        )}
      </div>

      {lastTrick && (
      <div data-testid="last-trick-box" className="absolute top-2 right-2 sm:right-4 z-10 origin-top-right scale-50 sm:scale-100 land:hidden">
        <div className="rounded-lg md:rounded-xl p-1.5 sm:p-2 md:p-3" style={{ background: 'rgba(26,26,26,0.8)', border: '1px solid #333' }}>
          <p className="text-xs md:text-sm font-display" style={{ color: '#22c55e', textAlign: 'center', letterSpacing: 2 }}>LAST TRICK</p>
          {(
            <div className="flex -space-x-1 sm:-space-x-2 mt-1">
              {lastTrick.cards.map((pc, i) => (
                <div key={cardKey(pc.card)} data-testid="last-trick-card" style={{ zIndex: i }} className="relative">
                  <PlayingCard card={serverCardToCardData(pc.card)} small />
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
      )}

      <div data-testid="table-middle" className="relative z-10 flex flex-1 min-h-0 items-center justify-center">

        {players.filter((p) => p.seat !== mySeat).map((p) => renderSeat(p, SLOT_CLASS[((p.seat - mySeat + 4) % 4) - 1]))}

        <div data-testid="table-center" className={`absolute inset-0 ${TABLE_LAYER.center} flex items-center justify-center ${popup === 'low' ? 'max-sm:items-start max-sm:pt-[calc((var(--app-h)-160px)*0.45)] sm:pt-14' : popup ? 'max-sm:items-start max-sm:pt-[92px] sm:pt-14' : ''} pointer-events-none [&>*]:pointer-events-auto`}>
          {typeof children === 'function' ? children(m) : children}
        </div>

        {UNWIRED_UI && view !== null && (
          <div data-testid="emote-slot" className="absolute bottom-1 right-2 ">
            <EmoteBar />
          </div>
        )}

        {hasHand && me !== undefined && (
          <MySeatCard player={me} turn={myTurn} deadlineAt={myTurn ? deadlineAt : null} scoreEffect={scoreEffects?.get(me.seat)} live={myLive} />
        )}

        {panel !== undefined && panel !== null && panel !== false && (
          <div data-testid="table-panel" className={`absolute inset-x-0 bottom-0 ${TABLE_LAYER.center} flex justify-center px-2 pb-1 pointer-events-none [&>*]:pointer-events-auto`} style={{ maxHeight: 'calc(100% - 8px)' }}>
            <div className="w-full max-w-[440px] max-h-full overflow-y-auto rounded-2xl">{panel}</div>
          </div>
        )}
      </div>

      {/* Band: one instruction line and the viewer's seat strip (side by side in landscape), then the hand. */}
      <div data-testid="table-band" className={`relative z-10 shrink-0 flex items-center ${hasHand ? 'flex-col gap-1.5 pb-3 sm:pb-4 land:pb-3' : 'flex-col-reverse gap-3 pb-2 sm:pb-3'}`}>
        {hasHand ? (
          <div data-testid="table-strip" className={`flex w-full flex-col items-center gap-1.5 ${leftHanded ? "land:flex-row" : "land:flex-row-reverse"} land:absolute land:inset-x-0 land:bottom-full land:mb-1 land:items-center land:gap-3 land:px-3`}>
            <div className="min-w-0 land:flex-1" data-testid="instruction-slot">{instruction}</div>
            {me && renderSeat(me, 'shrink-0 flex items-center rounded-full bg-black/30 px-3 py-1 land:hidden')}
          </div>
        ) : (
          me && renderSeat(me, 'shrink-0')
        )}
        {hasHand && view ? (
          <div className="flex items-end justify-center px-2" data-testid="my-hand" style={{ paddingTop: Math.round(m.ch * 0.14) }}>
            {hand.map((card, i) => {
              const mid = (hand.length - 1) / 2
              const server = view.hand.find((c) => serverCardToCardData(c).id === card.id)
              const dim = playable !== undefined && server !== undefined && !playable.has(cardKey(server))
              const lift = playable !== undefined && !dim
              return (
                <button key={card.id} type="button" data-testid={`hand-card-${card.id}`} data-playable={playable === undefined ? undefined : String(!dim)}
                  onClick={onCardClick && server ? () => onCardClick(server) : undefined}
                  aria-label={`${card.rank} of ${card.suit}${playable === undefined ? '' : dim ? ', not playable now' : ', playable'}`}
                  style={{ transform: `rotate(${(i - mid) * 1.6}deg) translateY(${Math.abs(i - mid) * 1.5 - (lift ? liftPx : 0)}px)`, transformOrigin: 'bottom center', zIndex: i, marginLeft: i === 0 ? 0 : -(m.cw - m.step), filter: dim ? DIM_FILTER : undefined, boxShadow: lift ? LIFT_RING : undefined, cursor: dim ? 'not-allowed' : undefined, padding: 0, border: 0, background: 'none' }}
                  className={`relative block rounded-[11px] transition-transform duration-150 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#E8C96A]${server !== undefined && shakeCard === cardKey(server) ? ' card-shake' : ''}`}>
                  <PlayingCard card={card} widthPx={m.cw} />
                </button>
              )
            })}
          </div>
        ) : (
          handNote ? (
          <p data-testid="cards-placeholder" className="text-center font-display" style={{ color: 'rgba(255,255,255,0.2)', fontSize: 12, letterSpacing: 2 }}>
            CARDS DEALT WHEN GAME STARTS
          </p>
          ) : null
        )}
      </div>
      {extras}
      <SeatConnectionBanner change={connection} />
      <div data-testid="table-overlay" className={`absolute inset-0 ${TABLE_LAYER.overlay} pointer-events-none [&>*]:pointer-events-auto`}>
        {overlay}
        {view !== null && sheet === 'scores' && <ScoreSheet view={view} names={names} onClose={() => setSheet(null)} />}
        {view !== null && sheet === 'last' && lastTrick && <LastTrickSheet trick={lastTrick} names={names} mySeat={mySeat} onClose={() => setSheet(null)} />}
      </div>
      {chat && <ChatPanel playerCount={4} viewerCount={0} elapsedTime={formatTime(gameTime)} />}
    </div>
  )
}
