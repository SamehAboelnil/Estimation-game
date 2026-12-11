//! Tests for the Expert bot: evaluation, Dash, auction, confirm (M2-T1).
use game_core::ai::decide;
use game_core::ai::eval::{best_trump, dash_viable, evaluate_hand};
use game_core::{
    Action, Call, Card, CompletedTrick, Game, GameConfig, Phase, PlayedCard, PlayerView, Rank, Role, Seat,
    SeatInfo, Suit, Trump,
};
use rand::SeedableRng;
use rand_chacha::ChaCha20Rng;

fn s(i: u8) -> Seat {
    Seat::new(i).expect("seat")
}

/// Parses "SA HK D10 C2" style cards.
fn cards(spec: &str) -> Vec<Card> {
    spec.split_whitespace()
        .map(|t| {
            let suit = match &t[..1] {
                "S" => Suit::Spades,
                "H" => Suit::Hearts,
                "D" => Suit::Diamonds,
                _ => Suit::Clubs,
            };
            let rank = match &t[1..] {
                "2" => Rank::Two,
                "3" => Rank::Three,
                "4" => Rank::Four,
                "5" => Rank::Five,
                "6" => Rank::Six,
                "7" => Rank::Seven,
                "8" => Rank::Eight,
                "9" => Rank::Nine,
                "10" => Rank::Ten,
                "J" => Rank::Jack,
                "Q" => Rank::Queen,
                "K" => Rank::King,
                _ => Rank::Ace,
            };
            Card::new(suit, rank)
        })
        .collect()
}

/// A game in round 1 where seat 1 (the opener) holds `h1`; the other cards are split among the rest.
fn game_with(h1: &str) -> Game {
    let mine = cards(h1);
    assert_eq!(mine.len(), 13);
    let mut rest = Vec::new();
    for su in [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs] {
        for r in [
            Rank::Two, Rank::Three, Rank::Four, Rank::Five, Rank::Six, Rank::Seven, Rank::Eight,
            Rank::Nine, Rank::Ten, Rank::Jack, Rank::Queen, Rank::King, Rank::Ace,
        ] {
            let c = Card::new(su, r);
            if !mine.contains(&c) {
                rest.push(c);
            }
        }
    }
    let mut chunks = rest.chunks(13).map(<[Card]>::to_vec);
    let (a, b, c) = (
        chunks.next().expect("c"),
        chunks.next().expect("c"),
        chunks.next().expect("c"),
    );
    Game::with_deal(GameConfig::default(), [a, mine, b, c]).expect("deal")
}

fn go(g: &mut Game, who: u8, a: Action) {
    g.apply(s(who), a).expect("action");
}

fn rng() -> ChaCha20Rng {
    ChaCha20Rng::seed_from_u64(7)
}

const STRONG: &str = "SA SK SQ HA HK DA DK CA CK C2 C3 D2 H2";
const FOUR_ACES: &str = "SA HA DA CA S2 S3 H2 H3 D2 D3 C2 C3 S4";
const WEAK: &str = "S2 S3 S4 S5 H2 H3 H4 H5 D2 D3 D4 C2 C3";

// ── eval ──────────────────────────────────────────────────────────────


const HAND_A: &str = "H2 H3 H4 H5 H6 H7 H8 HA HK S2 S3 S4 S5";
const HAND_B: &str = "SA SK S9 S8 S7 S6 S5 HA HK DA D2 D3 D4";
const HAND_C: &str = "H2 H3 H4 H5 H6 HA HK S2 S3 S4 S5 D2 C2";
const HAND_D: &str = "HA S2 S3 S4 S5 S6 S7 S8 S9 S10 SJ SQ SK";

#[test]
fn eval_long_trump_hands_a_to_d() {
    let p = |h: &str, t: Option<Suit>| evaluate_hand(&cards(h), t).trick_potential;
    assert_eq!(p(HAND_A, Some(Suit::Hearts)), 9); // 2 + 5 + 2, cap n = 9
    assert_eq!(p(HAND_A, None), 2);
    assert_eq!(p(HAND_B, Some(Suit::Spades)), 9);
    assert_eq!(p(HAND_B, Some(Suit::Hearts)), 5);
    assert_eq!(p(HAND_C, Some(Suit::Hearts)), 5);
    assert_eq!(p(HAND_D, Some(Suit::Hearts)), 2); // n cap pinned
}
#[test]
fn eval_ace_counts_one() {
    let e = evaluate_hand(&cards("SA S2 H2 H3 D2 D3 C2 C3 C4 C5 C6 C7 C8"), None);
    assert_eq!(e.trick_potential, 1);
}

#[test]
fn eval_ace_king_same_suit_counts_two() {
    let e = evaluate_hand(&cards("SA SK H2 H3 D2 D3 C2 C3 C4 C5 C6 C7 C8"), None);
    assert_eq!(e.trick_potential, 2);
}

#[test]
fn eval_lone_king_needs_three_cards() {
    let three = evaluate_hand(&cards("SK S2 S3 H2 H3 D2 D3 C2 C3 C4 C5 C6 C7"), None);
    assert_eq!(three.trick_potential, 1);
    let two = evaluate_hand(&cards("SK S2 H2 H3 H4 D2 D3 D4 C2 C3 C4 C5 C6"), None);
    assert_eq!(two.trick_potential, 0);
}

#[test]
fn eval_void_suits_with_trumps_add_min() {
    // Voids in D and C, 7 hearts trumps and 6 spades: min(2, 7) = 2.
    let hand = cards("H2 H3 H4 H5 H6 H7 H8 S2 S3 S4 S5 S6 S7");
    let e = evaluate_hand(&hand, Some(Suit::Hearts));
    assert_eq!(e.void_suits, vec![Suit::Diamonds, Suit::Clubs]);
    assert_eq!(e.trick_potential, 2);
    // One trump, two voids: min(2, 1) = 1, plus the spade ace.
    let hand = cards("H2 S2 S3 S4 S5 S6 S7 S8 S9 S10 SJ SQ SA");
    let e = evaluate_hand(&hand, Some(Suit::Hearts));
    // voids D, C; trumps = 1 -> +1; ace of spades +1
    assert_eq!(e.trick_potential, 2);
    assert_eq!(e.singleton_suits, vec![Suit::Hearts]);
}

#[test]
fn eval_no_trump_adds_no_void_tricks() {
    let hand = cards("H2 H3 H4 H5 H6 H7 H8 S2 S3 S4 S5 S6 S7");
    assert_eq!(evaluate_hand(&hand, None).trick_potential, 0);
}

#[test]
fn eval_high_trumps_counts_a_k_q() {
    let e = evaluate_hand(&cards(STRONG), Some(Suit::Spades));
    assert_eq!(e.high_trumps, 3);
}

#[test]
fn best_trump_prefers_stronger_on_equal_potential() {
    // Four aces, no voids: every trump yields 4; NoTrump is the strongest.
    let (t, p) = best_trump(&cards(FOUR_ACES));
    assert_eq!((t, p), (Trump::NoTrump, 4));
}

#[test]
fn best_trump_picks_higher_potential() {
    // Void in two suits, long hearts: hearts/spades trump beats No Trump.
    let hand = cards("H2 H3 H4 H5 H6 H7 H8 H9 S2 S3 S4 S5 S6");
    let (t, p) = best_trump(&hand);
    assert!(p >= 2);
    assert_ne!(t, Trump::NoTrump);
}

#[test]
fn dash_viable_rules() {
    assert!(dash_viable(&cards(WEAK)));
    assert!(!dash_viable(&cards("SA S2 S3 S4 H2 H3 H4 H5 D2 D3 D4 C2 C3")));
    assert!(!dash_viable(&cards("SK S2 S3 S4 H2 H3 H4 H5 D2 D3 D4 C2 C3")));
    assert!(!dash_viable(&cards("S2 S3 S4 S5 S6 H2 H3 H4 D2 D3 D4 C2 C3")));
}

// ── dash ──────────────────────────────────────────────────────────────

#[test]
fn weak_hand_dashes_and_ace_hand_continues() {
    let g = game_with(WEAK);
    let a = decide(&g.view(s(1)), &mut rng());
    assert_eq!(a, Some(Action::DashDecision { dash: true }));
    let g = game_with("SA S2 S3 S4 H2 H3 H4 H5 D2 D3 D4 C2 C3");
    let a = decide(&g.view(s(1)), &mut rng());
    assert_eq!(a, Some(Action::DashDecision { dash: false }));
}

#[test]
fn never_dashes_when_cap_makes_it_illegal() {
    // Seats 1 and 2 dash; D17 ends the Dash phase, seat 3 is already in the auction.
    let mut g = game_with(WEAK);
    go(&mut g, 1, Action::DashDecision { dash: true });
    go(&mut g, 2, Action::DashDecision { dash: true });
    let v = g.view(s(3));
    assert!(matches!(v.phase, Phase::Auction { .. }));
    let a = decide(&v, &mut rng()).expect("action");
    assert!(!matches!(a, Action::DashDecision { .. }));
    // And a forged view with the Dash action removed never yields a dash.
    let mut v = game_with(WEAK).view(s(1));
    v.legal_actions.retain(|a| *a == Action::DashDecision { dash: false });
    assert_eq!(super_decide_release(&v), Action::DashDecision { dash: false });
}

/// `decide` on a view whose phase is Dash but where Dash is not legal (bot must still pick a legal action).
fn super_decide_release(v: &PlayerView) -> Action {
    // The strategy wants Dash here; `bid::dash` falls back to Continue because Dash is not legal.
    decide(v, &mut rng()).expect("action")
}

// ── auction ───────────────────────────────────────────────────────────

fn to_auction(h1: &str) -> Game {
    let mut g = game_with(h1);
    for t in [1, 2, 3, 0] {
        go(&mut g, t, Action::DashDecision { dash: false });
    }
    g
}

#[test]
fn strong_hand_opens_at_its_potential() {
    let g = to_auction(STRONG);
    let (t, p) = best_trump(&g.view(s(1)).hand);
    assert!(p >= 4);
    let a = decide(&g.view(s(1)), &mut rng());
    assert_eq!(a, Some(Action::Call { call: Call { num: p, trump: t } }));
}


#[test]
fn long_spade_hand_opens_nine_spades() {
    let g = to_auction(HAND_B);
    assert_eq!(best_trump(&g.view(s(1)).hand), (Trump::Spades, 9));
    let a = decide(&g.view(s(1)), &mut rng());
    assert_eq!(a, Some(Action::Call { call: Call { num: 9, trump: Trump::Spades } }));
}
#[test]
fn potential_three_passes() {
    let g = to_auction("SA HA DA S2 S3 H2 H3 D2 D3 C2 C3 C4 S4");
    assert_eq!(best_trump(&g.view(s(1)).hand).1, 3);
    assert_eq!(decide(&g.view(s(1)), &mut rng()), Some(Action::Pass));
}

#[test]
fn cannot_beat_high_call_passes() {
    let mut g = to_auction(STRONG);
    go(&mut g, 1, Action::Call { call: Call { num: 13, trump: Trump::NoTrump } });
    for seat in [2, 3] {
        let v = g.view(s(seat));
        assert_eq!(decide(&v, &mut rng()), Some(Action::Pass));
        go(&mut g, seat, Action::Pass);
    }
}

// ── confirm ───────────────────────────────────────────────────────────

fn to_confirm(h1: &str, num: u8) -> Game {
    let mut g = to_auction(h1);
    go(&mut g, 1, Action::Call { call: Call { num, trump: Trump::NoTrump } });
    for t in [2, 3, 0] {
        go(&mut g, t, Action::Pass);
    }
    assert!(matches!(g.phase(), Phase::Confirm { .. }));
    g
}

#[test]
fn confirm_raises_about_twenty_percent_on_strong_hand() {
    let g = to_confirm(STRONG, 4);
    let v = g.view(s(1));
    let mut r = ChaCha20Rng::seed_from_u64(42);
    let raises = (0..200)
        .filter(|_| match decide(&v, &mut r) {
            Some(Action::Raise { num }) => {
                assert_eq!(num, 5);
                true
            }
            Some(Action::Confirm) => false,
            other => panic!("unexpected {other:?}"),
        })
        .count();
    assert!((28..=52).contains(&raises), "raises = {raises}");
}

#[test]
fn confirm_never_raises_when_potential_equals_n() {
    let g = to_confirm(FOUR_ACES, 4);
    let v = g.view(s(1));
    let mut r = ChaCha20Rng::seed_from_u64(1);
    for _ in 0..200 {
        assert_eq!(decide(&v, &mut r), Some(Action::Confirm));
    }
}

#[test]
fn confirm_at_thirteen_only_confirms() {
    let g = to_confirm(STRONG, 13);
    let v = g.view(s(1));
    let mut r = ChaCha20Rng::seed_from_u64(3);
    for _ in 0..50 {
        assert_eq!(decide(&v, &mut r), Some(Action::Confirm));
    }
}

#[test]
fn confirm_draws_every_time_regardless_of_hand() {
    // Same seed, different hands: the RNG stream advances identically.
    use rand::RngCore;
    let (mut a, mut b) = (ChaCha20Rng::seed_from_u64(9), ChaCha20Rng::seed_from_u64(9));
    decide(&to_confirm(STRONG, 4).view(s(1)), &mut a);
    decide(&to_confirm(FOUR_ACES, 4).view(s(1)), &mut b);
    assert_eq!(a.next_u64(), b.next_u64());
}

// ── decide ────────────────────────────────────────────────────────────

#[test]
fn decide_none_on_round_over_and_non_turn() {
    let mut g = game_with(WEAK);
    // Not seat 3's turn.
    assert_eq!(decide(&g.view(s(3)), &mut rng()), None);
    while let Some(seat) = g.to_act() {
        let a = g.safe_action(seat).expect("safe");
        g.apply(seat, a).expect("apply");
    }
    let v = g.view(s(0));
    assert_eq!(v.phase, Phase::RoundOver);
    assert_eq!(decide(&v, &mut rng()), None);
}

// ── estimation (M2-T2) ────────────────────────────────────────────────

/// Hands with `hand` at index `at`; the remaining cards are split among the other seats.
fn deal_at(at: usize, hand: &str) -> [Vec<Card>; 4] {
    let mine = cards(hand);
    assert_eq!(mine.len(), 13);
    let mut rest = Vec::new();
    for su in [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs] {
        for r in [
            Rank::Two, Rank::Three, Rank::Four, Rank::Five, Rank::Six, Rank::Seven, Rank::Eight,
            Rank::Nine, Rank::Ten, Rank::Jack, Rank::Queen, Rank::King, Rank::Ace,
        ] {
            let c = Card::new(su, r);
            if !mine.contains(&c) {
                rest.push(c);
            }
        }
    }
    let mut chunks = rest.chunks(13).map(<[Card]>::to_vec);
    let mut out: [Vec<Card>; 4] = Default::default();
    for (i, slot) in out.iter_mut().enumerate() {
        *slot = if i == at { mine.clone() } else { chunks.next().expect("chunk") };
    }
    out
}

/// Round 1: seat 1 calls `num` No Trump and confirms; seats before `until` estimate via `ests`.
/// `hand` is dealt to seat 2. Returns the game with the next estimator to act.
fn to_estimation(hand: &str, num: u8, ests: &[u8]) -> Game {
    let mut g = Game::with_deal(GameConfig::default(), deal_at(2, hand)).expect("deal");
    for t in [1, 2, 3, 0] {
        go(&mut g, t, Action::DashDecision { dash: false });
    }
    go(&mut g, 1, Action::Call { call: Call { num, trump: Trump::NoTrump } });
    for t in [2, 3, 0] {
        go(&mut g, t, Action::Pass);
    }
    go(&mut g, 1, Action::Confirm);
    for (i, e) in ests.iter().enumerate() {
        let seat = [2, 3, 0][i];
        go(&mut g, seat, Action::Estimate { num: *e, super_trump: None });
    }
    g
}

fn est(num: u8) -> Action {
    Action::Estimate { num, super_trump: None }
}

#[test]
fn estimate_capped_at_callers_number() {
    // STRONG has potential 8 in No Trump, but the caller called 4.
    let g = to_estimation(STRONG, 4, &[]);
    let v = g.view(s(2));
    assert_eq!(evaluate_hand(&v.hand, None).trick_potential, 8);
    assert_eq!(decide(&v, &mut rng()), Some(est(4)));
}

#[test]
fn estimate_matches_potential_when_below_cap() {
    let g = to_estimation(FOUR_ACES, 8, &[]);
    assert_eq!(decide(&g.view(s(2)), &mut rng()), Some(est(4)));
}

#[test]
fn estimate_zero_for_potential_zero_hand() {
    let g = to_estimation(WEAK, 5, &[]);
    assert_eq!(decide(&g.view(s(2)), &mut rng()), Some(est(0)));
}

#[test]
fn last_estimator_never_makes_thirteen_and_takes_nearer_neighbour() {
    // Caller 4, seats 2 and 3 estimate 4 each (total 12); seat 0 (potential 4 => wants 4 -> 16?) .
    // Use a potential-1 hand for seat 0: total 12 + 1 = 13 is illegal.
    let mut g = Game::with_deal(GameConfig::default(), deal_at(0, "SA S2 S3 H2 H3 D2 D3 C2 C3 C4 C5 C6 C7"))
        .expect("deal");
    for t in [1, 2, 3, 0] {
        go(&mut g, t, Action::DashDecision { dash: false });
    }
    go(&mut g, 1, Action::Call { call: Call { num: 4, trump: Trump::NoTrump } });
    for t in [2, 3, 0] {
        go(&mut g, t, Action::Pass);
    }
    go(&mut g, 1, Action::Confirm);
    go(&mut g, 2, est(4));
    go(&mut g, 3, est(4));
    let v = g.view(s(0));
    assert_eq!(evaluate_hand(&v.hand, None).trick_potential, 1);
    assert!(!v.legal_actions.contains(&est(1)));
    // 0 and 2 are equally near; ties go to the lower number.
    assert_eq!(decide(&v, &mut rng()), Some(est(0)));
}

#[test]
fn final_round_losing_bumps_target_by_one() {
    let g = to_estimation(FOUR_ACES, 8, &[]);
    let mut v = g.view(s(2));
    assert_eq!(decide(&v, &mut rng()), Some(est(4)));
    v.round = v.total_rounds;
    for si in &mut v.seats {
        si.score = if si.seat == v.seat { -10 } else { 20 };
    }
    assert_eq!(decide(&v, &mut rng()), Some(est(5)));
    // Leading: no bump.
    for si in &mut v.seats {
        si.score = if si.seat == v.seat { 50 } else { 20 };
    }
    assert_eq!(decide(&v, &mut rng()), Some(est(4)));
}

/// A color-round view (round `round`) for the opener, who holds `hand`.
fn color_view(round: u8, hand: &str) -> PlayerView {
    let mut g = Game::new(GameConfig::default(), [3; 32]);
    loop {
        while let Some(seat) = g.to_act() {
            let a = g.safe_action(seat).expect("safe");
            g.apply(seat, a).expect("apply");
        }
        if g.round() == round - 1 {
            break;
        }
        g.start_round([g.round(); 32]).expect("next");
    }
    let mut probe = g.clone();
    probe.start_round_with_deal(deal_at(0, hand)).expect("probe");
    let opener = probe.to_act().expect("opener");
    g.start_round_with_deal(deal_at(opener.index(), hand)).expect("deal");
    assert_eq!(g.round(), round);
    g.view(opener)
}

#[test]
fn color_round_strong_in_preset_never_renames() {
    // Round 14 preset is No Trump; STRONG is 8 in NT, so no Super Call.
    let v = color_view(14, STRONG);
    assert_eq!(decide(&v, &mut rng()), Some(est(8)));
    // Round 15 preset is Spades.
    let v = color_view(15, STRONG);
    assert!(matches!(decide(&v, &mut rng()), Some(Action::Estimate { super_trump: None, .. })));
}

#[test]
fn super_call_positive_long_hearts_in_no_trump_round() {
    let v = color_view(14, HAND_A);
    assert_eq!(
        decide(&v, &mut rng()),
        Some(Action::Estimate { num: 9, super_trump: Some(Trump::Hearts) })
    );
}

#[test]
fn super_call_never_below_eight() {
    // Hand C: best_trump is (Hearts, 5), under 8 tricks, so no Super Call.
    let hand = HAND_C;
    let v = color_view(14, hand);
    let (t, p) = best_trump(&v.hand);
    assert!(p < 8, "{t:?} {p}");
    match decide(&v, &mut rng()) {
        Some(Action::Estimate { super_trump: None, .. }) => {}
        other => panic!("unexpected {other:?}"),
    }
}

#[test]
fn color_round_estimates_are_always_legal() {
    for round in 14..=18 {
        for hand in [STRONG, WEAK, FOUR_ACES] {
            let v = color_view(round, hand);
            let a = decide(&v, &mut rng()).expect("action");
            assert!(v.legal_actions.contains(&a));
        }
    }
}

// ── card play (M2-T3) ─────────────────────────────────────────────────

fn one(spec: &str) -> Card {
    cards(spec)[0]
}

fn parse_trick(spec: &str) -> Vec<PlayedCard> {
    spec.split_whitespace()
        .map(|t| {
            let (sn, c) = t.split_once(':').expect("seat:card");
            PlayedCard { seat: s(sn.parse().expect("n")), card: one(c) }
        })
        .collect()
}

/// Seat 0's playing view. `trick` is "seat:card" tokens, e.g. "1:H5 2:HK".
fn play_view(
    hand: &str,
    trump: Trump,
    trick: &str,
    round_tricks: Vec<CompletedTrick>,
    estimate: u8,
    tricks: u8,
    dash: bool,
) -> PlayerView {
    let hand = cards(hand);
    let cur = parse_trick(trick);
    let led = cur.first().map(|p| p.card.suit);
    let has_led = led.is_some_and(|l| hand.iter().any(|c| c.suit == l));
    let legal_actions = hand
        .iter()
        .filter(|c| !has_led || Some(c.suit) == led)
        .map(|&card| Action::Play { card })
        .collect();
    let seats = (0..4u8)
        .map(|i| SeatInfo {
            seat: s(i),
            card_count: 5,
            dash: Some(i == 0 && dash),
            last_call: None,
            passed: false,
            estimate: if i == 0 && !dash { Some(estimate) } else { None },
            super_trump: None,
            role: if i == 0 && dash { Some(Role::Dash) } else { Some(Role::Estimator) },
            tricks: if i == 0 { tricks } else { 0 },
            score: 0,
            avoid: false,
            standing: None,
        })
        .collect();
    PlayerView {
        seat: s(0),
        round: 1,
        total_rounds: 18,
        color_round: false,
        phase: Phase::Playing { turn: s(0) },
        opener: s(0),
        high_call: None,
        high_seat: None,
        caller: Some(s(0)),
        trump: Some(trump),
        preset_trump: None,
        hand,
        seats,
        estimate_total: Some(10),
        over_under: None,
        risk: None,
        multiplier: 1,
        current_trick: cur,
        last_trick: round_tricks.last().cloned(),
        round_tricks,
        legal_actions,
        last_result: None,
        final_result: None,
        deal_commitment: None,
    }
}

fn played(v: &PlayerView) -> Card {
    match decide(v, &mut rng()) {
        Some(Action::Play { card }) => card,
        other => panic!("unexpected {other:?}"),
    }
}

fn trick_of(leader: u8, spec: &str, winner: u8) -> CompletedTrick {
    CompletedTrick { leader: s(leader), cards: parse_trick(spec), winner: s(winner) }
}

#[test]
fn play_single_legal_card_and_follow_suit() {
    let v = play_view("H2 S3 SK", Trump::Spades, "1:H5", vec![], 3, 0, false);
    assert_eq!(played(&v), one("H2"));
    let v = play_view("H2 HA S3 SK", Trump::Spades, "1:H5", vec![], 3, 0, false);
    assert_eq!(played(&v).suit, Suit::Hearts);
}

#[test]
fn dasher_never_trumps_in_and_dumps_highest_loser() {
    // Void in hearts; trump spades; non-trump off-suit cards never win: dump the highest (C9).
    let v = play_view("S2 C9 D4 D3", Trump::Spades, "1:HK", vec![], 0, 0, true);
    assert_eq!(played(&v), one("C9"));
    // Following suit: highest card below the current winner.
    let v = play_view("H3 H9 HQ", Trump::Spades, "1:HJ", vec![], 0, 0, true);
    assert_eq!(played(&v), one("H9"));
}

#[test]
fn dasher_plays_lowest_when_every_card_wins() {
    let v = play_view("HQ HK HA", Trump::Spades, "1:H5", vec![], 0, 0, true);
    assert_eq!(played(&v), one("HQ"));
}

#[test]
fn target_met_plays_lowest_non_trump() {
    let v = play_view("S2 C9 D4 DK", Trump::Spades, "1:HK", vec![], 3, 3, false);
    assert_eq!(played(&v), one("D4"));
    let v = play_view("S5 S2", Trump::Spades, "1:HK", vec![], 3, 3, false);
    assert_eq!(played(&v), one("S2"));
}

#[test]
fn lead_master_trump_then_master_side_card_then_highest() {
    // Spade ace is master trump.
    let v = play_view("SA S3 HK D5", Trump::Spades, "", vec![], 3, 0, false);
    assert_eq!(played(&v), one("SA"));
    // SK is not master while the ace is unseen; no master side card either: highest card.
    let v = play_view("SK S3 HK D5", Trump::Spades, "", vec![], 3, 0, false);
    assert_eq!(played(&v), one("SK"));
    // Once the spade ace has been played, SK is master trump (beats the master side card HA).
    let t = trick_of(1, "1:SA 2:S2 3:S4 0:S5", 1);
    let v = play_view("SK HA D3", Trump::Spades, "", vec![t], 3, 0, false);
    assert_eq!(played(&v), one("SK"));
    // Master side card beats a higher non-master: HA master, DK is not (DA unseen).
    let v = play_view("HA DK C3", Trump::Spades, "", vec![], 3, 0, false);
    assert_eq!(played(&v), one("HA"));
    // Master side card chosen over a higher-ranked non-master card.
    let v = play_view("HK DQ C3", Trump::Spades, "", vec![trick_of(1, "1:HA 2:H2 3:H3 0:H4", 1)], 3, 0, false);
    assert_eq!(played(&v), one("HK"));
    // No master at all: highest card.
    let v = play_view("HQ DK C3", Trump::Spades, "", vec![], 3, 0, false);
    assert_eq!(played(&v), one("DK"));
}

#[test]
fn follow_cheapest_winner_trump_in_or_discard() {
    let v = play_view("H6 HJ HK", Trump::Spades, "1:H5 2:H9", vec![], 3, 0, false);
    assert_eq!(played(&v), one("HJ"));
    // Cannot win: lowest of the led suit.
    let v = play_view("H2 H6", Trump::Spades, "1:HA", vec![], 3, 0, false);
    assert_eq!(played(&v), one("H2"));
    // Void: lowest winning trump (S3 does not beat S9).
    let v = play_view("S3 SJ SK C2", Trump::Spades, "1:H5 2:S9", vec![], 3, 0, false);
    assert_eq!(played(&v), one("SJ"));
    // Void, trumps cannot beat an over-trump: discard a side card, keep the trumps.
    let v = play_view("S3 S5 C9 D4", Trump::Spades, "1:H5 2:SA", vec![], 3, 0, false);
    assert_eq!(played(&v), one("D4"));
    // Void, no trump held: lowest card.
    let v = play_view("C7 D2", Trump::Spades, "1:H5", vec![], 3, 0, false);
    assert_eq!(played(&v), one("D2"));
}

#[test]
fn one_round_bot_games_play_only_legal_cards() {
    let mut full = 0;
    for seed in 0..20u8 {
        let mut g = Game::new(GameConfig::default(), [seed; 32]);
        let mut r = rng();
        let mut plays = 0;
        while let Some(seat) = g.to_act() {
            let a = decide(&g.view(seat), &mut r).expect("action");
            if matches!(a, Action::Play { .. }) {
                plays += 1;
            }
            g.apply(seat, a).expect("legal");
        }
        assert!(plays == 0 || plays == 52, "{plays}"); // 0 = void round
        full += usize::from(plays == 52);
    }
    assert!(full > 0);
}
