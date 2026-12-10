// Card sort order per CLAUDE.md:
//   Suit: ♠ (black) → ♥ (red) → ♣ (black) → ♦ (red)   alternating black/red
//   Rank: Ace first (high) → Two last (low)

import type { Card } from '../types/generated/Card'
import type { Rank } from '../types/generated/Rank'
import type { Suit } from '../types/generated/Suit'
import type { CardData, Rank as DisplayRank } from '../components/game/PlayingCard'

// ── Server Card → CardData conversion ────────────────────────────────────────

const RANK_TO_DISPLAY: Record<Rank, DisplayRank> = {
  Two: '2', Three: '3', Four: '4', Five: '5', Six: '6', Seven: '7',
  Eight: '8', Nine: '9', Ten: '10', Jack: 'J', Queen: 'Q', King: 'K', Ace: 'A',
}

/**
 * Converts a server `Card` (capitalized suit/rank) to a `CardData` suitable
 * for rendering. The id is `suit-rank` which is unique within a 13-card hand.
 */
export function serverCardToCardData(card: Card): CardData {
  return {
    suit: card.suit.toLowerCase() as CardData['suit'],
    rank: RANK_TO_DISPLAY[card.rank],
    id: `${card.suit}-${card.rank}`,
  }
}

/** Converts a full server hand and returns it sorted (♠ ♥ ♣ ♦, Ace first). */
export function serverHandToSorted(cards: Card[]): CardData[] {
  return sortHand(cards).map(serverCardToCardData)
}

const SUIT_ORDER: Record<Suit, number> = {
  Spades:   0,
  Hearts:   1,
  Clubs:    2,
  Diamonds: 3,
}

const RANK_ORDER: Record<Rank, number> = {
  Ace: 12, King: 11, Queen: 10, Jack: 9,
  Ten: 8,  Nine: 7,  Eight: 6, Seven: 5,
  Six: 4,  Five: 3,  Four: 2,  Three: 1, Two: 0,
}

/** Returns a sorted copy — does NOT mutate the input array. */
export function sortHand(cards: Card[]): Card[] {
  return [...cards].sort((a, b) => {
    const suitDiff = SUIT_ORDER[a.suit] - SUIT_ORDER[b.suit]
    if (suitDiff !== 0) return suitDiff
    return RANK_ORDER[b.rank] - RANK_ORDER[a.rank] // descending rank (Ace first)
  })
}
