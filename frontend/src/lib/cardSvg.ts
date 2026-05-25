// SVG card face renderer.
// Produces proper pip layouts for number cards; face cards (J/Q/K) should be
// rendered using image assets — this function returns an empty string for them.

import type { Rank, Suit } from '../types/game'
import { RANK_DISPLAY, SUIT_SYMBOL } from '../types/game'

// Pip positions: [x%, y%] relative to the pip area (12%–88% × 18%–82%).
// Pips in the bottom half (yp > 50) are rendered rotated 180° so the suit
// symbol faces upward when the card is flipped.
const PIPS: Record<string, [number, number][]> = {
  A:   [[50, 50]],
  '2': [[50, 25], [50, 75]],
  '3': [[50, 18], [50, 50], [50, 82]],
  '4': [[28, 25], [72, 25], [28, 75], [72, 75]],
  '5': [[28, 25], [72, 25], [50, 50], [28, 75], [72, 75]],
  '6': [[28, 20], [72, 20], [28, 50], [72, 50], [28, 80], [72, 80]],
  '7': [[28, 18], [72, 18], [50, 31], [28, 48], [72, 48], [28, 72], [72, 72]],
  '8': [[28, 16], [72, 16], [28, 38], [72, 38], [50, 27], [28, 62], [72, 62], [28, 82], [72, 82]],
  '9': [[28, 16], [72, 16], [28, 36], [72, 36], [50, 50], [28, 64], [72, 64], [28, 84], [72, 84]],
  '10':[[28, 14], [72, 14], [50, 26], [28, 38], [72, 38], [28, 62], [72, 62], [50, 74], [28, 86], [72, 86]],
  J: [], Q: [], K: [],
}

/**
 * Returns an SVG markup string for the face of a playing card.
 * For face cards (J, Q, K) returns an empty string — use image assets instead.
 *
 * @param rank  - Card rank
 * @param suit  - Card suit
 * @param cw    - Card width in px (default 80)
 * @param ch    - Card height in px (default 113)
 */
export function makeSVGCard(rank: Rank, suit: Suit, cw = 80, ch = 113): string {
  const rankStr  = RANK_DISPLAY[rank]
  const suitStr  = SUIT_SYMBOL[suit]
  const isRed    = suit === 'Hearts' || suit === 'Diamonds'
  const col      = isRed ? '#c0392b' : '#1a1a2e'
  const pips     = PIPS[rankStr] ?? []
  const isAce    = rankStr === 'A'
  const rkSize   = rankStr === '10' ? 11 : 13

  // Pip drawing area boundaries
  const px1 = cw * 0.12, px2 = cw * 0.88
  const py1 = ch * 0.18, py2 = ch * 0.82
  const pipSize = isAce ? cw * 0.42 : cw * 0.185

  const pipsSVG = pips.map(([xp, yp]) => {
    const x   = px1 + (xp / 100) * (px2 - px1)
    const y   = py1 + (yp / 100) * (py2 - py1)
    const rot = yp > 50 ? ` transform="rotate(180,${x},${y})"` : ''
    return `<text x="${x}" y="${y}" text-anchor="middle" dominant-baseline="central" font-size="${pipSize}" fill="${col}"${rot}>${suitStr}</text>`
  }).join('\n    ')

  // Corner labels: top-left and bottom-right (rotated 180°)
  const corners = `
    <text x="${cw * 0.13}" y="${ch * 0.075}" text-anchor="middle" dominant-baseline="central" font-family="Georgia,serif" font-size="${rkSize}" font-weight="bold" fill="${col}">${rankStr}</text>
    <text x="${cw * 0.13}" y="${ch * 0.14}"  text-anchor="middle" dominant-baseline="central" font-family="Arial,sans-serif" font-size="${rkSize * 0.85}" fill="${col}">${suitStr}</text>
    <text x="${cw * 0.87}" y="${ch * 0.925}" text-anchor="middle" dominant-baseline="central" font-family="Georgia,serif" font-size="${rkSize}" font-weight="bold" fill="${col}" transform="rotate(180,${cw * 0.87},${ch * 0.925})">${rankStr}</text>
    <text x="${cw * 0.87}" y="${ch * 0.86}"  text-anchor="middle" dominant-baseline="central" font-family="Arial,sans-serif" font-size="${rkSize * 0.85}" fill="${col}" transform="rotate(180,${cw * 0.87},${ch * 0.86})">${suitStr}</text>`

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${ch}" viewBox="0 0 ${cw} ${ch}" style="display:block;border-radius:8px;">
    <rect width="${cw}" height="${ch}" fill="white" rx="8"/>
    ${corners}
    ${pipsSVG}
  </svg>`
}

/**
 * Returns an SVG markup string for the back of a playing card.
 */
export function makeBackSVG(cw = 80, ch = 113): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${ch}" viewBox="0 0 ${cw} ${ch}" style="display:block;border-radius:8px;">
    <rect width="${cw}" height="${ch}" fill="#1a3a5c" rx="8"/>
    <rect x="4" y="4" width="${cw - 8}" height="${ch - 8}" rx="5" fill="none" stroke="rgba(201,168,76,0.22)" stroke-width="1"/>
    <defs>
      <pattern id="back-pat" x="0" y="0" width="8" height="8" patternUnits="userSpaceOnUse">
        <line x1="0" y1="8" x2="8" y2="0" stroke="rgba(201,168,76,0.06)" stroke-width="2"/>
      </pattern>
    </defs>
    <rect x="4" y="4" width="${cw - 8}" height="${ch - 8}" rx="5" fill="url(#back-pat)"/>
  </svg>`
}
