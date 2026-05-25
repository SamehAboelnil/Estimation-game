import type { GameState, Trick } from '../../types/game'
import { bidLabel, SUIT_SYMBOL } from '../../types/game'
import CardComponent from './CardComponent'

interface Props {
  gameState: GameState
  myPlayerIndex: number
}

function TrickArea({ trick }: { trick: Trick }) {
  return (
    <div className="relative w-40 h-28 mx-auto">
      {trick.cards_played.map(([, card], i) => {
        // Positions: roughly N/E/S/W
        const positions = [
          'top-0 left-1/2 -translate-x-1/2',
          'top-1/2 right-0 -translate-y-1/2',
          'bottom-0 left-1/2 -translate-x-1/2',
          'top-1/2 left-0 -translate-y-1/2',
        ]
        return (
          <div key={i} className={`absolute ${positions[i % 4]}`}>
            <CardComponent card={card} small />
          </div>
        )
      })}
      {trick.cards_played.length === 0 && (
        <div className="text-gray-500 text-xs text-center leading-28 flex items-center justify-center h-full">
          No cards yet
        </div>
      )}
    </div>
  )
}

function PlayerPosition({
  player,
  score,
  tricksWon,
  isCurrent,
  isMe,
  cardsLeft,
}: {
  player: GameState['players'][0]
  score: number
  tricksWon: number
  isCurrent: boolean
  isMe: boolean
  cardsLeft: number
}) {
  return (
    <div
      className={`flex flex-col items-center gap-1 px-3 py-2 rounded-lg ${
        isCurrent ? 'ring-2 ring-yellow-400 bg-green-700' : 'bg-green-800'
      } ${isMe ? 'text-yellow-100' : 'text-green-100'}`}
    >
      <div className="font-bold text-xs truncate max-w-[80px]">{player.id}</div>
      <div className="text-xs text-green-300">
        Bid: <span className="text-white">{bidLabel(player.bid)}</span>
      </div>
      <div className="text-xs text-green-300">
        Tricks: <span className="text-white">{tricksWon}</span>
        {' · '}
        Score: <span className="text-white">{score}</span>
      </div>
      {/* Show face-down cards for opponents */}
      {!isMe && (
        <div className="flex gap-0.5 mt-1">
          {Array.from({ length: Math.min(cardsLeft, 5) }).map((_, i) => (
            <CardComponent key={i} faceDown small />
          ))}
          {cardsLeft > 5 && <span className="text-green-300 text-xs self-end">+{cardsLeft - 5}</span>}
        </div>
      )}
    </div>
  )
}

export default function CardTable({ gameState, myPlayerIndex }: Props) {
  const { players, current_trick, scores, tricks_won, current_player } = gameState

  // Remap positions so local player is always at bottom (index 0 in display)
  const order = [0, 1, 2, 3].map((offset) => (myPlayerIndex + offset) % players.length)
  const [bottom, right, top, left] = order.map((i) => ({
    player: players[i],
    score: scores[i],
    tricksWon: tricks_won[i],
    isCurrent: current_player === i,
    isMe: i === myPlayerIndex,
    cardsLeft: players[i].hand.length,
    index: i,
  }))

  return (
    <div className="bg-green-800 rounded-2xl p-4 w-full max-w-lg mx-auto select-none">
      {/* Top player */}
      <div className="flex justify-center mb-2">
        <PlayerPosition {...top} />
      </div>

      {/* Middle row: left · trick area · right */}
      <div className="flex items-center gap-2">
        <PlayerPosition {...left} />
        <div className="flex-1">
          <TrickArea trick={current_trick} />
          {current_trick.led_suit && (
            <div className="text-center text-green-300 text-xs mt-1">
              Led: {SUIT_SYMBOL[current_trick.led_suit]}
            </div>
          )}
        </div>
        <PlayerPosition {...right} />
      </div>

      {/* Bottom player (me) — just the info bar, hand is rendered separately */}
      <div className="flex justify-center mt-2">
        <PlayerPosition {...bottom} />
      </div>
    </div>
  )
}
