import type { Card as CardType } from '../../types/game'
import { RANK_DISPLAY, SUIT_SYMBOL, isRedSuit } from '../../types/game'

interface LastPlayedProps {
  cards: CardType[]  // shows last 4, pads with empty slots
}

export default function LastPlayed({ cards }: LastPlayedProps) {
  // Always show 4 slots; left-pad with nulls if fewer than 4
  const slots: (CardType | null)[] = [...cards.slice(-4)]
  while (slots.length < 4) slots.unshift(null)

  return (
    <div className="last4-box">
      <div className="last4-title">LAST PLAYED</div>
      <div className="last4-cards">
        {slots.map((card, i) => {
          if (!card) {
            return (
              <div
                key={i}
                style={{
                  width: 28,
                  height: 40,
                  borderRadius: 4,
                  background: 'rgba(255,255,255,0.06)',
                  border: '1px dashed rgba(255,255,255,0.12)',
                }}
              />
            )
          }
          const red = isRedSuit(card.suit)
          const colour = red ? '#c0392b' : '#1a1a2e'
          return (
            <div
              key={i}
              style={{
                width: 28,
                height: 40,
                borderRadius: 4,
                background: '#faf8f4',
                border: '1px solid rgba(0,0,0,0.18)',
                display: 'flex',
                flexDirection: 'column',
                alignItems: 'center',
                justifyContent: 'center',
                color: colour,
              }}
            >
              <div style={{ fontSize: 11, fontWeight: 700, lineHeight: 1 }}>{RANK_DISPLAY[card.rank]}</div>
              <div style={{ fontSize: 9 }}>{SUIT_SYMBOL[card.suit]}</div>
            </div>
          )
        })}
      </div>
    </div>
  )
}
