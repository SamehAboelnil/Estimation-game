/** Card art ratio: the 104 x 152 face of `PlayingCard`. */
export const CARD_RATIO = 152 / 104
/** Width of the unscaled `PlayingCard` face in px. */
export const CARD_BASE_PX = 104

/** Hand card size setting (settings store, D74). */
export type CardSize = 'normal' | 'large' | 'xl'

/** Size of the measured table; `widthPx` is the hand band, `heightPx` the whole table. */
export interface TableBox {
  widthPx: number
  heightPx: number
}

/** Everything the table sizes from the screen (AD64a). Only step may be fractional. */
export interface CardMetrics {
  /** Hand card width and height. */
  cw: number
  ch: number
  /** Distance between the left edges of neighbouring hand cards. */
  step: number
  /** Trick card width and height. */
  tw: number
  th: number
  /** Vertical and horizontal offset of the trick cards from the trick centre. */
  tv: number
  tx: number
  /** Centre line of the trick in px from the top of the felt, or null to centre it (landscape). */
  tTop: number | null
  /** True for a phone held sideways (short and wide). */
  land: boolean
}

/** [min visible fraction of a card, height share, landscape height share, max card width]. */
const SIZE_F: Readonly<Record<CardSize, readonly [number, number, number, number]>> = {
  normal: [0.34, 0.19, 0.25, 128],
  large: [0.29, 0.215, 0.28, 140],
  xl: [0.25, 0.24, 0.31, 152],
}

/** Side padding kept clear around the hand. */
const HAND_PAD_PX = 32
/** Chrome above the felt (top bar) and below it besides the card row (instruction line, seat strip, padding). */
const TOP_CHROME_PX = 48
const BAND_EXTRA_PX = 124
/** Smallest card the hand will use. */
const MIN_CARD_PX = 52

/** True when the table is a short, wide phone-in-landscape (matches the Tailwind `land` screen). */
export function isLandscape({ widthPx, heightPx }: TableBox): boolean {
  return heightPx <= 520 && widthPx > heightPx
}

/** Height of the top seat (plus its margin) in the portrait layout, by table width. */
function topSeatPx(widthPx: number): number {
  if (widthPx >= 1024) return 160
  if (widthPx >= 768) return 140
  if (widthPx >= 640) return 120
  return 100
}

/**
 * Card sizes from the table size: as big as possible while all 13 cards still fit in one row and
 * every card shows at least `reveal` of its width (rank and suit corner). Pure.
 * For widths of 320 px or more `cw + 12 * step <= widthPx` and `step >= reveal * cw`.
 */
export function cardMetrics(box: TableBox, size: CardSize = 'normal'): CardMetrics {
  const { widthPx, heightPx } = box
  const [reveal, hf, lf, cap] = SIZE_F[size]
  const land = isLandscape(box)
  const avail = widthPx - HAND_PAD_PX
  const byWidth = avail / (1 + 12 * reveal)
  const byHeight = (heightPx * (land ? lf : hf)) / CARD_RATIO
  const cw = Math.max(MIN_CARD_PX, Math.floor(Math.min(byWidth, byHeight, cap)))
  // Sideways the hand spreads edge to edge (D80); upright it keeps the overlapped fan.
  const step = Math.min((avail - cw) / 12, cw * (land ? 0.96 : 0.62))
  const ch = Math.round(cw * CARD_RATIO)
  if (land) {
    const tw = Math.round(Math.min(cw * 0.78, 54))
    const th = Math.round(tw * CARD_RATIO)
    return { cw, ch, step, tw, th, tv: Math.round(th * 0.38), tx: Math.round(tw * 1.05), tTop: null, land }
  }
  // Free felt between the top seat and the hand band.
  const feltH = heightPx - TOP_CHROME_PX - (BAND_EXTRA_PX + ch)
  const seatN = topSeatPx(widthPx)
  const free = Math.max(120, feltH - seatN - 8)
  const th = Math.round(Math.min(free / 2, Math.min(cw * 0.9, 112) * CARD_RATIO))
  const tw = Math.round(th / CARD_RATIO)
  return { cw, ch, step, tw, th, tv: Math.round(th * 0.5), tx: Math.round(tw * 0.98), tTop: Math.round(seatN + 4 + free / 2), land }
}
