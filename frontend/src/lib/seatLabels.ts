import type { SeatOccupant } from '../types/generated/SeatOccupant'

/** Base label of a bot seat. */
export const BOT_LABEL = 'Bot'

/** Distinct, stable label of a bot seat: the 1-based seat number (`Bot 2` for seat index 1). */
export function botName(seat: number): string {
  return `${BOT_LABEL} ${seat + 1}`
}

/** Name of the seat played by SamehTheBot (D45). */
export const SAMEH_LABEL = 'SamehTheBot'

/** Display name of one seat from the room snapshot; empty for an empty or missing seat. */
export function occupantName(o: SeatOccupant | undefined, seat: number): string {
  if (o === undefined || o === 'Empty') return ''
  if (o === 'Bot') return botName(seat)
  if (o === 'SamehTheBot') return SAMEH_LABEL
  return o.Human.username || `Player ${seat + 1}`
}
