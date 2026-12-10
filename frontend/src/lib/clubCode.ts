/** Club codes are 8 characters from `23456789ABCDEFGHJKMNPQRSTUVWXYZ`; the server upper-cases input. */
const CLUB_CODE = /^[23456789A-HJKMNP-Z]{8}$/

/** What the player typed as a club code: upper-cased, spaces and dashes dropped; empty if it cannot be one. */
export function normalizeClubCode(raw: string): string {
  const code = raw.toUpperCase().replace(/[\s-]/g, '')
  return CLUB_CODE.test(code) ? code : ''
}
