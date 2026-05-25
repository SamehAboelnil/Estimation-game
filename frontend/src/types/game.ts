// Mirrors game-core Rust types exactly.
// NEVER change these without updating the Rust side in the same session.

export type Suit = 'Spades' | 'Hearts' | 'Diamonds' | 'Clubs'

export type Rank =
  | 'Two' | 'Three' | 'Four' | 'Five' | 'Six' | 'Seven' | 'Eight'
  | 'Nine' | 'Ten' | 'Jack' | 'Queen' | 'King' | 'Ace'

export interface Card {
  suit: Suit
  rank: Rank
}

// Mirrors Rust: Bid::Call { num, suit } | Bid::Dash | Bid::With | Bid::Pass
// serde default: { "Call": { "num": 5, "suit": "Spades" } } | "Dash" | "With" | "Pass"
// suit: null = No Trump (Open ☀️)
export type Bid =
  | { Call: { num: number; suit: Suit | null } }
  | 'Dash'
  | 'With'
  | 'Pass'

export type AiDifficulty = 'Easy' | 'Medium' | 'Hard'

export type GamePhase = 'Dealing' | 'Bidding' | 'Playing' | 'RoundEnd' | 'GameEnd'

export interface PlayerState {
  id: string
  hand: Card[]
  bid: Bid | null
  is_ai: boolean
  ai_difficulty: AiDifficulty | null
}

// Mirrors Trick { cards_played: Vec<(usize, Card)>, led_suit: Option<Suit> }
export interface Trick {
  cards_played: [number, Card][]
  led_suit: Suit | null
}

export interface GameState {
  players: PlayerState[]
  phase: GamePhase
  current_player: number
  current_trick: Trick
  tricks_won: number[]
  round_number: number
  scores: number[]
  dealer: number
  contract_winner: number | null
  score_multiplier: number
  is_quick_bidding: boolean
  /// Trump suit for the current round. null = No Trump (Open ☀️).
  trump_suit: Suit | null
  /// Cards from the last completed trick — shown in center briefly before the next trick.
  last_completed_trick: [number, Card][]
  // deck is omitted from frontend (not needed for UI)
}

export interface PlayerScore {
  bid: number
  tricks_won: number
  score: number
}

// Helper: resolve a Bid to its numeric value
export function bidNumber(bid: Bid | null): number | null {
  if (bid === null) return null
  if (bid === 'Dash' || bid === 'With' || bid === 'Pass') return null
  return bid.Call.num
}

export function bidLabel(bid: Bid | null): string {
  if (bid === null) return '—'
  if (bid === 'Dash') return 'Dash ⚡'
  if (bid === 'With') return 'With'
  if (bid === 'Pass') return 'Pass'
  return String(bid.Call.num)
}

// Card helpers
export const RANK_DISPLAY: Record<Rank, string> = {
  Two: '2', Three: '3', Four: '4', Five: '5', Six: '6', Seven: '7', Eight: '8',
  Nine: '9', Ten: '10', Jack: 'J', Queen: 'Q', King: 'K', Ace: 'A',
}

export const SUIT_SYMBOL: Record<Suit, string> = {
  Spades: '♠', Hearts: '♥', Diamonds: '♦', Clubs: '♣',
}

export function isRedSuit(suit: Suit): boolean {
  return suit === 'Hearts' || suit === 'Diamonds'
}
