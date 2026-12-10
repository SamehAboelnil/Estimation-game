/**
 * Hand sort order (CLAUDE.md): suits ♠ ♥ ♣ ♦ (black/red/black/red), Ace first within a suit.
 */
import { describe, it, expect } from 'vitest'
import type { Card } from '../types/generated/Card'
import type { Rank } from '../types/generated/Rank'
import type { Suit } from '../types/generated/Suit'
import { serverHandToSorted, sortHand } from '../lib/cardSort'

function c(suit: Suit, rank: Rank): Card {
  return { suit, rank }
}

const RED: Suit[] = ['Hearts', 'Diamonds']

describe('sortHand', () => {
  it('orders suits Spades, Hearts, Clubs, Diamonds', () => {
    const sorted = sortHand([c('Clubs', 'Five'), c('Diamonds', 'Three'), c('Hearts', 'Ace'), c('Spades', 'Seven')])
    expect(sorted.map((x) => x.suit)).toEqual(['Spades', 'Hearts', 'Clubs', 'Diamonds'])
  })

  it('alternates black/red/black/red', () => {
    const sorted = sortHand([c('Diamonds', 'Ten'), c('Clubs', 'Four'), c('Spades', 'Eight'), c('Hearts', 'Six')])
    expect(sorted.map((x) => (RED.includes(x.suit) ? 'red' : 'black'))).toEqual(['black', 'red', 'black', 'red'])
  })

  it('puts Ace first and Two last within a suit', () => {
    const sorted = sortHand([c('Hearts', 'Three'), c('Hearts', 'King'), c('Spades', 'Two'), c('Spades', 'Ace')])
    expect(sorted).toEqual([c('Spades', 'Ace'), c('Spades', 'Two'), c('Hearts', 'King'), c('Hearts', 'Three')])
  })

  it('sorts a full shuffled hand and does not mutate the input', () => {
    const hand = [
      c('Clubs', 'Ace'), c('Diamonds', 'Two'), c('Spades', 'Queen'), c('Hearts', 'Five'), c('Clubs', 'Three'),
      c('Spades', 'Six'), c('Hearts', 'King'), c('Diamonds', 'Jack'), c('Clubs', 'Nine'), c('Spades', 'Two'),
      c('Hearts', 'Three'), c('Diamonds', 'Eight'), c('Hearts', 'Ace'),
    ]
    const copy = [...hand]
    const sorted = sortHand(hand)
    expect(hand).toEqual(copy)
    expect(sorted.map((x) => `${x.suit}-${x.rank}`)).toEqual([
      'Spades-Queen', 'Spades-Six', 'Spades-Two',
      'Hearts-Ace', 'Hearts-King', 'Hearts-Five', 'Hearts-Three',
      'Clubs-Ace', 'Clubs-Nine', 'Clubs-Three',
      'Diamonds-Jack', 'Diamonds-Eight', 'Diamonds-Two',
    ])
  })
})

describe('serverHandToSorted', () => {
  it('returns display cards in sortHand order', () => {
    const out = serverHandToSorted([c('Hearts', 'Three'), c('Spades', 'Two'), c('Hearts', 'King'), c('Spades', 'Ace')])
    expect(out.map((x) => x.id)).toEqual(['Spades-Ace', 'Spades-Two', 'Hearts-King', 'Hearts-Three'])
    expect(out[0]).toEqual({ suit: 'spades', rank: 'A', id: 'Spades-Ace' })
  })
})
