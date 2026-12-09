//! Tests for the Expert bot: evaluation, Dash, auction, confirm (M2-T1).
use game_core::ai::decide;
use game_core::ai::eval::{best_trump, dash_viable, evaluate_hand};
use game_core::{Action, Call, Card, Game, GameConfig, Phase, PlayerView, Rank, Seat, Suit, Trump};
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
