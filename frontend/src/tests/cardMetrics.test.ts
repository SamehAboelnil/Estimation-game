import { describe, expect, it } from 'vitest'
import { CARD_RATIO, cardMetrics, isLandscape, type CardSize } from '../lib/cardMetrics'

const REVEAL: Record<CardSize, number> = { normal: 0.34, large: 0.29, xl: 0.25 }
const SIZES: CardSize[] = ['normal', 'large', 'xl']
const BOXES = [
  { widthPx: 320, heightPx: 568 }, { widthPx: 375, heightPx: 667 }, { widthPx: 390, heightPx: 844 },
  { widthPx: 768, heightPx: 800 }, { widthPx: 1280, heightPx: 800 }, { widthPx: 1920, heightPx: 1080 },
  { widthPx: 844, heightPx: 390 }, { widthPx: 667, heightPx: 375 }, { widthPx: 932, heightPx: 430 },
]

describe('cardMetrics', () => {
  it('fits 13 cards in one row and shows the minimum fraction of each card, at every size and screen', () => {
    for (const box of BOXES) {
      for (const size of SIZES) {
        const m = cardMetrics(box, size)
        expect(m.cw + 12 * m.step, `${box.widthPx}x${box.heightPx} ${size} fits`).toBeLessThanOrEqual(box.widthPx)
        expect(m.step, `${box.widthPx}x${box.heightPx} ${size} reveal`).toBeGreaterThanOrEqual(REVEAL[size] * m.cw - 1e-9)
        expect(m.ch).toBe(Math.round(m.cw * CARD_RATIO))
      }
    }
  })

  it('bigger sizes never make the card wider than the same screen allows for smaller reveal', () => {
    const n = cardMetrics({ widthPx: 1280, heightPx: 800 }, 'normal')
    const x = cardMetrics({ widthPx: 1280, heightPx: 800 }, 'xl')
    expect(x.cw).toBeGreaterThanOrEqual(n.cw)
  })

  it('a phone in portrait gets a card of 52-68 px; a desktop caps at the size limit', () => {
    expect(cardMetrics({ widthPx: 375, heightPx: 667 }).cw).toBeGreaterThanOrEqual(52)
    expect(cardMetrics({ widthPx: 375, heightPx: 667 }).cw).toBeLessThanOrEqual(68)
    expect(cardMetrics({ widthPx: 1920, heightPx: 1080 }).cw).toBe(128)
    expect(cardMetrics({ widthPx: 1920, heightPx: 1080 }, 'xl').cw).toBe(152)
  })

  it('landscape (short and wide) sizes the card from the height and leaves the trick centred', () => {
    const box = { widthPx: 844, heightPx: 390 }
    expect(isLandscape(box)).toBe(true)
    const m = cardMetrics(box)
    expect(m.land).toBe(true)
    expect(m.ch).toBeLessThanOrEqual(Math.ceil(box.heightPx * 0.25) + 1)
    expect(m.tTop).toBeNull()
    expect(m.tw).toBeLessThanOrEqual(54)
  })

  it('landscape spreads the hand edge to edge: step = min((width - 32 - cw) / 12, 0.96 cw); portrait keeps the 0.62 cap (D80)', () => {
    for (const box of [{ widthPx: 844, heightPx: 390 }, { widthPx: 667, heightPx: 375 }, { widthPx: 932, heightPx: 430 }]) {
      for (const size of SIZES) {
        const m = cardMetrics(box, size)
        expect(m.land).toBe(true)
        expect(m.step).toBeCloseTo(Math.min((box.widthPx - 32 - m.cw) / 12, m.cw * 0.96), 9)
        expect(m.cw + 12 * m.step).toBeLessThanOrEqual(box.widthPx - 32 + 1e-9)
      }
    }
    // Wide enough that the 0.96 cap, not the width, decides: cards nearly touch edge to edge.
    const wide = cardMetrics({ widthPx: 1127, heightPx: 509 })
    expect(wide.step).toBeCloseTo(wide.cw * 0.96, 9)
    const portrait = cardMetrics({ widthPx: 1280, heightPx: 800 })
    expect(portrait.land).toBe(false)
    expect(portrait.step).toBeCloseTo(portrait.cw * 0.62, 9)
  })

  it('portrait and tall-wide windows are not landscape', () => {
    expect(isLandscape({ widthPx: 390, heightPx: 844 })).toBe(false)
    expect(isLandscape({ widthPx: 1280, heightPx: 800 })).toBe(false)
    expect(isLandscape({ widthPx: 1127, heightPx: 509 })).toBe(true)
  })

  it('portrait trick cards leave free felt between the top seat and the hand', () => {
    const m = cardMetrics({ widthPx: 390, heightPx: 844 })
    expect(m.tTop).not.toBeNull()
    expect(m.th * 2 + 8).toBeLessThanOrEqual(Math.max(120, 844 - 48 - (124 + m.ch) - 100 - 8) + 2)
    expect(m.tw).toBe(Math.round(m.th / CARD_RATIO))
  })
})
