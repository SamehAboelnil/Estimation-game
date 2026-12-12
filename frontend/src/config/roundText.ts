import { signed } from '../lib/signed'

/** Words of the round-end line above the hand and its Details button (D69). */
export const ROUND_TEXT = {
  scored: (round: number) => `Round ${round} scored.`,
  void: (round: number) => `Round ${round} void. Everyone passed.`,
  saaydeh: 'Everyone missed, no points.',
  made: (points: number) => `You made your bid, ${signed(points)}`,
  missed: (points: number) => `You missed your bid, ${signed(points)}`,
  dashMade: (points: number) => `You made your Dash, ${signed(points)}`,
  dashMissed: (points: number) => `You missed your Dash, ${signed(points)}`,
  details: 'Details',
  closeDetails: 'Close',
} as const