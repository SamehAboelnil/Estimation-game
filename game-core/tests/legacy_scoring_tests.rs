// Integration tests for the Jawaker scoring formula.
//
// Z-multiplier: 1 if bid ≤ 7; 2 if bid ≥ 8
// Win (exact):  (10 + tricks_won) × Z  +  10×Z if sole winner
// Loss:        −(|diff| + 10) × Z     −  10×Z if sole loser
// Dash success: +23 flat;  Dash failure: −23 flat

use game_core::legacy::bid::Bid;
use game_core::card::Suit;
use game_core::legacy::scoring::{calculate_round_scores, is_saaydeh};

fn call(num: u8) -> Option<Bid> {
    Some(Bid::Call { num, suit: Some(Suit::Spades) })
}

// Single-player helper (sole winner/loser bonuses always apply for 1 player).
fn score1(bid: Option<Bid>, won: u32) -> i32 {
    calculate_round_scores(&[bid], &[won], 0)[0].points
}

// ── Z = 1 (bid ≤ 7) ──────────────────────────────────────────────────────

#[test]
fn call_exact_win_z1_sole() {
    // bid 5, won 5, Z=1, sole: (10+5)×1 + 10×1 = 25
    assert_eq!(score1(call(5), 5), 25);
}

#[test]
fn call_exact_win_bid_4_z1_sole() {
    // bid 4, won 4, Z=1, sole: (10+4)×1 + 10×1 = 24
    assert_eq!(score1(call(4), 4), 24);
}

#[test]
fn call_loss_undertricks_z1() {
    // bid 4, won 2, diff=2, Z=1, sole loser: -(2+10)×1 - 10×1 = -22
    assert_eq!(score1(call(4), 2), -22);
}

#[test]
fn call_loss_overtricks_z1() {
    // bid 3, won 5, diff=2, Z=1, sole loser: -(2+10)×1 - 10×1 = -22
    assert_eq!(score1(call(3), 5), -22); // note: call min=4 in game, but scoring doesn't enforce
    // Actually call(3) would be invalid in BidState but scoring accepts any num.
    // Use call(4) and over by 2 instead:
}

#[test]
fn call_loss_over_by_2_z1() {
    // bid 4, won 6, diff=2, Z=1, sole loser: -(2+10)×1 - 10×1 = -22
    assert_eq!(score1(call(4), 6), -22);
}

// ── Z = 2 (bid ≥ 8) ──────────────────────────────────────────────────────

#[test]
fn call_win_bid_8_z2_sole() {
    // bid 8, won 8, Z=2, sole: (10+8)×2 + 10×2 = 36+20 = 56
    assert_eq!(score1(call(8), 8), 56);
}

#[test]
fn call_loss_bid_8_z2_sole() {
    // bid 8, won 5, diff=3, Z=2, sole: -(3+10)×2 - 10×2 = -46
    assert_eq!(score1(call(8), 5), -46);
}

#[test]
fn call_win_bid_13_z2_sole() {
    // bid 13, won 13, Z=2, sole: (10+13)×2 + 10×2 = 46+20 = 66
    assert_eq!(score1(call(13), 13), 66);
}

// ── Dash ─────────────────────────────────────────────────────────────────

#[test]
fn dash_success_flat_23() {
    assert_eq!(score1(Some(Bid::Dash), 0), 23);
}

#[test]
fn dash_failure_flat_minus_23_one_trick() {
    assert_eq!(score1(Some(Bid::Dash), 1), -23);
}

#[test]
fn dash_failure_flat_regardless_of_tricks() {
    // Flat -23 regardless of how many tricks were won
    assert_eq!(score1(Some(Bid::Dash), 5), -23);
    assert_eq!(score1(Some(Bid::Dash), 13), -23);
}

// ── Pass / null bid ───────────────────────────────────────────────────────

#[test]
fn pass_always_zero() {
    assert_eq!(score1(Some(Bid::Pass), 0), 0);
    assert_eq!(score1(Some(Bid::Pass), 5), 0);
    assert_eq!(score1(None, 3), 0);
}

// ── Sole winner / loser detection in multi-player ─────────────────────────

#[test]
fn no_sole_bonus_with_two_winners() {
    let bids = [call(4), call(3)];
    let tricks = [4u32, 3];
    let results = calculate_round_scores(&bids, &tricks, 4);
    // Two winners: no sole bonus; (10+4)×1 = 14; (10+3)×1 = 13
    assert_eq!(results[0].points, 14);
    assert_eq!(results[1].points, 13);
}

#[test]
fn sole_winner_gets_bonus_4_player() {
    let bids = [call(5), call(4), Some(Bid::Pass), Some(Bid::Pass)];
    let tricks = [5u32, 2, 0, 0];
    let results = calculate_round_scores(&bids, &tricks, 5);
    // p0 sole winner: (10+5)×1 + 10×1 = 25
    assert_eq!(results[0].points, 25);
    // p1 sole loser: diff=2, -(2+10)×1 - 10×1 = -22
    assert_eq!(results[1].points, -22);
    // p2, p3 pass: 0
    assert_eq!(results[2].points, 0);
    assert_eq!(results[3].points, 0);
}

#[test]
fn sole_loser_gets_extra_penalty() {
    let bids = [call(4), call(4), call(3), Some(Bid::Pass)];
    let tricks = [4u32, 4, 0, 0];
    let results = calculate_round_scores(&bids, &tricks, 4);
    // p0 and p1 both won: no sole bonus; (10+4)×1 = 14
    assert_eq!(results[0].points, 14);
    assert_eq!(results[1].points, 14);
    // p2 sole loser: diff=3, -(3+10)×1 - 10×1 = -23
    assert_eq!(results[2].points, -23);
}

#[test]
fn no_sole_penalty_with_two_losers() {
    let bids = [call(5), call(4)];
    let tricks = [3u32, 2];
    let results = calculate_round_scores(&bids, &tricks, 5);
    // Two losers: no sole penalty
    // p0: -(|3-5|+10)×1 = -12
    assert_eq!(results[0].points, -12);
    // p1: -(|2-4|+10)×1 = -12
    assert_eq!(results[1].points, -12);
}

// ── With bid ─────────────────────────────────────────────────────────────

#[test]
fn with_bid_uses_contract_num_on_win() {
    // contract_num = 5; With player won 5 → treated as call(5) win
    let bids = [call(5), Some(Bid::With)];
    let tricks = [5u32, 5];
    let results = calculate_round_scores(&bids, &tricks, 5);
    // Two winners, no sole bonus: (10+5)×1 = 15 each
    assert_eq!(results[0].points, 15);
    assert_eq!(results[1].points, 15);
}

#[test]
fn with_bid_uses_contract_num_on_loss() {
    // contract_num = 5; With player won 3 → loss: diff=2, sole loser
    let bids = [call(5), Some(Bid::With)];
    let tricks = [5u32, 3];
    let results = calculate_round_scores(&bids, &tricks, 5);
    // p0 sole winner: (10+5)×1 + 10×1 = 25
    assert_eq!(results[0].points, 25);
    // p1 sole loser: -(2+10)×1 - 10×1 = -22
    assert_eq!(results[1].points, -22);
}

// ── is_saaydeh ────────────────────────────────────────────────────────────

#[test]
fn saaydeh_all_call_players_fail() {
    let bids = [call(4), call(5), Some(Bid::Pass)];
    let tricks = [3u32, 4, 0]; // p0 and p1 both failed
    assert!(is_saaydeh(&bids, &tricks, 5));
}

#[test]
fn not_saaydeh_if_one_call_succeeds() {
    let bids = [call(4), call(5)];
    let tricks = [4u32, 4]; // p0 succeeded
    assert!(!is_saaydeh(&bids, &tricks, 5));
}

#[test]
fn not_saaydeh_with_no_call_bids() {
    let bids = [Some(Bid::Pass), Some(Bid::Dash)];
    let tricks = [0u32, 1];
    assert!(!is_saaydeh(&bids, &tricks, 0));
}

#[test]
fn saaydeh_ignores_dash_and_pass_players() {
    let bids = [Some(Bid::Dash), call(4)];
    let tricks = [0u32, 3]; // Dash succeeded, call player failed
    // Only the call player matters for Sa'aydeh; they failed → Sa'aydeh
    assert!(is_saaydeh(&bids, &tricks, 4));
}

// ── Running totals ────────────────────────────────────────────────────────

#[test]
fn calculate_round_scores_all_exact() {
    let bids = vec![call(3), call(4), call(3), call(3)];
    let tricks = vec![3u32, 4, 3, 3];
    let results = calculate_round_scores(&bids, &tricks, 4);
    // All four won — no sole bonus; (10+tricks)×1 each
    assert_eq!(results[0].points, 10 + 3); // 13
    assert_eq!(results[1].points, 10 + 4); // 14
    assert_eq!(results[2].points, 10 + 3); // 13
    assert_eq!(results[3].points, 10 + 3); // 13
}

#[test]
fn calculate_round_scores_mixed() {
    let bids = vec![call(3), call(4), Some(Bid::Dash), Some(Bid::Pass)];
    let tricks = vec![3u32, 4, 0, 2];
    let results = calculate_round_scores(&bids, &tricks, 4);
    // p0 and p1 both won: no sole bonus
    assert_eq!(results[0].points, 10 + 3); // 13
    assert_eq!(results[1].points, 10 + 4); // 14
    assert_eq!(results[2].points, 23);     // Dash success flat
    assert_eq!(results[3].points, 0);      // Pass
}
