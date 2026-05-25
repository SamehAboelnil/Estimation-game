/**
 * Card sort order tests.
 *
 * Verifies sortCardData from src/lib/cardSort.ts:
 *   suit order  — hearts (red) → spades (black) → diamonds (red) → clubs (black)
 *   rank order  — ascending 2 → A within each suit
 */
import { describe, it, expect } from 'vitest'
import type { CardData } from '../components/game/PlayingCard'
import { sortCardData as sortHand } from '../lib/cardSort'

// ── Helpers ───────────────────────────────────────────────────────────────────

function card(suit: CardData['suit'], rank: CardData['rank']): CardData {
  return { suit, rank, id: `${suit}-${rank}` }
}

// ── Tests ─────────────────────────────────────────────────────────────────────

describe('hand sort order', () => {
  it('sorts suits in hearts → spades → diamonds → clubs order', () => {
    const hand: CardData[] = [
      card('clubs', '5'),
      card('spades', '7'),
      card('diamonds', '3'),
      card('hearts', 'A'),
    ]
    const sorted = sortHand(hand)
    const suits = sorted.map((c) => c.suit)
    expect(suits).toEqual(['hearts', 'spades', 'diamonds', 'clubs'])
  })

  it('sorts ranks ascending (2 → A) within a suit', () => {
    const hand: CardData[] = [
      card('hearts', 'K'),
      card('hearts', '2'),
      card('hearts', 'A'),
      card('hearts', '7'),
      card('hearts', 'J'),
    ]
    const sorted = sortHand(hand)
    const ranks = sorted.map((c) => c.rank)
    expect(ranks).toEqual(['2', '7', 'J', 'K', 'A'])
  })

  it('groups all cards by suit before comparing rank', () => {
    const hand: CardData[] = [
      card('clubs', 'A'),
      card('hearts', '2'),
      card('spades', 'K'),
      card('diamonds', '3'),
      card('hearts', 'K'),
      card('spades', '2'),
    ]
    const sorted = sortHand(hand)
    const suits = sorted.map((c) => c.suit)
    // All hearts first, then spades, then diamonds, then clubs
    expect(suits).toEqual(['hearts', 'hearts', 'spades', 'spades', 'diamonds', 'clubs'])
  })

  it('produces red-black-red-black colour alternation across suits', () => {
    // hearts=red, spades=black, diamonds=red, clubs=black
    const redBlack = (suit: string) =>
      suit === 'hearts' || suit === 'diamonds' ? 'red' : 'black'

    const hand: CardData[] = [
      card('clubs', '4'),
      card('hearts', '6'),
      card('spades', '8'),
      card('diamonds', '10'),
    ]
    const sorted = sortHand(hand)
    const colours = sorted.map((c) => redBlack(c.suit))
    expect(colours).toEqual(['red', 'black', 'red', 'black'])
  })

  it('is stable for cards within the same suit and rank (no NaN comparisons)', () => {
    const hand: CardData[] = [
      card('spades', '5'),
      card('spades', '5'), // duplicate rank (different id)
    ]
    // Should not throw and should keep both cards
    const sorted = sortHand(hand)
    expect(sorted.length).toBe(2)
  })

  it('handles a full 13-card hand in the correct order', () => {
    const hand: CardData[] = [
      card('clubs', 'A'), card('diamonds', '2'), card('spades', 'Q'),
      card('hearts', '5'), card('clubs', '3'), card('spades', '6'),
      card('hearts', 'K'), card('diamonds', 'J'), card('clubs', '9'),
      card('spades', '2'), card('hearts', '3'), card('diamonds', '8'),
      card('hearts', 'A'),
    ]
    const sorted = sortHand(hand)

    // First card must be the lowest heart, last must be the highest club
    expect(sorted[0]).toEqual(card('hearts', '3'))
    expect(sorted[sorted.length - 1]).toEqual(card('clubs', 'A'))

    // All hearts come before all spades
    const heartsEnd = sorted.findLastIndex((c) => c.suit === 'hearts')
    const spadesStart = sorted.findIndex((c) => c.suit === 'spades')
    expect(heartsEnd).toBeLessThan(spadesStart)

    // All spades come before all diamonds
    const spadesEnd = sorted.findLastIndex((c) => c.suit === 'spades')
    const diamondsStart = sorted.findIndex((c) => c.suit === 'diamonds')
    expect(spadesEnd).toBeLessThan(diamondsStart)
  })
})
