import type { Card as CardType, Rank as GameRank, Suit } from '../../types/game'
import { useCountdown } from '../../hooks/useCountdown'
import CountdownRing from './CountdownRing'
import { PlayerHand } from './PlayerHand'
import type { CardData } from './PlayingCard'
import { AvoidBadge } from './AvoidBadge'

// ── BidDisplay type (UI-level, richer than Rust Bid) ──────────────────────
export type BidDisplay =
  | { type: 'dash' }
  | { type: 'pass' }
  | { type: 'call'; num: number; suit: number }
  | { type: 'with'; num: number; suit: number; partnerId: string }
  | { type: 'without'; num: number; suit: number }
  | { type: 'waiting' }

// ── autoPickCard: safe card selection when play timer expires ──────────────
const TRUMP: Suit = 'Spades'

const RANK_VALUES: Record<string, number> = {
  Two: 0, Three: 1, Four: 2, Five: 3, Six: 4, Seven: 5, Eight: 6,
  Nine: 7, Ten: 8, Jack: 9, Queen: 10, King: 11, Ace: 12,
}

function rankValue(card: CardType): number {
  return RANK_VALUES[card.rank] ?? 0
}

export function autoPickCard(hand: CardType[], ledSuit: Suit | null): number {
  if (ledSuit !== null) {
    const suitCards = hand.map((c, i) => ({ c, i })).filter(({ c }) => c.suit === ledSuit)
    if (suitCards.length > 0) {
      return suitCards.reduce((a, b) => rankValue(a.c) < rankValue(b.c) ? a : b).i
    }
    const nonTrump = hand.map((c, i) => ({ c, i })).filter(({ c }) => c.suit !== TRUMP)
    if (nonTrump.length > 0) {
      return nonTrump.reduce((a, b) => rankValue(a.c) < rankValue(b.c) ? a : b).i
    }
    return hand.map((c, i) => ({ c, i })).reduce((a, b) => rankValue(a.c) < rankValue(b.c) ? a : b).i
  }
  const nonTrump = hand.map((c, i) => ({ c, i })).filter(({ c }) => c.suit !== TRUMP)
  if (nonTrump.length > 0) {
    return nonTrump.reduce((a, b) => rankValue(a.c) < rankValue(b.c) ? a : b).i
  }
  return hand.map((c, i) => ({ c, i })).reduce((a, b) => rankValue(a.c) < rankValue(b.c) ? a : b).i
}

// ── Rank name converter (game store → PlayingCard display) ────────────────
const RANK_MAP: Record<GameRank, CardData['rank']> = {
  Two: '2', Three: '3', Four: '4', Five: '5', Six: '6', Seven: '7',
  Eight: '8', Nine: '9', Ten: '10', Jack: 'J', Queen: 'Q', King: 'K', Ace: 'A',
}

// ── SUIT_SYMBOLS ──────────────────────────────────────────────────────────
const SUIT_SYMS = ['☀️', '♠', '♥', '♦', '♣']
const SUIT_LABELS = ['Open', 'Spades', 'Hearts', 'Diamonds', 'Clubs']

function bidLabel(bid: BidDisplay | null): React.ReactNode {
  if (!bid || bid.type === 'waiting') return <span style={{ color: 'rgba(255,255,255,0.25)', fontSize: 10 }}>—</span>
  if (bid.type === 'dash') return <span className="dash-tag">Dash ⚡</span>
  if (bid.type === 'pass') return <span className="pass-tag">PASS</span>
  if (bid.type === 'call') return <span className="call-tag">{bid.num} · {SUIT_SYMS[bid.suit]} {SUIT_LABELS[bid.suit]}</span>
  if (bid.type === 'with') return <span className="call-tag">With {bid.num} · {SUIT_SYMS[bid.suit]}</span>
  if (bid.type === 'without') return <span className="call-tag">Solo {bid.num} · {SUIT_SYMS[bid.suit]}</span>
  return null
}

// ── Component props ───────────────────────────────────────────────────────

interface PlayerAreaProps {
  name: string
  initial: string
  position: 'bottom' | 'top' | 'left' | 'right'
  isActive: boolean
  bidDisplay: BidDisplay | null
  cards: CardType[]
  isMyTurn: boolean
  ledSuit: Suit | null
  showAvoid: boolean
  onCardClick?: (index: number) => void
  onIllegalCardClick?: () => void
  // Countdown
  showCountdown: boolean
  countdownSeconds: number | null
  onCountdownExpire?: () => void
}

export default function PlayerArea({
  name,
  initial,
  position,
  isActive,
  bidDisplay,
  cards,
  isMyTurn,
  ledSuit: _ledSuit,
  showAvoid,
  onCardClick,
  onIllegalCardClick: _onIllegalCardClick,
  showCountdown,
  countdownSeconds,
  onCountdownExpire,
}: PlayerAreaProps) {
  const countdown = useCountdown({
    durationSeconds: showCountdown ? countdownSeconds : null,
    active: showCountdown,
    onExpire: onCountdownExpire ?? (() => {}),
  })

  const infoJustify = position === 'bottom' ? 'flex-start' : position === 'top' ? 'center' : 'flex-start'

  return (
    <div className={`player-area ${position}`}>
      {/* Player info row */}
      <div className={`pinfo ${position === 'top' ? 'c' : ''}`} style={{ justifyContent: infoJustify }}>
        <div style={{ position: 'relative', width: 40, height: 40, flexShrink: 0, display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
          <div className={`av ${isActive ? 'act' : ''}`}>{initial}</div>
          <CountdownRing
            secondsLeft={countdown.secondsLeft}
            progress={countdown.progress}
            isWarning={countdown.isWarning}
            size={40}
          />
          <AvoidBadge visible={showAvoid} position="top" />
        </div>
        <div>
          <div className="pname">{name}</div>
          <div className="psub">{bidLabel(bidDisplay)}</div>
        </div>
      </div>

      {/* Hand */}
      <PlayerHand
        cards={cards.map((c, i): CardData => ({ suit: c.suit.toLowerCase() as CardData['suit'], rank: RANK_MAP[c.rank], id: `${c.suit}-${c.rank}-${i}` }))}
        onPlayCard={(card) => { const idx = cards.findIndex((c, i) => `${c.suit.toLowerCase()}-${c.rank}-${i}` === card.id); if (idx >= 0) onCardClick?.(idx); }}
        disabled={!isMyTurn}
      />
    </div>
  )
}
