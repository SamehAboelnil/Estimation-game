/** Base label of a bot seat. */
export const BOT_LABEL = 'Bot'

/** Distinct, stable label of a bot seat: the 1-based seat number (`Bot 2` for seat index 1). */
export function botName(seat: number): string {
  return `${BOT_LABEL} ${seat + 1}`
}
