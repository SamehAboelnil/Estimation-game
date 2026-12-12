/** Words of the viewer's big seat card on a sideways phone (D80). */
export const MY_SEAT_TEXT = {
  you: 'You',
  yourTurn: 'Your turn',
  dash: 'DASH',
  avoid: 'AVOID',
  passed: 'Passed',
  king: 'King: highest score',
  kouz: 'Kouz: lowest score',
  bid: (n: number, won: number): string => `Bid ${n} · Won ${won}`,
  won: (won: number): string => `Won ${won}`,
  seconds: (n: number): string => `${n}s`,
} as const
