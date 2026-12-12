/** User-visible strings of the crash screen. */
export const ERROR_TEXT = {
  title: 'Something went wrong',
  reload: 'Reload',
  home: 'Home',
} as const

/** Shown for any code that has no sentence of its own (D75). */
export const ERROR_FALLBACK = 'Something went wrong. Try again.'

/** One plain sentence per server code (spec section 5). Codes themselves are never shown. */
const ERROR_BY_CODE: Readonly<Record<string, string>> = {
  UNAUTHORIZED: 'Wrong email or password.',
  NETWORK: "Can't reach the server. Try again.",
  ROOM_NOT_FOUND: 'No game with that code. Check the letters and try again.',
  NOT_FOUND: 'No game with that code. Check the letters and try again.',
  WRONG_CODE: 'No game with that code. Check the letters and try again.',
  ROOM_FULL: 'That table is full.',
  GAME_STARTED: 'That game has already started.',
  LEFT_GAME: 'You left that game. You cannot be seated again.',
  TOO_EARLY: 'Wait a moment, then try again.',
  NOT_HOST: 'Only the host can start.',
  NOT_YOUR_TURN: "It's not your turn yet.",
  NotYourTurn: "It's not your turn yet.",
  NOT_YOUR_SEAT: 'That seat is not yours.',
  NOT_STARTED: 'The game has not started yet.',
  BETA_ONLY: 'Quick Join is not open to your account yet.',
  ACCOUNT_SUSPENDED: 'This account is suspended.',
  EMAIL_TAKEN: 'An account with this email already exists. Sign in with your password.',
  RESERVED_NAME: 'That name is not available. Pick another.',
  BAD_AVATAR: 'That avatar is not available.',
  RATE_LIMITED: 'Too many tries. Wait a moment and try again.',
  SHOP_FAILED: 'The shop is closed for a moment. Your coins are safe.',
  INSUFFICIENT_COINS: 'Not enough coins.',
  INTERNAL_ERROR: ERROR_FALLBACK,
}

/** Plain sentence for a server code; an unknown or empty code gets {@link ERROR_FALLBACK}. */
export function errorText(code: string | null | undefined): string {
  if (code === null || code === undefined) return ERROR_FALLBACK
  return Object.prototype.hasOwnProperty.call(ERROR_BY_CODE, code) ? ERROR_BY_CODE[code] : ERROR_FALLBACK
}
