/** PlayingCard full width in px (`w-[6.5rem]`). */
export const HAND_CARD_PX = 104
/** Visible strip per card when there is room (CLAUDE.md fan: ~24 px). */
export const HAND_STEP_MAX_PX = 28
/** Never thinner than this, so the rank index stays readable. */
export const HAND_STEP_MIN_PX = 14
/** Width kept for the local seat beside the hand (band >= `SEAT_BESIDE_MIN_PX`). */
export const LOCAL_SEAT_RESERVE_PX = 150
/** Band width from which the local seat sits beside the hand (Tailwind `sm`). */
export const SEAT_BESIDE_MIN_PX = 640
/** Band padding plus room for the fan rotation of the outer cards. */
export const HAND_BAND_MARGIN_PX = 32

/** Horizontal step between card left edges so `count` cards fit in `availablePx`. Pure. */
export function handStepPx(count: number, availablePx: number): number {
  if (count <= 1) return 0
  const raw = Math.floor((availablePx - HAND_CARD_PX) / (count - 1))
  return Math.min(HAND_STEP_MAX_PX, Math.max(HAND_STEP_MIN_PX, raw))
}

/** Space the hand may use in a band of `bandPx` (subtracts the seat reserve at >= 640 px and the margin). */
export function handAvailablePx(bandPx: number): number {
  const reserve = bandPx >= SEAT_BESIDE_MIN_PX ? LOCAL_SEAT_RESERVE_PX : 0
  return bandPx - reserve - HAND_BAND_MARGIN_PX
}
