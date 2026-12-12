import type { SeatOccupant } from '../types/generated/SeatOccupant'
import { COLOR_COUNT, FACE_COUNT, botSvg, personSvg, samehSvg, svgDataUri, type AvatarChoice } from './avatarArt'

const DEFAULT_AVATAR_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96">' +
  '<rect width="96" height="96" fill="#27272a"/>' +
  '<circle cx="48" cy="36" r="16" fill="#71717a"/>' +
  '<path d="M16 96c0-20 14-32 32-32s32 12 32 32z" fill="#71717a"/>' +
  '</svg>'

/** Neutral portrait for an empty seat or a missing avatar; a data: URI, so it never hits the network. */
export const DEFAULT_AVATAR_URL: string = svgDataUri(DEFAULT_AVATAR_SVG)

const cache = new Map<string, string>()

function cached(key: string, build: () => string): string {
  const hit = cache.get(key)
  if (hit !== undefined) return hit
  const url = svgDataUri(build())
  cache.set(key, url)
  return url
}

/** Picture of a person's avatar choice. */
export function avatarUrl(a: AvatarChoice): string {
  return cached(`p${a.face}/${a.color}`, () => personSvg(a))
}

/** Picture of the bot at a seat; the same seat always gets the same robot. */
export function botAvatarUrl(seat: number): string {
  return cached(`b${seat}`, () => botSvg(seat))
}

/** SamehTheBot's picture: gold, with a spade. */
export const SAMEH_AVATAR_URL: string = svgDataUri(samehSvg())

/**
 * Same default as the server (`avatar::of`): first byte of the account id picks the face, the second the colour.
 * Used until the account has chosen, or when a snapshot carries no avatar.
 */
export function defaultAvatarFor(userId: string): AvatarChoice {
  const hex = userId.replace(/-/g, '')
  const b0 = parseInt(hex.slice(0, 2), 16)
  const b1 = parseInt(hex.slice(2, 4), 16)
  if (Number.isNaN(b0) || Number.isNaN(b1)) return { face: 0, color: 0 }
  return { face: b0 % FACE_COUNT, color: b1 % COLOR_COUNT }
}

/** True for a well-formed choice (both ids integers in range). */
export function isAvatarChoice(v: unknown): v is AvatarChoice {
  if (typeof v !== 'object' || v === null) return false
  const o = v as Record<string, unknown>
  const keys = Object.keys(o)
  return (
    keys.length === 2 &&
    typeof o.face === 'number' && Number.isInteger(o.face) && o.face >= 0 && o.face < FACE_COUNT &&
    typeof o.color === 'number' && Number.isInteger(o.color) && o.color >= 0 && o.color < COLOR_COUNT
  )
}

/** The avatar choice of the person at a seat (a damaged or missing one falls back to the id-based default); null for bots and empty seats. */
export function avatarChoiceFor(o: SeatOccupant | undefined): AvatarChoice | null {
  if (o === undefined || typeof o !== 'object') return null
  const sent: unknown = o.Human.avatar
  return isAvatarChoice(sent) ? sent : defaultAvatarFor(o.Human.user_id)
}

/** Picture for one seat: people by their avatar (or the id-based default), bots by seat, empty seats neutral. */
export function avatarUrlFor(o: SeatOccupant | undefined, seat: number): string {
  if (o === undefined || o === 'Empty') return DEFAULT_AVATAR_URL
  if (o === 'Bot') return botAvatarUrl(seat)
  if (o === 'SamehTheBot') return SAMEH_AVATAR_URL
  const choice = avatarChoiceFor(o)
  return choice === null ? DEFAULT_AVATAR_URL : avatarUrl(choice)
}
