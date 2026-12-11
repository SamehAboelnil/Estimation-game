/** Everything the Weekly screen and tile say (one place, ready for i18n). */
export const WEEKLY_TEXT = {
  title: 'Weekly',
  tile: 'Weekly',
  back: 'Back',
  retry: 'Retry',
  loading: 'Loading…',
  loadError: 'Could not load Weekly.',
  endsIn: (amount: string) => `Ends in ${amount}`,
  ended: 'Ends soon',
  notPlayed: 'You have not played this week.',
  you: 'You',
  youLine: (rank: number, points: string, games: number) =>
    `You: #${rank} - ${points} ${points === '1' ? 'point' : 'points'} - ${games} ${games === 1 ? 'game' : 'games'}`,
  play: 'Play',
  continue: 'Continue',
  starting: 'Starting…',
  playAlone: 'You play alone against SamehTheBot and two other bots.',
  rules: 'Your best 3 games count. 1st 10, 2nd 6, 3rd 3, 4th 1.',
  top: 'TOP 20',
  columns: { rank: '#', name: 'Name', points: 'Points' },
  empty: 'Be the first this week.',
  gap: '…',
  champion: (names: string[]) => (names.length === 1 ? `Last week's champion: ${names[0]}` : `Last week's champions: ${names.join(', ')}`),
  tileChampion: (names: string[]) => `Champion: ${names.join(', ')}`,
  /** D52(b): the Leave dialog line for a weekly table. */
  leaveNote: 'Leaving counts this game as 4th place (1 point). You cannot come back to it.',
  /** D53: said plainly on the screen before you play. */
  awayNote: 'If you are away for more than 60 seconds a bot takes over, and then this game does not count.',
  errors: {
    RATE_LIMITED: 'Too many games started. Try again later.',
  } as Readonly<Record<string, string>>,
  playError: 'Could not start the game. Try again.',
}

/** "3 d" for a day or more, "5 h" under a day, "10 min" under an hour; `null` once it is over. */
export function endsInAmount(endsAtIso: string, now: Date = new Date()): string | null {
  const ms = new Date(endsAtIso).getTime() - now.getTime()
  if (Number.isNaN(ms) || ms <= 0) return null
  const min = Math.ceil(ms / 60_000)
  if (min >= 24 * 60) return `${Math.floor(min / (24 * 60))} d`
  if (min >= 60) return `${Math.floor(min / 60)} h`
  return `${min} min`
}

/** Rank as shown: a shared rank is "T-3", an unshared one "3" (docs/product/tournaments.md). */
export function rankLabel(rank: number, tied: boolean): string {
  return tied ? `T-${rank}` : String(rank)
}

/** Points as shown: whole numbers plain, ties with one decimal. */
export function formatPoints(points: number): string {
  return Number.isInteger(points) ? String(points) : points.toFixed(1)
}
