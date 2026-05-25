import type { Bid, GameState } from '../types/game'
import type { SlotOccupant } from '../types/room'

export interface TablePlayer {
  name: string
  score: number
  bid: number | null
  tricks: number
  hasDash: boolean
  hasJoined: boolean
}

function bidNum(bid: Bid | null | undefined): number | null {
  if (!bid) return null
  if (typeof bid === 'object' && 'Call' in bid) return bid.Call.num
  return null
}

/** Derive display players from live game state. */
export function playersFromGame(gameState: GameState, playerNames: string[]): TablePlayer[] {
  return Array.from({ length: 4 }, (_, i) => {
    const bid = gameState.players[i]?.bid ?? null
    return {
      name: playerNames[i] ?? `Player ${i + 1}`,
      score: gameState.scores[i] ?? 0,
      bid: bidNum(bid),
      tricks: gameState.tricks_won[i] ?? 0,
      hasDash: bid === 'Dash',
      hasJoined: true,
    }
  })
}

/** Derive display players from room lobby slots (pre-game). */
export function playersFromSlots(slots: SlotOccupant[] | undefined | null): TablePlayer[] {
  return (slots ?? []).map(slot => ({
    name: slot.type === 'Human' ? slot.username : slot.type === 'Bot' ? 'Bot' : '...',
    score: 0,
    bid: null,
    tricks: 0,
    hasDash: false,
    hasJoined: slot.type !== 'Empty',
  }))
}
