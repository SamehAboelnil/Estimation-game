/**
 * Own avatar art, drawn in code (UX avatars-ux.md section 3 and 5): 24 curated people from layers (skin, head,
 * extra) on 12 background colours, plus the bot designs. Pure string builders; nothing here touches the network.
 */

/** A stored avatar choice: which face (0-23) on which background colour (0-11). Same shape as the server's. */
export interface AvatarChoice {
  face: number
  color: number
}

/** Number of curated faces. */
export const FACE_COUNT = 24
/** Number of background colours. */
export const COLOR_COUNT = 12
/** The picker offers the first 8 backgrounds (UX); all 12 stay valid for stored and default avatars. */
export const PICKER_COLORS = 8

export type Skin = 's1' | 's2' | 's3' | 's4' | 's5'
export type Head = 'short' | 'long' | 'curly' | 'bun' | 'scarf' | 'ghutra' | 'cap' | 'bald'
export type Extra = 'none' | 'glasses' | 'mustache' | 'beard'

export interface FaceSpec { skin: Skin; head: Head; extra: Extra; hair?: string }

export const SKIN: Record<Skin, string> = { s1: '#f1c9a5', s2: '#d9a577', s3: '#b97d50', s4: '#8a5a3a', s5: '#5e3b26' }
export const DARK = '#1b1b1f'

/** The 24 faces: men, women and neutral looks; headscarf, ghutra and cap are plain and respectful. */
export const FACES: readonly FaceSpec[] = [
  { skin: 's2', head: 'short', extra: 'mustache' },
  { skin: 's3', head: 'ghutra', extra: 'beard', hair: '#222' },
  { skin: 's1', head: 'scarf', extra: 'none' },
  { skin: 's4', head: 'curly', extra: 'glasses' },
  { skin: 's2', head: 'long', extra: 'none', hair: '#4a2511' },
  { skin: 's5', head: 'cap', extra: 'beard', hair: '#111' },
  { skin: 's1', head: 'bun', extra: 'glasses', hair: '#8a3b12' },
  { skin: 's3', head: 'scarf', extra: 'none' },
  { skin: 's3', head: 'bald', extra: 'beard', hair: '#2a2a2e' },
  { skin: 's1', head: 'short', extra: 'glasses', hair: '#3b2a1a' },
  { skin: 's1', head: 'long', extra: 'none', hair: '#c9a227' },
  { skin: 's5', head: 'curly', extra: 'none' },
  { skin: 's2', head: 'ghutra', extra: 'mustache', hair: '#222' },
  { skin: 's4', head: 'bun', extra: 'none' },
  { skin: 's2', head: 'cap', extra: 'none' },
  { skin: 's4', head: 'short', extra: 'beard' },
  { skin: 's5', head: 'long', extra: 'glasses' },
  { skin: 's2', head: 'scarf', extra: 'glasses' },
  { skin: 's1', head: 'bald', extra: 'mustache', hair: '#6b4a2b' },
  { skin: 's2', head: 'curly', extra: 'mustache', hair: '#5a2d12' },
  { skin: 's3', head: 'short', extra: 'none', hair: '#7a3b12' },
  { skin: 's4', head: 'ghutra', extra: 'glasses', hair: '#222' },
  { skin: 's2', head: 'bun', extra: 'none', hair: '#4a2511' },
  { skin: 's5', head: 'bald', extra: 'glasses', hair: '#2a2a2e' },
]

/** Background colour, the accent used for clothes and scarves, and the name read by screen readers. */
export const COLORS: readonly { bg: string; accent: string; name: string }[] = [
  { bg: '#7c3aed', accent: '#3b82f6', name: 'Purple' },
  { bg: '#0e7490', accent: '#f4f4f5', name: 'Teal' },
  { bg: '#1e3a8a', accent: '#f59e0b', name: 'Navy' },
  { bg: '#b45309', accent: '#16a34a', name: 'Orange' },
  { bg: '#334155', accent: '#dc2626', name: 'Slate' },
  { bg: '#9f1239', accent: '#e2e8f0', name: 'Crimson' },
  { bg: '#4338ca', accent: '#0d9488', name: 'Indigo' },
  { bg: '#a16207', accent: '#e5e7eb', name: 'Ochre' },
  { bg: '#15803d', accent: '#2563eb', name: 'Green' },
  { bg: '#be185d', accent: '#1e293b', name: 'Pink' },
  { bg: '#0f766e', accent: '#f97316', name: 'Jade' },
  { bg: '#475569', accent: '#e11d48', name: 'Grey' },
]

/** Keeps a number in range, so a bad value from storage or the wire still draws something. */
export function clampId(n: number, count: number): number {
  return Number.isInteger(n) && n >= 0 && n < count ? n : 0
}

/** The SVG text of one human avatar. */
export function personSvg(choice: AvatarChoice): string {
  const spec = FACES[clampId(choice.face, FACE_COUNT)]
  const col = COLORS[clampId(choice.color, COLOR_COUNT)]
  const sk = SKIN[spec.skin]
  const hc = spec.hair ?? DARK
  const white = '#f4f4f5'
  const clothes = spec.head === 'ghutra' ? white : col.accent
  const hw = spec.head === 'scarf' ? col.accent : white
  let back = ''
  let front = ''
  switch (spec.head) {
    case 'short':
      front = `<path d="M33 40c0-14 8-20 15-20s15 6 15 20c-4-7-9-9-15-9s-11 2-15 9z" fill="${hc}"/>`
      break
    case 'long':
      back = `<path d="M30 42c0-16 8-24 18-24s18 8 18 24v26H30z" fill="${hc}"/>`
      front = `<path d="M33 40c0-12 7-18 15-18s15 6 15 18c-5-6-10-8-15-8s-10 2-15 8z" fill="${hc}"/>`
      break
    case 'curly':
      front = `<g fill="${hc}"><circle cx="34" cy="34" r="8"/><circle cx="43" cy="26" r="8"/><circle cx="54" cy="26" r="8"/><circle cx="62" cy="34" r="8"/><circle cx="48" cy="30" r="9"/></g>`
      break
    case 'bun':
      front = `<circle cx="48" cy="17" r="7" fill="${hc}"/><path d="M33 40c0-14 8-19 15-19s15 5 15 19c-4-7-9-9-15-9s-11 2-15 9z" fill="${hc}"/>`
      break
    case 'scarf':
      back = `<path d="M28 46c0-18 8-28 20-28s20 10 20 28c0 12-4 20-6 24H34c-2-4-6-12-6-24z" fill="${hw}"/>`
      front = `<path d="M33 38c2-8 8-11 15-11s13 3 15 11c-5-4-9-5-15-5s-10 1-15 5z" fill="${hw}"/>`
      break
    case 'ghutra':
      back = `<path d="M26 44c0-16 9-26 22-26s22 10 22 26v26H26z" fill="${white}"/>`
      front = `<path d="M32 36c3-8 9-11 16-11s13 3 16 11c-5-3-10-4-16-4s-11 1-16 4z" fill="${white}"/><path d="M33 33c5-3 10-4 15-4s10 1 15 4" stroke="${hc}" stroke-width="3.5" fill="none" stroke-linecap="round"/>`
      break
    case 'cap':
      front = `<path d="M33 36c0-10 6-15 15-15s15 5 15 15c-5-3-10-4-15-4s-10 1-15 4z" fill="${white}" stroke="#a1a1aa" stroke-width="1"/>`
      break
    case 'bald':
      break
  }
  let extra = ''
  if (spec.extra === 'glasses') {
    extra = `<g fill="none" stroke="#111" stroke-width="2"><circle cx="41" cy="47" r="5.5"/><circle cx="55" cy="47" r="5.5"/><path d="M46.5 47h3"/></g>`
  } else if (spec.extra === 'mustache') {
    extra = `<path d="M38 57c4-3 7-2 10 0 3-2 6-3 10 0-3 4-7 3-10 1-3 2-7 3-10-1z" fill="${hc}"/>`
  } else if (spec.extra === 'beard') {
    extra = `<path d="M34 50c0 14 6 20 14 20s14-6 14-20c-2 8-6 10-14 10s-12-2-14-10z" fill="${hc}"/><path d="M42 58c3 2 9 2 12 0" stroke="${sk}" stroke-width="2" fill="none"/>`
  }
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="14 12 68 68">` +
    `<rect x="0" y="0" width="96" height="96" fill="${col.bg}"/>${back}` +
    `<path d="M14 96c0-18 14-28 34-28s34 10 34 28z" fill="${clothes}"/>` +
    `<path d="M40 68l8 9 8-9" fill="${sk}"/><rect x="42" y="56" width="12" height="10" fill="${sk}"/>` +
    `<ellipse cx="48" cy="46" rx="15" ry="17" fill="${sk}"/>${front}` +
    `<circle cx="42" cy="47" r="2" fill="${DARK}"/><circle cx="54" cy="47" r="2" fill="${DARK}"/>` +
    `<path d="M43 56c3 2 7 2 10 0" stroke="#7a3b2b" stroke-width="1.8" fill="none" stroke-linecap="round"/>${extra}</svg>`
  )
}

interface BotLook { bg: string; body: string; head: string; trim: string; vis: string; led: string }

/** Robot with a square head, antenna and a visor with two lit eyes: never a skin tone, never hair. */
function robotSvg(look: BotLook, sameh: boolean): string {
  const visorY = sameh ? 39 : 35
  const visorH = sameh ? 12 : 14
  const eyeY = sameh ? 45 : 42
  const eyeR = sameh ? 3.2 : 3.5
  const mouthY = sameh ? 59 : 57
  // The spade emblem is gold and sits on the forehead. A crown is the King mark and never appears in art.
  const spade = sameh
    ? `<path d="M48 25c-4 4-7 6-7 8.5a3.2 3.2 0 0 0 5.5 2.2l-1 3.3h5l-1-3.3a3.2 3.2 0 0 0 5.5-2.2c0-2.5-3-4.5-7-8.5z" fill="#facc15"/>`
    : ''
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" viewBox="12 6 72 72">` +
    `<rect x="0" y="0" width="96" height="96" fill="${look.bg}"/>` +
    `<path d="M12 96c0-14 12-22 36-22s36 8 36 22z" fill="${look.body}"/>` +
    `<rect x="42" y="64" width="12" height="10" fill="${look.trim}"/>` +
    `<line x1="48" y1="14" x2="48" y2="24" stroke="${look.trim}" stroke-width="3"/><circle cx="48" cy="12" r="4.5" fill="${look.led}"/>` +
    `<rect x="24" y="24" width="48" height="42" rx="9" fill="${look.head}" stroke="${look.trim}" stroke-width="3"/>${spade}` +
    `<rect x="30" y="${visorY}" width="36" height="${visorH}" rx="${visorH / 2}" fill="${look.vis}"/>` +
    `<circle cx="40" cy="${eyeY}" r="${eyeR}" fill="${look.led}"/><circle cx="56" cy="${eyeY}" r="${eyeR}" fill="${look.led}"/>` +
    `<path d="M38 ${mouthY}h20" stroke="${look.trim}" stroke-width="3" stroke-dasharray="3 3"/></svg>`
  )
}

/** One look per seat; a table has at most four bot names, so four designs. */
const BOT_LOOKS: readonly BotLook[] = [
  { bg: '#c2410c', body: '#57534e', head: '#e7e5e4', trim: '#57534e', vis: '#1c1917', led: '#fb923c' },
  { bg: '#0e7490', body: '#475569', head: '#cbd5e1', trim: '#475569', vis: '#0f172a', led: '#22d3ee' },
  { bg: '#7e22ce', body: '#475569', head: '#e2e8f0', trim: '#64748b', vis: '#1e1b4b', led: '#f472b6' },
  { bg: '#15803d', body: '#52525b', head: '#d4d4d8', trim: '#52525b', vis: '#052e16', led: '#a3e635' },
]

/** SVG text of the bot at a seat (0-3). */
export function botSvg(seat: number): string {
  const n = BOT_LOOKS.length
  return robotSvg(BOT_LOOKS[((Math.trunc(seat) % n) + n) % n], false)
}

/** SVG text of SamehTheBot: the only gold design, with a spade emblem. */
export function samehSvg(): string {
  return robotSvg({ bg: '#0b1120', body: '#1e293b', head: '#111827', trim: '#facc15', vis: '#020617', led: '#facc15' }, true)
}

/** Wraps SVG text as a data URI, so it never hits the network. */
export function svgDataUri(svg: string): string {
  return `data:image/svg+xml;utf8,${encodeURIComponent(svg)}`
}
