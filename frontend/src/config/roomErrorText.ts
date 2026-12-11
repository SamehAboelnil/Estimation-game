/** What the error screen says for each server code a join can fail with (the code, never the raw message). */
export const ROOM_ERROR_TEXT = {
  title: 'Could not join a game',
  fallback: 'Something went wrong. Try again, or start your own game.',
  byCode: {
    BETA_ONLY: 'Quick Join is not open to your account yet. You can still start a game and invite friends, or play against bots.',
    NETWORK: 'Cannot reach the server. Check your connection and try again.',
    ROOM_FULL: 'That table is full.',
    GAME_STARTED: 'That game has already started.',
    LEFT_GAME: 'You left that game. You cannot be seated again.',
    NOT_FOUND: 'That game is gone.',
    WRONG_CODE: 'That code does not match.',
  } as Readonly<Record<string, string>>,
  tryAgain: 'Try again',
  playBots: 'Play with bots',
  newGame: 'Start a game with friends',
  home: 'Back to Home',
} as const
