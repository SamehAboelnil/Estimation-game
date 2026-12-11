import { isAvatarChoice } from './avatars'
import type { AvatarChoice } from './avatarArt'

/** localStorage key of a guest's avatar (used at the offline table; an account's own avatar replaces it). */
export const GUEST_AVATAR_KEY = 'guest_avatar'

/** The guest's saved choice, or null when none (or the stored text is damaged). */
export function loadGuestAvatar(): AvatarChoice | null {
  try {
    const raw = localStorage.getItem(GUEST_AVATAR_KEY)
    if (raw === null) return null
    const parsed: unknown = JSON.parse(raw)
    return isAvatarChoice(parsed) ? parsed : null
  } catch {
    return null
  }
}

/** Remembers a guest's choice on this device. */
export function saveGuestAvatar(a: AvatarChoice): void {
  try {
    localStorage.setItem(GUEST_AVATAR_KEY, JSON.stringify({ face: a.face, color: a.color }))
  } catch {
    // Storage full or blocked: the choice just lasts until the page closes.
  }
}
