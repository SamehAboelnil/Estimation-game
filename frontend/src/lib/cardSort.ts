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

/** Converts a full server hand and returns it sorted. */
export function serverHandToSorted(cards: Card[]): CardData[] {
  return sortCardData(cards.map(serverCardToCardData))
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

// ── CardData sort (PlayingCard.tsx types) ─────────────────────────────────────
// Suit: ♥ (red) → ♠ (black) → ♦ (red) → ♣ (black)  — alternating red/black
// Rank: ascending 2 → A
const CARD_SUIT_ORDER: Record<string, number> = {
  hearts: 0, spades: 1, diamonds: 2, clubs: 3,
}
const CARD_RANK_ORDER: Record<string, number> = {
  '2': 0, '3': 1, '4': 2, '5': 3, '6': 4, '7': 5,
  '8': 6, '9': 7, '10': 8, 'J': 9, 'Q': 10, 'K': 11, 'A': 12,
}

/** Sort a CardData[] hand — ♥→♠→♦→♣, ascending 2→A within each suit. */
export function sortCardData(cards: CardData[]): CardData[] {
  return [...cards].sort((a, b) => {
    const suitDiff = (CARD_SUIT_ORDER[a.suit] ?? 0) - (CARD_SUIT_ORDER[b.suit] ?? 0)
    if (suitDiff !== 0) return suitDiff
    return (CARD_RANK_ORDER[a.rank] ?? 0) - (CARD_RANK_ORDER[b.rank] ?? 0)
  })
}
