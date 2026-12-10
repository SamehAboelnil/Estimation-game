import { describe, it, expect } from 'vitest'
import {
  HAND_CARD_PX, HAND_STEP_MAX_PX, HAND_STEP_MIN_PX, LOCAL_SEAT_RESERVE_PX, HAND_BAND_MARGIN_PX,
  handAvailablePx, handStepPx,
} from '../lib/handLayout'

describe('handStepPx', () => {
  it('computes the step that fits 13 cards', () => {
    expect(handStepPx(13, 360)).toBe(21)
  })
  it('clamps to the minimum on a narrow band', () => {
    expect(handStepPx(13, 200)).toBe(HAND_STEP_MIN_PX)
  })
  it('clamps to the maximum on a wide band', () => {
    expect(handStepPx(13, 1280)).toBe(HAND_STEP_MAX_PX)
  })
  it('fits the available width whenever the minimum is not hit', () => {
    for (let w = 300; w <= 1400; w += 7) {
      const step = handStepPx(13, w)
      if (step > HAND_STEP_MIN_PX) expect(step * 12 + HAND_CARD_PX).toBeLessThanOrEqual(w)
    }
  })
  it('returns 0 for 0 or 1 card', () => {
    expect(handStepPx(0, 500)).toBe(0)
    expect(handStepPx(1, 500)).toBe(0)
  })
})

describe('handAvailablePx', () => {
  it('reserves room for the local seat from 640 px', () => {
    expect(handAvailablePx(639)).toBe(639 - HAND_BAND_MARGIN_PX)
    expect(handAvailablePx(640)).toBe(640 - LOCAL_SEAT_RESERVE_PX - HAND_BAND_MARGIN_PX)
  })
  it('lets 13 cards fit at 375 px', () => {
    const step = handStepPx(13, handAvailablePx(375))
    expect(step * 12 + HAND_CARD_PX).toBeLessThanOrEqual(375 - HAND_BAND_MARGIN_PX)
  })
})
