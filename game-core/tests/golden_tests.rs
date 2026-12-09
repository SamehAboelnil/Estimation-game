//! Golden scoring fixtures: brief G1-G16 plus PM acceptance tests for D15, D16, D17, D18.
use game_core::{score_round, OverUnder, Risk, Role, RoundResult, ScoringInput, Seat};

use Role::{Caller as C, Dash as D, Estimator as E, With as W};

fn s(i: u8) -> Seat {
    Seat::new(i).expect("valid seat")
}

fn run(
    roles: [Role; 4],
    estimates: [u8; 4],
    tricks: [u8; 4],
    risk: Option<(u8, u8)>,
    multiplier: u8,
) -> RoundResult {
    assert_eq!(tricks.iter().sum::<u8>(), 13, "fixture tricks must sum to 13");
    score_round(&ScoringInput {
        round: 1,
        roles,
        estimates,
        tricks,
        risk: risk.map(|(seat, level)| Risk { seat: s(seat), level }),
        multiplier,
    })
}

fn totals(r: &RoundResult) -> Vec<i32> {
    r.players.iter().map(|p| p.total).collect()
}

#[test]
fn g1_worked_example_one() {
    let r = run([C, E, E, E], [5, 3, 2, 4], [5, 4, 1, 3], None, 1);
    assert_eq!(totals(&r), [35, -1, -1, -1]);
    assert_eq!(r.estimate_total, 14);
    assert_eq!(r.over_under, OverUnder::Over);
    assert!(!r.saaydeh);
    assert_eq!(r.next_multiplier, 1);
}

#[test]
fn g1b_doubled_and_quadrupled() {
    let r = run([C, E, E, E], [5, 3, 2, 4], [5, 4, 1, 3], None, 2);
    assert_eq!(totals(&r), [70, -2, -2, -2]);
    let r = run([C, E, E, E], [5, 3, 2, 4], [5, 4, 1, 3], None, 4);
    assert_eq!(totals(&r), [140, -4, -4, -4]);
}

#[test]
fn g2_worked_example_two_with() {
    let r = run([C, W, E, E], [6, 6, 0, 2], [6, 6, 1, 0], None, 1);
    assert_eq!(totals(&r), [26, 26, -1, -2]);
}

#[test]
fn g3_dash_under_made() {
    let r = run([D, C, E, E], [0, 5, 4, 3], [0, 5, 4, 4], None, 1);
    assert_eq!(totals(&r), [33, 25, 14, -11]);
    assert_eq!(r.over_under, OverUnder::Under);
}

#[test]
fn g4_dash_under_missed() {
    let r = run([D, C, E, E], [0, 5, 4, 3], [1, 5, 4, 3], None, 1);
    assert_eq!(totals(&r), [-33, 25, 14, 13]);
}

#[test]
fn g5_dash_over_made() {
    let r = run([D, C, E, E], [0, 6, 4, 4], [0, 6, 4, 3], None, 1);
    assert_eq!(totals(&r), [25, 26, 14, -11]);
    assert_eq!(r.over_under, OverUnder::Over);
}

#[test]
fn g6_dash_over_missed_and_sole_winner() {
    let r = run([D, C, E, E], [0, 6, 4, 4], [2, 6, 3, 2], None, 1);
    assert_eq!(totals(&r), [-25, 36, -1, -2]);
}

#[test]
fn g7_two_dashers_risk_two() {
    let r = run([D, C, D, E], [0, 5, 0, 4], [0, 5, 0, 8], Some((3, 2)), 1);
    assert_eq!(totals(&r), [33, 35, 33, -34]);
}

#[test]
fn g8_zero_estimate_made() {
    let r = run([E, C, E, E], [3, 5, 0, 4], [4, 5, 0, 4], None, 1);
    assert_eq!(totals(&r), [-11, 25, 10, 14]);
}

#[test]
fn g9_zero_estimate_missed() {
    let r = run([E, C, E, E], [3, 5, 0, 4], [2, 5, 2, 4], None, 1);
    assert_eq!(totals(&r), [-1, 25, -2, 14]);
}

#[test]
fn g10_risk_one_made() {
    let r = run([E, C, E, E], [1, 6, 4, 4], [1, 6, 4, 2], Some((0, 1)), 1);
    assert_eq!(totals(&r), [21, 26, 14, -12]);
}

#[test]
fn g11_risk_two_missed_sole_loser() {
    let r = run([E, C, E, E], [1, 4, 2, 1], [6, 4, 2, 1], Some((0, 2)), 1);
    assert_eq!(totals(&r), [-35, 24, 12, 11]);
}

#[test]
fn g12_risk_three_cap_with_sole_winner() {
    let r = run([W, C, W, W], [7, 7, 7, 7], [7, 3, 2, 1], Some((0, 3)), 1);
    assert_eq!(totals(&r), [67, -14, -15, -16]);
}

#[test]
fn g13_eight_plus_is_not_doubled() {
    let r = run([E, C, E, E], [0, 8, 2, 2], [1, 8, 2, 2], None, 1);
    assert_eq!(totals(&r), [-11, 28, 12, 12]);
}

#[test]
fn g14_saaydeh() {
    let r = run([E, C, E, E], [2, 5, 3, 2], [1, 6, 2, 4], None, 2);
    assert_eq!(totals(&r), [0, 0, 0, 0]);
    assert!(r.saaydeh);
    assert_eq!(r.next_multiplier, 4);
}

#[test]
fn g15_saaydeh_zeroes_a_made_dash() {
    let r = run([D, C, E, E], [0, 5, 3, 2], [0, 6, 4, 3], Some((3, 1)), 1);
    assert_eq!(totals(&r), [0, 0, 0, 0]);
    assert!(r.saaydeh);
    assert_eq!(r.next_multiplier, 2);
    assert!(r.players.iter().all(|p| p.dash == 0 && p.base == 0 && p.risk == 0));
}

#[test]
fn g16_color_round_tie_caller_and_with() {
    // Round 15, opener S2: S2 3, S3 4, S0 4, S1 1 -> caller S3, S0 With.
    let r = run([W, E, E, C], [4, 1, 3, 4], [4, 2, 3, 4], None, 1);
    assert_eq!(totals(&r), [24, -11, 13, 24]);
}

#[test]
fn d15_a_color_round_caller_and_with_score_like_normal_rounds() {
    // R14 No Trump, opener S1: s1=5 s2=5 s3=2 s0=2 (14 Over).
    let r = run([E, C, W, E], [2, 5, 5, 2], [2, 5, 4, 2], None, 1);
    assert_eq!(totals(&r), [12, 25, -21, 12]);
    assert_eq!(r.over_under, OverUnder::Over);
}

#[test]
fn d15_b_all_zero_color_round_has_no_caller_or_with() {
    // R15 spades preset, all estimate 0 (total 0 Under), last estimator s0 Risk level 3.
    let r = run([E, E, E, E], [0, 0, 0, 0], [4, 0, 5, 4], Some((0, 3)), 1);
    assert_eq!(totals(&r), [-34, 20, -5, -4]);
    assert_eq!(r.over_under, OverUnder::Under);
    assert!(r.players.iter().all(|p| p.call_bonus == 0));
}

#[test]
fn d16_multiplier_two_round_after_void() {
    // Round 6 (x2): caller s1 4; s2 3, s3 3, s0 2 (12 Under); tricks s1=4 s2=3 s3=3 s0=3.
    let r = run([E, C, E, E], [2, 4, 3, 3], [3, 4, 3, 3], None, 2);
    assert_eq!(totals(&r), [-22, 48, 26, 26]);
    assert_eq!(r.next_multiplier, 1);
}

// D17 (corrected: D6 Risk applies). s0 is the last estimator and the total is 11
// (|11 - 13| = 2), so D6 gives Risk level 1: +10 more -> +35.
#[test]
fn d17_two_dashers_then_caller_and_estimator() {
    let r = run([E, D, D, C], [5, 0, 0, 6], [5, 0, 1, 7], Some((0, 1)), 1);
    assert_eq!(totals(&r), [35, 33, -33, -21]);
    assert_eq!(r.over_under, OverUnder::Under);
}

// D18 (corrected: D6 Risk applies). The total is 8 (|8 - 13| = 5), so D6 gives s2
// (last estimator) Risk level 2: -20 more -> -31.
#[test]
fn d18_sole_winner_and_sole_loser_with_two_non_dash() {
    let r = run([D, C, E, D], [0, 5, 3, 0], [0, 5, 4, 4], Some((2, 2)), 1);
    assert_eq!(totals(&r), [33, 35, -31, -33]);
    assert_eq!(r.over_under, OverUnder::Under);
}
