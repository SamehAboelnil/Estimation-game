// Jawaker Estimation scoring formula (source: CLAUDE.md § Corrected Jawaker rules)
//
// Bidding multiplier Z: 1 if bid ≤ 7 tricks; 2 if bid ≥ 8 tricks
//
// Win (tricks_won == bid exactly):
//   + (10 + tricks_won) × Z   always
//   + 10 × Z                  if sole winner (only one Call/With player succeeded)
//
// Loss (tricks_won ≠ bid):
//   − (|diff| + 10) × Z       always
//   − 10 × Z                  if sole loser (only one Call/With player failed)
//
// Dash success (won == 0): +23 flat (no multiplier)
// Dash failure (won  > 0): −23 flat
//
// Pass / no bid: 0 points

use crate::legacy::bid::Bid;
use serde::{Deserialize, Serialize};

/// Per-player score result for one round.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct PlayerScore {
    pub tricks_won: u32,
    pub points: i32,
}

/// Z-multiplier: 2 for bids of ≥ 8 tricks, 1 otherwise.
fn z_mult(bid_num: u8) -> i32 {
    if bid_num >= 8 { 2 } else { 1 }
}

/// Calculate scores for all players at the end of a round.
///
/// `contract_num` is the auction winner's bid number — used to resolve `With` bids.
/// The round multiplier (Sa'aydeh doubling) is applied externally in `game.rs`.
pub fn calculate_round_scores(
    bids: &[Option<Bid>],
    tricks_won: &[u32],
    contract_num: u8,
) -> Vec<PlayerScore> {
    let n = bids.len();
    debug_assert_eq!(tricks_won.len(), n, "bids and tricks_won must be the same length");

    // Effective bid number for each player.
    let nums: Vec<u8> = (0..n)
        .map(|i| match &bids[i] {
            Some(Bid::Call { num, .. }) => *num,
            Some(Bid::With) => contract_num,
            _ => 0,
        })
        .collect();

    // Which Call/With players won exactly.
    let won_exact: Vec<bool> = (0..n)
        .map(|i| {
            matches!(&bids[i], Some(Bid::Call { .. }) | Some(Bid::With))
                && tricks_won[i] == nums[i] as u32
        })
        .collect();

    // Which Call/With players failed.
    let failed: Vec<bool> = (0..n)
        .map(|i| {
            matches!(&bids[i], Some(Bid::Call { .. }) | Some(Bid::With))
                && tricks_won[i] != nums[i] as u32
        })
        .collect();

    let win_count = won_exact.iter().filter(|&&w| w).count();
    let lose_count = failed.iter().filter(|&&l| l).count();

    (0..n)
        .map(|i| {
            let points = match &bids[i] {
                None | Some(Bid::Pass) => 0,

                Some(Bid::Dash) => {
                    if tricks_won[i] == 0 { 23 } else { -23 }
                }

                Some(Bid::Call { .. }) | Some(Bid::With) => {
                    let num = nums[i];
                    let z = z_mult(num);
                    if won_exact[i] {
                        let base = (10 + tricks_won[i] as i32) * z;
                        let sole_bonus = if win_count == 1 { 10 * z } else { 0 };
                        base + sole_bonus
                    } else {
                        let diff = tricks_won[i].abs_diff(num as u32) as i32;
                        let base = -(diff + 10) * z;
                        let sole_penalty = if lose_count == 1 { -10 * z } else { 0 };
                        base + sole_penalty
                    }
                }
            };
            PlayerScore { tricks_won: tricks_won[i], points }
        })
        .collect()
}

/// Returns `true` if the round is Sa'aydeh — all Call/With bidders failed.
///
/// A round with no Call/With bids (all Pass/Dash) is **not** Sa'aydeh.
pub fn is_saaydeh(bids: &[Option<Bid>], tricks_won: &[u32], contract_num: u8) -> bool {
    let mut has_call = false;
    for (i, bid) in bids.iter().enumerate() {
        let num = match bid {
            Some(Bid::Call { num, .. }) => {
                has_call = true;
                *num
            }
            Some(Bid::With) => {
                has_call = true;
                contract_num
            }
            _ => continue,
        };
        if tricks_won[i] == num as u32 {
            return false; // at least one succeeded
        }
    }
    has_call
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::legacy::bid::Bid;
    use crate::card::Suit;

    fn call(num: u8) -> Option<Bid> {
        Some(Bid::Call { num, suit: Some(Suit::Spades) })
    }

    // Single-player helper: sole winner/loser bonuses always apply.
    fn score1(bid: Option<Bid>, won: u32) -> i32 {
        calculate_round_scores(&[bid], &[won], 0)[0].points
    }

    // ── Z = 1 (bid ≤ 7) ───────────────────────────────────────────────────

    #[test]
    fn call_win_z1_sole_winner() {
        // bid 4, won 4, Z=1, sole: (10+4)×1 + 10×1 = 24
        assert_eq!(score1(call(4), 4), 24);
    }

    #[test]
    fn call_loss_z1_sole_loser() {
        // bid 4, won 2, diff=2, Z=1, sole: -(2+10)×1 - 10×1 = -22
        assert_eq!(score1(call(4), 2), -22);
    }

    #[test]
    fn call_loss_overtrick_z1() {
        // bid 4, won 6, diff=2, Z=1, sole: -(2+10)×1 - 10×1 = -22
        assert_eq!(score1(call(4), 6), -22);
    }

    // ── Z = 2 (bid ≥ 8) ───────────────────────────────────────────────────

    #[test]
    fn call_win_z2_sole_winner() {
        // bid 8, won 8, Z=2, sole: (10+8)×2 + 10×2 = 36+20 = 56
        assert_eq!(score1(call(8), 8), 56);
    }

    #[test]
    fn call_loss_z2_sole_loser() {
        // bid 8, won 5, diff=3, Z=2, sole: -(3+10)×2 - 10×2 = -46
        assert_eq!(score1(call(8), 5), -46);
    }

    // ── Dash ──────────────────────────────────────────────────────────────

    #[test]
    fn dash_success_flat_23() {
        assert_eq!(score1(Some(Bid::Dash), 0), 23);
    }

    #[test]
    fn dash_failure_flat_minus_23() {
        assert_eq!(score1(Some(Bid::Dash), 1), -23);
        assert_eq!(score1(Some(Bid::Dash), 5), -23); // flat, not escalating
    }

    // ── Pass / null ───────────────────────────────────────────────────────

    #[test]
    fn pass_always_zero() {
        assert_eq!(score1(Some(Bid::Pass), 0), 0);
        assert_eq!(score1(Some(Bid::Pass), 5), 0);
        assert_eq!(score1(None, 3), 0);
    }

    // ── Sole winner / loser detection ─────────────────────────────────────

    #[test]
    fn no_sole_bonus_with_two_winners() {
        let bids = [call(4), call(4)];
        let tricks = [4u32, 4];
        let results = calculate_round_scores(&bids, &tricks, 4);
        // Two winners: no sole bonus; (10+4)×1 = 14 each
        assert_eq!(results[0].points, 14);
        assert_eq!(results[1].points, 14);
    }

    #[test]
    fn sole_winner_bonus_applied() {
        let bids = [call(5), call(4), Some(Bid::Pass), Some(Bid::Pass)];
        let tricks = [5u32, 3, 0, 0];
        let results = calculate_round_scores(&bids, &tricks, 5);
        // p0 sole winner: (10+5)×1 + 10×1 = 25
        assert_eq!(results[0].points, 25);
        // p1 sole loser: -(1+10)×1 - 10×1 = -21
        assert_eq!(results[1].points, -21);
    }

    #[test]
    fn no_sole_penalty_with_two_losers() {
        let bids = [call(5), call(4)];
        let tricks = [3u32, 2];
        let results = calculate_round_scores(&bids, &tricks, 5);
        // Two losers: no sole penalty
        // p0: -(|3-5|+10)×1 = -(2+10) = -12
        assert_eq!(results[0].points, -12);
        // p1: -(|2-4|+10)×1 = -(2+10) = -12
        assert_eq!(results[1].points, -12);
    }

    // ── With bid ─────────────────────────────────────────────────────────

    #[test]
    fn with_uses_contract_num() {
        // contract_num = 5; With player won 5 → same as call(5) win
        let bids = [call(5), Some(Bid::With)];
        let tricks = [5u32, 5]; // both won their bid
        let results = calculate_round_scores(&bids, &tricks, 5);
        // Two winners, no sole bonus: (10+5)×1 = 15 each
        assert_eq!(results[0].points, 15);
        assert_eq!(results[1].points, 15);
    }

    // ── is_saaydeh ───────────────────────────────────────────────────────

    #[test]
    fn saaydeh_all_call_players_fail() {
        let bids = [call(4), call(5), Some(Bid::Pass)];
        let tricks = [3u32, 4, 0];
        // p0 failed (3≠4), p1 failed (4≠5) → Sa'aydeh
        assert!(is_saaydeh(&bids, &tricks, 5));
    }

    #[test]
    fn not_saaydeh_if_one_succeeds() {
        let bids = [call(4), call(5)];
        let tricks = [4u32, 4];
        // p0 succeeded (4==4) → not Sa'aydeh
        assert!(!is_saaydeh(&bids, &tricks, 5));
    }

    #[test]
    fn not_saaydeh_if_no_call_bids() {
        let bids = [Some(Bid::Pass), Some(Bid::Dash)];
        let tricks = [0u32, 0];
        assert!(!is_saaydeh(&bids, &tricks, 0));
    }
}
