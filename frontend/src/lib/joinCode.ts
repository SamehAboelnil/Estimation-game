/** Normalises what a player typed into the server's `XXX-XXX` invite-code form (empty if it cannot be one). */
export function normalizeInviteCode(raw: string): string {
  const letters = raw.toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (letters.length !== 6) return ''
  return `${letters.slice(0, 3)}-${letters.slice(3)}`
}

const JOIN_ERRORS: Record<string, string> = {
  ROOM_NOT_FOUND: 'No game with that code.',
  'not found': 'No game with that code.',
  GAME_STARTED: 'That game has already started.',
  ROOM_FULL: 'That game is full.',
  LEFT_GAME: 'You left that game. You cannot be seated again.',
}

/** Friendly sentence for a failed join-by-code (server code or network failure). */
export function joinErrorText(message: string): string {
  return JOIN_ERRORS[message] ?? 'Could not join. Check your connection and try again.'
}

let pendingJoinError: string | null = null

/**
 * Remembers a join-by-code failure across the Home remount: a failed join parks the room store in an
 * error phase, which unmounts Home, so the message has to outlive the component.
 */
export function stashJoinError(text: string): void {
  pendingJoinError = text
}

/** The stashed join error without clearing it (safe to call twice, as StrictMode does). */
export function peekJoinError(): string | null {
  return pendingJoinError
}

/** Forgets the stashed join error once it has been shown. */
export function clearJoinError(): void {
  pendingJoinError = null
}
