import type { Suit } from '../types/generated/Suit'

/** Words the play phase shows next to the hand. */
export const PLAY_TEXT = {
  yourTurn: 'YOUR TURN',
  play: (suit: string) => `play a ${suit}`,
  anyCard: 'play any card',
  mustFollow: (suit: string) => `You must follow ${suit}s.`,
} as const

/** Lower-case suit names for sentences. */
export const SUIT_WORD: Readonly<Record<Suit, string>> = { Spades: 'spade', Hearts: 'heart', Diamonds: 'diamond', Clubs: 'club' }
/** Suit symbols. */
export const SUIT_GLYPH: Readonly<Record<Suit, string>> = { Spades: '♠', Hearts: '♥', Diamonds: '♦', Clubs: '♣' }
/** Colour of the suit symbol on the dark table. */
export const SUIT_COLOR: Readonly<Record<Suit, string>> = { Spades: '#e4e4e7', Hearts: '#ef4444', Diamonds: '#ef4444', Clubs: '#e4e4e7' }
