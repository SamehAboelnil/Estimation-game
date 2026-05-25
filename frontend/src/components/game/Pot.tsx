import type { Card as CardType } from '../../types/game'
import { RANK_DISPLAY, SUIT_SYMBOL, isRedSuit } from '../../types/game'

interface PotProps {
  /**
   * Cards currently in the pot, together with the player index who played them.
   * Use `current_trick.cards_played` directly.
   */
  played: [number, CardType][]
  /**
   * Index of the local player so we can map player positions to compass slots:
   *   offset 0 → bottom (local), offset 1 → right, offset 2 → top, offset 3 → left
   */
  myPosition: number
  label?: string
}

// Absolute positions for each compass slot within the .pot container (190×130px)
const SLOT_STYLE: Record<'bottom' | 'right' | 'top' | 'left', React.CSSProperties> = {
  bottom: { bottom: 4,  left: '50%', transform: 'translateX(-50%)' },
  right:  { top:  '50%', right: 4,   transform: 'translateY(-50%)' },
  top:    { top:  4,    left: '50%', transform: 'translateX(-50%)' },
  left:   { top:  '50%', left: 4,   transform: 'translateY(-50%)' },
}

const COMPASS = ['bottom', 'right', 'top', 'left'] as const

/** Empty slot placeholder */
function EmptySlot({ style }: { style: React.CSSProperties }) {
  return (
    <div style={{
      position: 'absolute',
      width: 52, height: 74, borderRadius: 7,
      border: '1.5px dashed rgba(255,255,255,0.12)',
      background: 'rgba(255,255,255,0.02)',
      ...style,
    }} />
  )
}

/** A single played card in the pot */
function PotCard({ card, style }: { card: CardType; style: React.CSSProperties }) {
  const red    = isRedSuit(card.suit)
  const colour = red ? '#c0392b' : '#1a1a2e'
  return (
    <div style={{
      position: 'absolute',
      width: 52, height: 74, borderRadius: 7,
      background: '#faf8f4',
      border: '1px solid rgba(0,0,0,0.12)',
      boxShadow: '0 3px 12px rgba(0,0,0,0.5)',
      padding: 4,
      ...style,
    }}>
      <div style={{ fontSize: 13, fontWeight: 700, color: colour, lineHeight: 1 }}>
        {RANK_DISPLAY[card.rank]}
      </div>
      <div style={{ fontSize: 9, color: colour }}>
        {SUIT_SYMBOL[card.suit]}
      </div>
    </div>
  )
}

/**
 * Pot: 4 fixed directional slots (top / right / bottom / left).
 * Each slot shows the card played by the player in that compass position,
 * or an empty dashed placeholder if the player hasn't played yet.
 */
export default function Pot({ played, myPosition, label }: PotProps) {
  // Build a map: playerIdx → Card
  const byPlayer = new Map<number, CardType>(played)

  return (
    <div className="pot">
      {COMPASS.map((dir, offset) => {
        const playerIdx = (myPosition + offset) % 4
        const card = byPlayer.get(playerIdx)
        const slotStyle = SLOT_STYLE[dir]

        return card
          ? <PotCard key={dir} card={card} style={{ ...slotStyle, zIndex: 10 + offset }} />
          : <EmptySlot key={dir} style={slotStyle} />
      })}
      {label && <div className="pot-lbl">{label}</div>}
    </div>
  )
}
