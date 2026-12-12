/** User-visible strings of the table screen. */
export const TABLE_TEXT = {
  replacedTitle: 'This game is open in another tab',
  replacedBody: 'Only one tab can play at a time. Use this tab to continue here.',
  endedTitle: 'This game has ended',
  endedBody: 'If the game was played to the end, your result is saved.',
  home: 'Home',
  leave: 'Leave',
  useThisTab: 'Use this tab',
  youWon: 'You won',
  youTied: 'You tied for the win',
  theyWon: (name: string) => `${name} won`,
  sharedWin: 'Shared win',
  youFinished: (place: string) => `You finished ${place}`,
} as const
