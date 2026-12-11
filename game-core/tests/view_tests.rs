//! Tests for `Game::view` redaction (AD2) and `Game::safe_action` (D13, AD12).
use game_core::{Action, Call, Card, Game, GameConfig, Phase, Rank, Seat, Suit, Trump};

const RANKS: [Rank; 13] = [
    Rank::Two, Rank::Three, Rank::Four, Rank::Five, Rank::Six, Rank::Seven, Rank::Eight,
    Rank::Nine, Rank::Ten, Rank::Jack, Rank::Queen, Rank::King, Rank::Ace,
];
const ALL_SUITS: [Suit; 4] = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs];

fn s(i: u8) -> Seat {
    Seat::new(i).expect("seat")
}

fn suit_hands() -> [Vec<Card>; 4] {
    ALL_SUITS.map(|su| RANKS.iter().map(|r| Card::new(su, *r)).collect())
}

fn go(g: &mut Game, who: u8, a: Action) {
    g.apply(s(who), a).expect("action");
}

/// Drives a game to the first trick with seat 1 as caller of `num` NoTrump.
fn to_play(hands: [Vec<Card>; 4], num: u8, estimates: [u8; 3]) -> Game {
    let mut g = Game::with_deal(GameConfig::default(), hands).expect("deal");
    for t in [1, 2, 3, 0] {
        go(&mut g, t, Action::DashDecision { dash: false });
    }
    go(&mut g, 1, Action::Call { call: Call { num, trump: Trump::NoTrump } });
    for t in [2, 3, 0] {
        go(&mut g, t, Action::Pass);
    }
    go(&mut g, 1, Action::Confirm);
    for (t, n) in [2, 3, 0].into_iter().zip(estimates) {
        go(&mut g, t, Action::Estimate { num: n, super_trump: None });
    }
    g
}

#[test]
fn views_never_contain_other_seats_remaining_cards_mid_trick() {
    let mut g = to_play(suit_hands(), 4, [1, 1, 1]);
    go(&mut g, 1, Action::Play { card: Card::new(Suit::Hearts, Rank::Two) });
    go(&mut g, 2, Action::Play { card: Card::new(Suit::Diamonds, Rank::Two) });
    assert_eq!(g.phase(), Phase::Playing { turn: s(3) });
    let views: Vec<_> = Seat::ALL.iter().map(|x| g.view(*x)).collect();
    for (i, v) in views.iter().enumerate() {
        assert_eq!(v.seat, s(u8::try_from(i).expect("small")));
        assert_eq!(v.hand.len(), if i == 1 || i == 2 { 12 } else { 13 });
        let json = serde_json::to_string(v).expect("json");
        for (j, other) in views.iter().enumerate().filter(|(j, _)| *j != i) {
            assert!(!other.hand.is_empty());
            for c in &other.hand {
                let needle = serde_json::to_string(c).expect("card json");
                assert!(!json.contains(&needle), "view {i} leaks {c:?} of seat {j}");
            }
        }
        assert_eq!(v.current_trick.len(), 2, "played cards are public");
        assert_eq!(v.seats[1].card_count, 12);
    }
    assert_eq!(views[3].legal_actions.len(), 13);
    assert!(views[0].legal_actions.is_empty());
}

#[test]
fn view_reports_public_round_state() {
    let g = to_play(suit_hands(), 4, [1, 1, 1]);
    let v = g.view(s(2));
    assert_eq!((v.round, v.total_rounds, v.color_round), (1, 18, false));
    assert_eq!(v.caller, Some(s(1)));
    assert_eq!(v.trump, Some(Trump::NoTrump));
    assert_eq!(v.estimate_total, Some(7));
    assert_eq!(v.seats[2].estimate, Some(1));
    assert_eq!(v.seats[1].last_call, Some(Call { num: 4, trump: Trump::NoTrump }));
    assert!(v.seats[2].passed);
}

#[test]
fn safe_action_per_phase() {
    let mut g = Game::with_deal(GameConfig::default(), suit_hands()).expect("deal");
    assert_eq!(g.safe_action(s(1)), Some(Action::DashDecision { dash: false }));
    assert_eq!(g.safe_action(s(2)), None);
    for t in [1, 2, 3, 0] {
        go(&mut g, t, Action::DashDecision { dash: false });
    }
    assert_eq!(g.safe_action(s(1)), Some(Action::Pass));
    go(&mut g, 1, Action::Call { call: Call { num: 4, trump: Trump::NoTrump } });
    for t in [2, 3, 0] {
        go(&mut g, t, Action::Pass);
    }
    assert_eq!(g.safe_action(s(1)), Some(Action::Confirm));
    go(&mut g, 1, Action::Confirm);
    assert_eq!(g.safe_action(s(2)), Some(Action::Estimate { num: 0, super_trump: None }));
}

#[test]
fn safe_estimate_skips_total_thirteen() {
    // Caller 5, estimates 4 and 4: the last estimator's lowest estimate 0 would make 13.
    let mut g = Game::with_deal(GameConfig::default(), suit_hands()).expect("deal");
    for t in [1, 2, 3, 0] {
        go(&mut g, t, Action::DashDecision { dash: false });
    }
    go(&mut g, 1, Action::Call { call: Call { num: 5, trump: Trump::NoTrump } });
    for t in [2, 3, 0] {
        go(&mut g, t, Action::Pass);
    }
    go(&mut g, 1, Action::Confirm);
    go(&mut g, 2, Action::Estimate { num: 4, super_trump: None });
    go(&mut g, 3, Action::Estimate { num: 4, super_trump: None });
    assert_eq!(g.safe_action(s(0)), Some(Action::Estimate { num: 1, super_trump: None }));
}

#[test]
fn safe_play_is_lowest_rank_then_weakest_suit() {
    // Seat 1 holds every Two, plus Three..Jack of spades; the rest is split among the others.
    let mut mine: Vec<Card> = ALL_SUITS.iter().map(|su| Card::new(*su, Rank::Two)).collect();
    mine.extend(RANKS[1..10].iter().map(|r| Card::new(Suit::Spades, *r)));
    let mut rest: Vec<Card> = ALL_SUITS
        .iter()
        .flat_map(|su| RANKS.iter().map(move |r| Card::new(*su, *r)))
        .filter(|c| !mine.contains(c))
        .collect();
    let h3 = rest.split_off(26);
    let h2 = rest.split_off(13);
    let g = to_play([rest, mine, h2, h3], 4, [1, 1, 1]);
    assert_eq!(g.safe_action(s(1)), Some(Action::Play { card: Card::new(Suit::Clubs, Rank::Two) }));
    assert!(g.legal_actions(s(1)).contains(&g.safe_action(s(1)).expect("safe")));
}

#[test]
fn safe_action_is_none_when_no_decision_pending() {
    let g = Game::with_deal(GameConfig::default(), suit_hands()).expect("deal");
    assert!(g.safe_action(s(0)).is_none());
}

// ---- Commit-reveal (AD38, D37) ----

use game_core::fairness::{audit_deal, commitment, to_hex};
use game_core::{deal, Event};

const SEED: [u8; 32] = [9; 32];

/// Plays the seat to act's safe action until the round ends; returns all events.
fn play_out_round(g: &mut Game) -> Vec<Event> {
    let mut all = Vec::new();
    while !matches!(g.phase(), Phase::RoundOver | Phase::GameOver) {
        let who = g.to_act().expect("to act");
        let a = g.safe_action(who).expect("safe action");
        all.extend(g.apply(who, a).expect("apply"));
    }
    all
}

#[test]
fn views_carry_the_commitment_and_never_the_seed_until_revealed() {
    let mut g = Game::new(GameConfig::default(), SEED);
    let hex = to_hex(&SEED);
    for seat in Seat::ALL {
        let v = g.view(seat);
        assert_eq!(v.deal_commitment, Some(commitment(&SEED)));
        assert!(!serde_json::to_string(&v).expect("json").contains(&hex));
    }
    let mut evs = Vec::new();
    while !matches!(g.phase(), Phase::RoundOver) {
        let who = g.to_act().expect("to act");
        let a = g.safe_action(who).expect("safe");
        let ev = g.apply(who, a).expect("apply");
        let revealed = ev.iter().any(|e| matches!(e, Event::DealRevealed { .. }));
        for e in ev.iter().take_while(|e| !matches!(e, Event::DealRevealed { .. })) {
            assert!(!serde_json::to_string(e).expect("json").contains(&hex));
        }
        if !revealed {
            for seat in Seat::ALL {
                assert!(!serde_json::to_string(&g.view(seat)).expect("json").contains(&hex));
            }
        }
        evs.extend(ev);
    }
    let i = evs.iter().position(|e| matches!(e, Event::DealRevealed { .. })).expect("revealed");
    assert!(matches!(evs[i - 1], Event::RoundScored { .. } | Event::RoundVoid { .. }));
    assert_eq!(
        evs[i],
        Event::DealRevealed { round: 1, seed: hex, commitment: commitment(&SEED) }
    );
    // Round 2 has a fresh commitment from its first view.
    let seed2 = [10u8; 32];
    g.start_round(seed2).expect("round 2");
    assert_eq!(g.view(Seat::ALL[0]).deal_commitment, Some(commitment(&seed2)));
}

#[test]
fn void_round_reveals_the_seed_before_the_next_round() {
    let mut g = Game::new(GameConfig::default(), SEED);
    for t in [1, 2, 3, 0] {
        go(&mut g, t, Action::DashDecision { dash: false });
    }
    let mut ev = Vec::new();
    for t in [1, 2, 3, 0] {
        ev.extend(g.apply(s(t), Action::Pass).expect("pass"));
    }
    let i = ev.iter().position(|e| matches!(e, Event::RoundVoid { .. })).expect("void");
    assert!(matches!(&ev[i + 1], Event::DealRevealed { round: 1, .. }));
    assert_eq!(g.phase(), Phase::RoundOver);
}

#[test]
fn constructed_deals_have_no_commitment_and_no_reveal() {
    let mut g = Game::with_deal(GameConfig::default(), suit_hands()).expect("deal");
    assert_eq!(g.view(s(0)).deal_commitment, None);
    let ev = play_out_round(&mut g);
    assert!(!ev.iter().any(|e| matches!(e, Event::DealRevealed { .. })));
}

#[test]
fn audit_deal_accepts_honest_and_flags_tampering() {
    let hands = deal(SEED);
    let c = commitment(&SEED);
    let honest = audit_deal(&SEED, &c, s(2), Some(&hands[2]), &[]);
    assert!(honest.commitment_ok && honest.hand_ok == Some(true) && honest.plays_ok);
    assert_eq!(audit_deal(&SEED, &c, s(2), None, &[]).hand_ok, None);

    let mut bad = c.clone();
    let flipped = if bad.starts_with('0') { "1" } else { "0" };
    bad.replace_range(0..1, flipped);
    assert!(!audit_deal(&SEED, &bad, s(2), None, &[]).commitment_ok);

    let mut swapped = hands[2].clone();
    swapped[0] = hands[0][0];
    assert_eq!(audit_deal(&SEED, &c, s(2), Some(&swapped), &[]).hand_ok, Some(false));

    let trick = game_core::CompletedTrick {
        leader: s(1),
        cards: vec![game_core::PlayedCard { seat: s(1), card: hands[0][0] }],
        winner: s(1),
    };
    assert!(!audit_deal(&SEED, &c, s(1), None, &[trick]).plays_ok);
}

#[test]
fn an_opponents_view_has_the_avoid_bool_but_no_suit() {
    // S1 holds only hearts: with suit hands every seat is announced.
    let g = to_play(suit_hands(), 4, [1, 1, 1]);
    let v = g.view(s(0));
    assert!(v.seats[1].avoid);
    let json = serde_json::to_string(&v.seats[1]).expect("json");
    assert!(json.contains("\"avoid\":true"));
    for suit in ["Spades", "Hearts", "Diamonds", "Clubs"] {
        assert!(!json.contains(suit), "seat info names {suit}");
    }
}
