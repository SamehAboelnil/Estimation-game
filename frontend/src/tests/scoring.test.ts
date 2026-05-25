// Tests for the corrected Jawaker scoring formula (source: CLAUDE.md)
//
// Z multiplier: 1 if bid ≤ 7;  2 if bid ≥ 8
// Win (exact):  (10 + tricks_won) × Z  +  10×Z if sole winner
// Loss:        −(|diff| + 10) × Z     −  10×Z if sole loser
// Dash success: +23 flat;  Dash failure: −23 flat

import { describe, it, expect } from 'vitest'
import { calculateRoundScores, isSaaydeh, isGameOver } from '../lib/scoring'
import type { BidDisplayType } from '../lib/scoring'

// ── Single-player helpers ─────────────────────────────────────────────────
// With one player they are always the sole winner/loser, so the +10×Z bonus
// always applies.  Use these for testing the base formula + sole bonus together.

function score1(bid: BidDisplayType | null, tricksWon: number, prevScore = 0) {
  return calculateRoundScores([bid], [tricksWon], [prevScore], ['p0'])[0].pointsThisRound
}

function total1(bid: BidDisplayType | null, tricksWon: number, prevScore: number) {
  return calculateRoundScores([bid], [tricksWon], [prevScore], ['p0'])[0].runningTotal
}

// ── Multi-player helpers ───────────────────────────────────────────────────

function scores4(
  bids: (BidDisplayType | null)[],
  tricksWon: number[],
) {
  return calculateRoundScores(bids, tricksWon, [0, 0, 0, 0], ['p0', 'p1', 'p2', 'p3'])
    .map((r) => r.pointsThisRound)
}

// ─────────────────────────────────────────────────────────────────────────
// 1. Regular call — Z = 1 (bid ≤ 7)
// ─────────────────────────────────────────────────────────────────────────

describe('scoring — regular call bid ≤ 7 (Z=1)', () => {
  // Sole player wins: (10+4)×1 + 10×1 = 24
  it('exact bid — sole winner bonus included (1 player)', () => {
    expect(score1({ type: 'call', num: 4, suit: 1 }, 4)).toBe(24)
  })

  // No sole winner bonus when two players both win
  it('exact bid — no sole bonus when two players succeed', () => {
    const bids: BidDisplayType[] = [
      { type: 'call', num: 4, suit: 1 },
      { type: 'call', num: 3, suit: 1 },
      { type: 'pass' },
      { type: 'pass' },
    ]
    // p0 wins 4/4, p1 wins 3/3 — two winners, no sole bonus
    const pts = scores4(bids, [4, 3, 0, 0])
    expect(pts[0]).toBe((10 + 4) * 1)  // 14
    expect(pts[1]).toBe((10 + 3) * 1)  // 13
  })

  // Loss — sole loser penalty included (1 player)
  // -(|diff|+10)×1 - 10×1 = -(2+10) - 10 = -22
  it('over by 2 — sole loser penalty (1 player)', () => {
    expect(score1({ type: 'call', num: 4, suit: 1 }, 6)).toBe(-22)
  })

  it('under by 2 — sole loser penalty (1 player)', () => {
    expect(score1({ type: 'call', num: 4, suit: 1 }, 2)).toBe(-22)
  })

  it('won 0 — sole loser penalty (1 player)', () => {
    // -(4+10) - 10 = -24
    expect(score1({ type: 'call', num: 4, suit: 1 }, 0)).toBe(-24)
  })
})

// ─────────────────────────────────────────────────────────────────────────
// 2. High bid — Z = 2 (bid ≥ 8)
// ─────────────────────────────────────────────────────────────────────────

describe('scoring — high bid (bid ≥ 8, Z=2)', () => {
  // (10+8)×2 + 10×2 = 36 + 20 = 56
  it('bid 8, won 8 — sole winner', () => {
    expect(score1({ type: 'call', num: 8, suit: 1 }, 8)).toBe(56)
  })

  // -(|8-5|+10)×2 - 10×2 = -(13)×2 - 20 = -26 - 20 = -46
  it('bid 8, won 5 — sole loser', () => {
    expect(score1({ type: 'call', num: 8, suit: 1 }, 5)).toBe(-46)
  })

  it('bid 13, won 13 — sole winner', () => {
    // (10+13)×2 + 10×2 = 46 + 20 = 66
    expect(score1({ type: 'call', num: 13, suit: 1 }, 13)).toBe(66)
  })
})

// ─────────────────────────────────────────────────────────────────────────
// 3. Dash — flat ±23, not affected by Z or round multiplier
// ─────────────────────────────────────────────────────────────────────────

describe('scoring — dash', () => {
  it('dash made (0 tricks) → +23', () => {
    expect(score1({ type: 'dash' }, 0)).toBe(23)
  })

  it('dash broken (1 trick) → −23', () => {
    expect(score1({ type: 'dash' }, 1)).toBe(-23)
  })

  it('dash broken (5 tricks) → −23 (flat, not escalating)', () => {
    expect(score1({ type: 'dash' }, 5)).toBe(-23)
  })
})

// ─────────────────────────────────────────────────────────────────────────
// 4. Pass / waiting → always 0
// ─────────────────────────────────────────────────────────────────────────

describe('scoring — pass', () => {
  it('pass always zero', () => {
    expect(score1({ type: 'pass' }, 0)).toBe(0)
    expect(score1({ type: 'pass' }, 5)).toBe(0)
  })

  it('null bid always zero', () => {
    expect(score1(null, 3)).toBe(0)
  })
})

// ─────────────────────────────────────────────────────────────────────────
// 5. With bid — same formula as call
// ─────────────────────────────────────────────────────────────────────────

describe('scoring — with bid', () => {
  it('with bid, exact — same as call formula', () => {
    expect(score1({ type: 'with', num: 4, suit: 1, partnerId: '' }, 4)).toBe(24)
  })

  it('with bid, lost — same as call loss formula', () => {
    // -(2+10) - 10 = -22
    expect(score1({ type: 'with', num: 4, suit: 1, partnerId: '' }, 2)).toBe(-22)
  })
})

// ─────────────────────────────────────────────────────────────────────────
// 6. Without (solo) bid — same formula as call
// ─────────────────────────────────────────────────────────────────────────

describe('scoring — without (solo)', () => {
  it('without bid, exact', () => {
    expect(score1({ type: 'without', num: 4, suit: 1 }, 4)).toBe(24)
  })

  it('without bid, lost', () => {
    expect(score1({ type: 'without', num: 4, suit: 1 }, 2)).toBe(-22)
  })
})

// ─────────────────────────────────────────────────────────────────────────
// 7. Sole winner / loser detection in 4-player games
// ─────────────────────────────────────────────────────────────────────────

describe('scoring — sole winner/loser in 4-player game', () => {
  it('sole winner gets +10 bonus', () => {
    const bids: BidDisplayType[] = [
      { type: 'call', num: 5, suit: 1 },  // p0 wins
      { type: 'call', num: 4, suit: 1 },  // p1 loses (won 2)
      { type: 'call', num: 3, suit: 1 },  // p2 loses (won 0)
      { type: 'pass' },
    ]
    const pts = scores4(bids, [5, 2, 0, 0])
    // p0: sole winner → (10+5)×1 + 10×1 = 25
    expect(pts[0]).toBe(25)
  })

  it('sole loser gets −10 penalty', () => {
    const bids: BidDisplayType[] = [
      { type: 'call', num: 4, suit: 1 },  // p0 wins
      { type: 'call', num: 4, suit: 1 },  // p1 wins
      { type: 'call', num: 3, suit: 1 },  // p2 loses — sole loser
      { type: 'pass' },
    ]
    const pts = scores4(bids, [4, 4, 0, 0])
    // p2: sole loser → -(3+10)×1 - 10×1 = -23
    expect(pts[2]).toBe(-23)
  })
})

// ─────────────────────────────────────────────────────────────────────────
// 8. Saaydeh round multiplier
// ─────────────────────────────────────────────────────────────────────────

describe('scoring — saaydeh round multiplier', () => {
  it('multiplier=2 doubles call score', () => {
    // call(4, won=4) normally = (10+4)×1 = 14, sole winner +10 = 24
    // × 2 = 48
    const results = calculateRoundScores(
      [{ type: 'call', num: 4, suit: 1 }],
      [4], [0], ['p0'], 2
    )
    expect(results[0].pointsThisRound).toBe(48)
  })

  it('dash is NOT multiplied', () => {
    // Dash should remain ±23 regardless of roundMultiplier
    const results = calculateRoundScores(
      [{ type: 'dash' }],
      [0], [0], ['p0'], 2
    )
    expect(results[0].pointsThisRound).toBe(23)
  })
})

// ─────────────────────────────────────────────────────────────────────────
// 9. Running totals
// ─────────────────────────────────────────────────────────────────────────

describe('scoring — running totals', () => {
  it('accumulates across rounds', () => {
    // Round 1: call(4, won=4), sole winner → 24
    const r1 = total1({ type: 'call', num: 4, suit: 1 }, 4, 0)
    expect(r1).toBe(24)
    // Round 2: call(4, won=2), sole loser → -22; total = 24 - 22 = 2
    const r2 = total1({ type: 'call', num: 4, suit: 1 }, 2, 24)
    expect(r2).toBe(2)
  })
})

// ─────────────────────────────────────────────────────────────────────────
// 10. isSaaydeh
// ─────────────────────────────────────────────────────────────────────────

describe('isSaaydeh', () => {
  it('all non-dash fail → saaydeh', () => {
    const bids: BidDisplayType[] = [
      { type: 'call', num: 4, suit: 1 },
      { type: 'call', num: 4, suit: 1 },
      { type: 'call', num: 4, suit: 1 },
      { type: 'call', num: 4, suit: 1 },
    ]
    expect(isSaaydeh(bids, [3, 3, 3, 0])).toBe(true)
  })

  it('at least one succeeds → no saaydeh', () => {
    const bids: BidDisplayType[] = [
      { type: 'call', num: 4, suit: 1 },
      { type: 'call', num: 4, suit: 1 },
    ]
    expect(isSaaydeh(bids, [4, 3])).toBe(false)
  })

  it('all dash players ignored for saaydeh check', () => {
    const bids: BidDisplayType[] = [
      { type: 'dash' },
      { type: 'call', num: 4, suit: 1 },
    ]
    // Dash player is excluded; call player failed → saaydeh
    expect(isSaaydeh(bids, [0, 3])).toBe(true)
  })
})

// ─────────────────────────────────────────────────────────────────────────
// 11. Game over detection
// ─────────────────────────────────────────────────────────────────────────

describe('isGameOver', () => {
  it('game over when a player reaches 500', () => {
    // call(8, won=8) prev=460: Z=2, (10+8)×2=36, sole winner +10×2=20 → 56; total=516
    const results = calculateRoundScores(
      [{ type: 'call', num: 8, suit: 1 }],
      [8], [460], ['p0']
    )
    expect(results[0].runningTotal).toBeGreaterThanOrEqual(500)
    expect(isGameOver(results)).toBe(true)
  })

  it('game not over below 500', () => {
    // call(4, won=4) prev=450: sole winner → 24; total = 474
    const results = calculateRoundScores(
      [{ type: 'call', num: 4, suit: 1 }],
      [4], [450], ['p0']
    )
    expect(results[0].runningTotal).toBe(474)
    expect(isGameOver(results)).toBe(false)
  })
})
