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
