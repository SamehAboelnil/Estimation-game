// frontend/src/lib/scoring.ts
// Single source of truth for per-round score calculations in the UI.
// If the server ever returns scores that differ, the server value wins.
//
// Source: CLAUDE.md — Corrected Jawaker Estimation rules
//
// Bidding multiplier Z:  1 if bid ≤ 7;  2 if bid ≥ 8
//
// Win (tricks_won === bid):
//   (10 + tricks_won) × Z
//   + 10 × Z   if sole winner this round
//   + 10 × Z   if Risk declared
//
// Loss (tricks_won ≠ bid):
//   −(|diff| + 10) × Z
//   − 10 × Z   if sole loser this round
//   − 10 × Z   if Risk declared
//
// Dash success (won === 0):  +23  (flat, no multiplier)
// Dash failure (won  > 0):  −23
//
// With bidder uses the winner's number for win/loss evaluation.
// Sa'aydeh (all non-dash players fail) → no points this round; next round × 2.

export type BidDisplayType =
  | { type: 'dash' }
  | { type: 'pass' }
  | { type: 'call';    num: number; suit: number }
  | { type: 'with';    num: number; suit: number; partnerId: string }
  | { type: 'without'; num: number; suit: number }
  | { type: 'waiting' }

export interface RoundResult {
  playerId:       string
  bid:            BidDisplayType | null
  tricksWon:      number
  pointsThisRound: number
  runningTotal:   number
}

/**
 * Calculates per-player scores for one completed round.
 * Returns a RoundResult for each player in the same order as the input arrays.
 *
 * @param bids          - BidDisplay per player (same length as tricksWon)
 * @param tricksWon     - Tricks won per player
 * @param previousScores - Running totals before this round
 * @param playerIds     - Player identifiers (for the result objects)
 * @param roundMultiplier - Sa'aydeh doubling factor (1, 2, or 4)
 */
export function calculateRoundScores(
  bids: (BidDisplayType | null)[],
  tricksWon: number[],
  previousScores: number[],
  playerIds: string[],
  roundMultiplier = 1,
): RoundResult[] {
  const n = playerIds.length

  // ── Determine outcomes for non-dash bidders ──────────────────────────────
  const outcomes: (boolean | null)[] = bids.map((bid, i) => {
    if (!bid || bid.type === 'pass' || bid.type === 'waiting') return null
    if (bid.type === 'dash') return null   // handled separately
    const target = bid.num
    return tricksWon[i] === target
  })

  const wins   = outcomes.filter((o) => o === true).length
  const losses = outcomes.filter((o) => o === false).length

  const results: RoundResult[] = []

  for (let i = 0; i < n; i++) {
    const bid = bids[i]
    const won = tricksWon[i]
    let points = 0

    if (!bid || bid.type === 'waiting' || bid.type === 'pass') {
      points = 0

    } else if (bid.type === 'dash') {
      // Flat ±23, no Z multiplier, no sa'aydeh multiplier
      points = won === 0 ? 23 : -23

    } else {
      // Number bid (call / with / without)
      const num = bid.type === 'with' || bid.type === 'without' ? bid.num : bid.num
      const Z   = num >= 8 ? 2 : 1
      const won_exact = won === num

      if (won_exact) {
        points = (10 + won) * Z
        if (wins === 1) points += 10 * Z      // sole winner bonus
      } else {
        const diff = Math.abs(won - num)
        points = -(diff + 10) * Z
        if (losses === 1) points -= 10 * Z    // sole loser penalty
      }

      // Apply sa'aydeh round multiplier (dash is excluded per rules)
      points = points * roundMultiplier
    }

    results.push({
      playerId:       playerIds[i],
      bid,
      tricksWon:      won,
      pointsThisRound: points,
      runningTotal:   previousScores[i] + points,
    })
  }

  return results
}

/**
 * Returns true when all non-dash players failed to make their bid.
 * Used to trigger Sa'aydeh (next round × 2).
 */
export function isSaaydeh(
  bids: (BidDisplayType | null)[],
  tricksWon: number[],
): boolean {
  const nonDash = bids
    .map((b, i) => ({ b, i }))
    .filter(({ b }) => b && b.type !== 'dash' && b.type !== 'pass' && b.type !== 'waiting')

  if (nonDash.length === 0) return false
  return nonDash.every(({ b, i }) => {
    if (!b || b.type === 'dash' || b.type === 'pass' || b.type === 'waiting') return false
    return tricksWon[i] !== b.num
  })
}

/** Returns true when any player has reached or exceeded 500 points. */
export function isGameOver(results: RoundResult[]): boolean {
  return results.some((r) => r.runningTotal >= 500)
}
