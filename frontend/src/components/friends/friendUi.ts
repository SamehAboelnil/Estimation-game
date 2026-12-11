import { FRIEND_ERRORS, FRIEND_ERROR_FALLBACK } from '../../config/friendsText'
import { ApiError } from '../../lib/api'

/** Plain sentence for any error a friends screen can get. */
export function friendError(err: unknown): string {
  if (err instanceof ApiError) return FRIEND_ERRORS[err.code] ?? (err.status === 429 ? FRIEND_ERRORS.RATE_LIMITED : FRIEND_ERROR_FALLBACK)
  return FRIEND_ERROR_FALLBACK
}
