import { useState } from 'react'
import type { Bid, Suit } from '../../types/game'

const SUIT_SYMS: Record<string, string> = {
  Open: '☀️', Spades: '♠', Hearts: '♥', Diamonds: '♦', Clubs: '♣',
}
const SUITS: (Suit | null)[] = [null, 'Spades', 'Hearts', 'Diamonds', 'Clubs']
const SUIT_LABELS = ['Open', 'Spades', 'Hearts', 'Diamonds', 'Clubs']

interface Props {
  isMyTurn: boolean
  existingBids: (Bid | null)[]
  playerNames: string[]
  onBid: (bid: Bid) => void
  canWith: boolean
}

export default function BiddingPanel({ isMyTurn, existingBids, playerNames, onBid, canWith }: Props) {
  const [selectedNum, setSelectedNum] = useState<number | null>(null)
  const [selectedSuit, setSelectedSuit] = useState<Suit | null>('Spades')

  function bidLabel(bid: Bid | null): string {
    if (bid === null) return '—'
    if (bid === 'With') return 'With'
    if (bid === 'Dash') return 'Dash'
    if (bid === 'Pass') return 'Pass'
    const sym = SUIT_SYMS[bid.Call.suit ?? 'Open'] ?? '☀️'
    return `${bid.Call.num}${sym}`
  }

  function handleConfirm() {
    if (selectedNum === null) return
    onBid({ Call: { num: selectedNum, suit: selectedSuit } })
    setSelectedNum(null)
  }

  return (
    <div className="bg-gray-900 rounded-xl p-4 w-full max-w-sm mx-auto">
      <h2 className="text-white font-bold text-lg mb-3 text-center">Bidding</h2>

      {/* Other players' bids */}
      <div className="mb-3 space-y-1">
        {playerNames.map((name, i) =>
          existingBids[i] !== null && existingBids[i] !== undefined ? (
            <div key={i} className="flex justify-between text-sm text-gray-300">
              <span>{name}</span>
              <span className="font-bold text-yellow-300">{bidLabel(existingBids[i])}</span>
            </div>
          ) : null
        )}
      </div>

      {isMyTurn ? (
        <>
          {/* Number buttons 4–13 (minimum call is 4) */}
          <div className="grid grid-cols-5 gap-1 mb-3">
            {Array.from({ length: 10 }, (_, i) => i + 4).map((n) => (
              <button
                key={n}
                onClick={() => setSelectedNum(n)}
                className={`rounded py-1 text-sm font-bold transition-colors ${
                  selectedNum === n
                    ? 'bg-yellow-400 text-gray-900'
                    : 'bg-gray-700 text-white hover:bg-gray-600'
                }`}
              >
                {n}
              </button>
            ))}
          </div>

          {/* Suit selector */}
          <div className="flex gap-1 mb-3">
            {SUITS.map((suit, i) => (
              <button
                key={i}
                onClick={() => setSelectedSuit(suit)}
                className={`flex-1 rounded py-1 text-xs font-bold transition-colors ${
                  selectedSuit === suit
                    ? 'bg-blue-400 text-white'
                    : 'bg-gray-700 text-white hover:bg-gray-600'
                }`}
              >
                {SUIT_LABELS[i]}
              </button>
            ))}
          </div>

          {/* With / Pass */}
          <div className="flex gap-2 mb-3">
            {canWith && (
              <button
                onClick={() => onBid('With')}
                className="flex-1 rounded py-2 text-sm font-bold bg-gray-700 text-white hover:bg-gray-600 transition-colors"
              >
                With
              </button>
            )}
            <button
              onClick={() => onBid('Pass')}
              className="flex-1 rounded py-2 text-sm font-bold bg-gray-700 text-white hover:bg-gray-600 transition-colors"
            >
              Pass
            </button>
          </div>

          <button
            disabled={selectedNum === null}
            onClick={handleConfirm}
            className="w-full py-2 rounded font-bold text-white transition-colors disabled:opacity-40 disabled:cursor-not-allowed bg-green-600 hover:bg-green-500"
          >
            Confirm Bid
          </button>
        </>
      ) : (
        <p className="text-gray-400 text-sm text-center">Waiting for your turn…</p>
      )}
    </div>
  )
}
