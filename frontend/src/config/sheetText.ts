/** Words of the in-table sheets (scores, last trick) and the first-game coach tips. */
export const SHEET_TEXT = {
  scores: 'Scores',
  lastTrick: 'Last trick',
  close: 'Close',
  trick: (n: number, total: number) => `Trick ${n} of ${total}`,
  player: 'Player',
  bid: 'Bid',
  won: 'Won',
  total: 'Total',
  lastRound: (n: number) => `Round ${n}`,
  noPoints: '0',
  leader: 'led',
  winner: 'won the trick',
  you: 'You',
} as const

/** Coach tips: static and generic, about the screen and never about the player's own cards (D74). */
export const COACH_TEXT = {
  label: 'Tip',
  next: 'Next',
  done: 'Got it',
  skip: 'Skip tips',
  tips: [
    'Cards with a gold ring are the ones you can play now. The others are dimmed.',
    'A gold ring around a seat shows whose turn it is. Each turn has a short timer.',
    'Tap Scores any time to see the totals. The last trick is one tap away too.',
  ],
} as const