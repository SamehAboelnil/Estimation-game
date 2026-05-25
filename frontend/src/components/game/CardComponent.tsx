import type { Card } from '../../types/game'
import { RANK_DISPLAY, SUIT_SYMBOL, isRedSuit } from '../../types/game'

interface Props {
  card?: Card
  faceDown?: boolean
  selected?: boolean
  legal?: boolean
  onClick?: () => void
  small?: boolean
}

export default function CardComponent({ card, faceDown = false, selected = false, legal = true, onClick, small = false }: Props) {
  const size = small ? 'w-10 h-14 text-xs' : 'w-14 h-20 text-sm'

  if (faceDown || !card) {
    return (
      <div
        className={`${size} rounded-lg border-2 border-gray-400 bg-blue-800 flex items-center justify-center cursor-default select-none`}
      >
        <span className="text-blue-400 text-lg">🂠</span>
      </div>
    )
  }

  const red = isRedSuit(card.suit)
  const textColor = red ? 'text-red-600' : 'text-gray-900'
  const borderColor = selected
    ? 'border-yellow-400 ring-2 ring-yellow-300'
    : legal
    ? 'border-gray-300 hover:border-blue-400'
    : 'border-gray-200 opacity-40'
  const cursor = onClick && legal ? 'cursor-pointer' : 'cursor-default'

  return (
    <div
      className={`${size} rounded-lg border-2 bg-white flex flex-col justify-between p-1 select-none transition-transform ${borderColor} ${cursor} ${selected ? '-translate-y-2' : legal && onClick ? 'hover:-translate-y-1' : ''}`}
      onClick={legal ? onClick : undefined}
      role={onClick && legal ? 'button' : undefined}
    >
      <div className={`font-bold leading-none ${textColor}`}>
        <div>{RANK_DISPLAY[card.rank]}</div>
        <div>{SUIT_SYMBOL[card.suit]}</div>
      </div>
      <div className={`font-bold leading-none self-end rotate-180 ${textColor}`}>
        <div>{RANK_DISPLAY[card.rank]}</div>
        <div>{SUIT_SYMBOL[card.suit]}</div>
      </div>
    </div>
  )
}
