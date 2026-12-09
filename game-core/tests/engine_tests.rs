//! T3 engine tests: Dash, auction, confirm/raise, void, openers, golden Seq3.
use game_core::{Action, Call, Card, Event, Game, GameConfig, GameError, Phase, Rank, Seat, Suit, Trump};

fn s(i: u8) -> Seat {
    Seat::new(i).expect("valid seat")
}

const RANKS: [Rank; 13] = [
    Rank::Two, Rank::Three, Rank::Four, Rank::Five, Rank::Six, Rank::Seven, Rank::Eight,
    Rank::Nine, Rank::Ten, Rank::Jack, Rank::Queen, Rank::King, Rank::Ace,
];

/// S0 all spades, S1 all hearts, S2 all diamonds, S3 all clubs.
fn suits_deal() -> [Vec<Card>; 4] {
    let suits = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs];
    suits.map(|su| RANKS.iter().map(|r| Card::new(su, *r)).collect())
}

fn game() -> Game {
    Game::with_deal(GameConfig::default(), suits_deal()).expect("valid deal")
}

fn call(num: u8, trump: Trump) -> Action {
    Action::Call { call: Call { num, trump } }
}

fn dash(g: &mut Game, seat: u8, d: bool) {
    g.apply(s(seat), Action::DashDecision { dash: d }).expect("dash decision");
}

fn ap(g: &mut Game, seat: u8, a: Action) -> Vec<Event> {
    g.apply(s(seat), a).expect("action should be legal")
}

fn all_continue(g: &mut Game) {
    for _ in 0..4 {
        let t = g.to_act().expect("dash turn");
        g.apply(t, Action::DashDecision { dash: false }).expect("continue");
    }
}

/// Plays a full void round from the Dash phase; returns the final events.
fn void_round(g: &mut Game) -> Vec<Event> {
    all_continue(g);
    let mut last = Vec::new();
    for _ in 0..4 {
        let t = g.to_act().expect("auction turn");
        last = g.apply(t, Action::Pass).expect("pass");
    }
    last
}

fn started(ev: &[Event]) -> (u8, Seat, u8) {
    match ev.first() {
        Some(Event::RoundStarted { round, opener, multiplier, .. }) => (*round, *opener, *multiplier),
        other => panic!("expected RoundStarted, got {other:?}"),
    }
}

#[test]
fn new_game_starts_round_one_dash_at_seat_one() {
    let g = Game::new(GameConfig::default(), [9; 32]);
    assert_eq!(g.round(), 1);
    assert_eq!(g.phase(), Phase::Dash { turn: s(1) });
    assert_eq!(g.to_act(), Some(s(1)));
    assert_eq!(g.scores(), [0; 4]);
}

#[test]
fn with_deal_rejects_invalid_deals() {
    let mut h = suits_deal();
    h[0].pop();
    assert_eq!(Game::with_deal(GameConfig::default(), h).err(), Some(GameError::InvalidDeal));
    let mut h = suits_deal();
    h[1][0] = h[0][0];
    assert_eq!(Game::with_deal(GameConfig::default(), h).err(), Some(GameError::InvalidDeal));
}

#[test]
fn dash_cap_skips_remaining_seats() {
    let mut g = game();
    dash(&mut g, 1, true);
    assert_eq!(g.phase(), Phase::Dash { turn: s(2) });
    // AD18(a): the skip emits no DashDecided for S3/S0, only this decision.
    let ev = g.apply(s(2), Action::DashDecision { dash: true }).expect("dash");
    assert_eq!(ev, vec![Event::DashDecided { seat: s(2), dash: true }]);
    // S3, S0 never get a Dash turn (D17).
    assert_eq!(g.phase(), Phase::Auction { turn: s(3) });
    assert_eq!(
        g.apply(s(3), Action::DashDecision { dash: true }),
        Err(GameError::WrongPhase)
    );
    assert!(g.legal_actions(s(3)).iter().all(|a| !matches!(a, Action::DashDecision { .. })));
}

#[test]
fn dasher_opener_is_skipped_in_auction() {
    let mut g = game();
    dash(&mut g, 1, true); // opener dashes
    dash(&mut g, 2, false);
    dash(&mut g, 3, false);
    dash(&mut g, 0, false);
    assert_eq!(g.phase(), Phase::Auction { turn: s(2) });
    // Dasher is skipped when the turn rotates.
    ap(&mut g, 2, call(4, Trump::Spades));
    assert_eq!(g.phase(), Phase::Auction { turn: s(3) });
    ap(&mut g, 3, Action::Pass);
    assert_eq!(g.phase(), Phase::Auction { turn: s(0) }); // dasher S1 never gets a turn
}

#[test]
fn flow_a4s_b5c_cd_pass_a_raises_over_b() {
    // A = S1 (opener), B = S2, C = S3, D = S0.
    let mut g = game();
    all_continue(&mut g);
    assert_eq!(g.phase(), Phase::Auction { turn: s(1) });
    ap(&mut g, 1, call(4, Trump::Spades));
    ap(&mut g, 2, call(5, Trump::Clubs));
    ap(&mut g, 3, Action::Pass);
    ap(&mut g, 0, Action::Pass);
    // A is not passed: A may act; leader B is skipped.
    assert_eq!(g.phase(), Phase::Auction { turn: s(1) });
    let ev = ap(&mut g, 1, call(5, Trump::Hearts)); // 5♥ beats 5♣
    assert_eq!(ev, vec![Event::Called { seat: s(1), call: Call { num: 5, trump: Trump::Hearts } }]);
    // B (not passed) answers; once B passes, A is the lone caller.
    assert_eq!(g.phase(), Phase::Auction { turn: s(2) });
    ap(&mut g, 2, Action::Pass);
    assert_eq!(g.phase(), Phase::Confirm { leader: s(1) });
}

#[test]
fn pass_is_sticky_and_leader_is_skipped() {
    let mut g = game();
    all_continue(&mut g);
    ap(&mut g, 1, call(4, Trump::Clubs));
    ap(&mut g, 2, Action::Pass);
    ap(&mut g, 3, call(4, Trump::Diamonds));
    // S0 acts, then S1 (not passed), S2 is passed, S3 is leader.
    ap(&mut g, 0, Action::Pass);
    assert_eq!(g.phase(), Phase::Auction { turn: s(1) });
    ap(&mut g, 1, Action::Pass);
    assert_eq!(g.phase(), Phase::Confirm { leader: s(3) });
}

#[test]
fn all_pass_is_void_with_multiplier_and_next_opener() {
    let mut g = game();
    let ev = void_round(&mut g);
    assert_eq!(ev.last(), Some(&Event::RoundVoid { round: 1, next_multiplier: 2 }));
    assert_eq!(g.phase(), Phase::RoundOver);
    assert_eq!(g.scores(), [0; 4]);
    let ev = g.start_round_with_deal(suits_deal()).expect("next round");
    assert_eq!(started(&ev), (2, s(2), 2));
    assert_eq!(g.phase(), Phase::Dash { turn: s(2) });
}

#[test]
fn confirm_fixes_contract_and_enters_estimation() {
    let mut g = game();
    all_continue(&mut g);
    ap(&mut g, 1, call(5, Trump::Spades));
    for seat in [2, 3, 0] {
        ap(&mut g, seat, Action::Pass);
    }
    assert_eq!(g.phase(), Phase::Confirm { leader: s(1) });
    let ev = ap(&mut g, 1, Action::Confirm);
    assert_eq!(ev, vec![Event::Confirmed { seat: s(1), call: Call { num: 5, trump: Trump::Spades } }]);
    assert_eq!(g.phase(), Phase::Estimation { turn: s(2) });
    // Estimation is implemented (T4): range 0..=5, no Super Call in rounds 1-13.
    assert_eq!(g.legal_actions(s(2)).len(), 6);
    assert!(g.apply(s(2), Action::Estimate { num: 1, super_trump: None }).is_ok());
}

#[test]
fn estimation_turn_skips_dashers_after_confirm() {
    let mut g = game();
    dash(&mut g, 1, false);
    dash(&mut g, 2, true);
    dash(&mut g, 3, true);
    assert_eq!(g.phase(), Phase::Auction { turn: s(1) });
    ap(&mut g, 1, call(4, Trump::Hearts));
    ap(&mut g, 0, Action::Pass);
    ap(&mut g, 1, Action::Confirm);
    assert_eq!(g.phase(), Phase::Estimation { turn: s(0) });
}

#[test]
fn raise_clears_passes_and_reopens_auction() {
    let mut g = game();
    all_continue(&mut g);
    ap(&mut g, 1, call(4, Trump::Spades));
    for seat in [2, 3, 0] {
        ap(&mut g, seat, Action::Pass);
    }
    let ev = ap(&mut g, 1, Action::Raise { num: 6 });
    assert_eq!(ev, vec![Event::Raised { seat: s(1), call: Call { num: 6, trump: Trump::Spades } }]);
    assert_eq!(g.phase(), Phase::Auction { turn: s(2) });
    // Previously passed S2 can act again; suit is locked at ♠ so calls must beat 6♠.
    assert_eq!(g.apply(s(2), call(6, Trump::Hearts)), Err(GameError::CallTooLow));
    ap(&mut g, 2, call(6, Trump::NoTrump));
    ap(&mut g, 3, Action::Pass);
    ap(&mut g, 0, Action::Pass);
    // S1 not passed (raise cleared it) and gets another turn.
    assert_eq!(g.phase(), Phase::Auction { turn: s(1) });
    ap(&mut g, 1, Action::Pass);
    assert_eq!(g.phase(), Phase::Confirm { leader: s(2) });
}

#[test]
fn raise_to_13_leaves_only_confirm() {
    let mut g = game();
    all_continue(&mut g);
    ap(&mut g, 1, call(4, Trump::Spades));
    for seat in [2, 3, 0] {
        ap(&mut g, seat, Action::Pass);
    }
    ap(&mut g, 1, Action::Raise { num: 13 });
    for seat in [2, 3, 0] {
        ap(&mut g, seat, Action::Pass);
    }
    assert_eq!(g.phase(), Phase::Confirm { leader: s(1) });
    assert_eq!(g.legal_actions(s(1)), vec![Action::Confirm]);
    assert_eq!(g.apply(s(1), Action::Raise { num: 13 }), Err(GameError::InvalidRaise));
    assert_eq!(g.apply(s(1), Action::Raise { num: 14 }), Err(GameError::InvalidRaise));
}

#[test]
fn error_variants_and_validation_order() {
    let mut g = game();
    // Wrong seat beats wrong action kind.
    assert_eq!(g.apply(s(0), Action::Pass), Err(GameError::NotYourTurn));
    // Right seat, wrong phase.
    assert_eq!(g.apply(s(1), Action::Pass), Err(GameError::WrongPhase));
    all_continue(&mut g);
    assert_eq!(g.apply(s(1), call(3, Trump::NoTrump)), Err(GameError::CallOutOfRange));
    assert_eq!(g.apply(s(1), call(14, Trump::Clubs)), Err(GameError::CallOutOfRange));
    ap(&mut g, 1, call(5, Trump::Hearts));
    assert_eq!(g.apply(s(2), call(5, Trump::Hearts)), Err(GameError::CallTooLow));
    assert_eq!(g.apply(s(2), call(5, Trump::Diamonds)), Err(GameError::CallTooLow));
    assert_eq!(g.apply(s(2), Action::Confirm), Err(GameError::WrongPhase));
    for seat in [2, 3, 0] {
        ap(&mut g, seat, Action::Pass);
    }
    assert_eq!(g.apply(s(1), Action::Raise { num: 5 }), Err(GameError::InvalidRaise));
    assert_eq!(g.apply(s(1), call(6, Trump::Hearts)), Err(GameError::WrongPhase));
    assert_eq!(g.apply(s(2), Action::Confirm), Err(GameError::NotYourTurn));
    // start_round outside RoundOver.
    assert_eq!(g.start_round([1; 32]), Err(GameError::RoundNotOver));
}

#[test]
fn err_leaves_game_unchanged() {
    // Dash phase.
    let mut g = game();
    let before = g.clone();
    for (seat, a) in [
        (1, Action::Pass),
        (1, call(4, Trump::Spades)),
        (1, Action::Confirm),
        (0, Action::DashDecision { dash: true }),
        (3, Action::DashDecision { dash: false }),
    ] {
        assert!(g.apply(s(seat), a).is_err());
        assert_eq!(g, before);
    }
    // Confirm phase.
    all_continue(&mut g);
    ap(&mut g, 1, call(5, Trump::Hearts));
    for seat in [2, 3, 0] {
        ap(&mut g, seat, Action::Pass);
    }
    assert_eq!(g.phase(), Phase::Confirm { leader: s(1) });
    let before = g.clone();
    for (seat, a) in [
        (1, Action::Raise { num: 5 }),
        (1, Action::Raise { num: 14 }),
        (1, Action::Pass),
        (1, call(6, Trump::Hearts)),
        (2, Action::Confirm),
    ] {
        assert!(g.apply(s(seat), a).is_err());
        assert_eq!(g, before);
    }
    // Auction phase.
    let mut g = game();
    all_continue(&mut g);
    ap(&mut g, 1, call(5, Trump::Hearts));
    let before = g.clone();
    for (seat, a) in [
        (2, call(5, Trump::Hearts)),
        (2, call(2, Trump::Hearts)),
        (2, Action::Confirm),
        (0, Action::Pass),
        (2, Action::Play { card: Card::new(Suit::Clubs, Rank::Two) }),
    ] {
        assert!(g.apply(s(seat), a).is_err());
        assert_eq!(g, before);
    }
}

#[test]
fn legal_actions_match_apply_in_dash_auction_confirm() {
    let mut g = game();
    let check = |g: &Game| {
        let to = g.to_act();
        for seat in Seat::ALL {
            let legal = g.legal_actions(seat);
            if Some(seat) != to {
                assert!(legal.is_empty());
            }
        }
        if let Some(seat) = to {
            let legal = g.legal_actions(seat);
            let mut cands: Vec<Action> = vec![Action::Pass, Action::Confirm, Action::DashDecision { dash: true }];
            cands.extend((0..=14).map(|num| Action::Raise { num }));
            for num in 0..=14u8 {
                for t in [Trump::Clubs, Trump::Diamonds, Trump::Hearts, Trump::Spades, Trump::NoTrump] {
                    cands.push(call(num, t));
                }
            }
            for a in cands.into_iter().chain(legal.iter().copied()) {
                let ok = g.clone().apply(seat, a).is_ok();
                assert_eq!(ok, legal.contains(&a), "{a:?} in {:?}", g.phase());
            }
        }
    };
    check(&g);
    dash(&mut g, 1, false);
    check(&g);
    dash(&mut g, 2, false);
    dash(&mut g, 3, false);
    dash(&mut g, 0, false);
    check(&g);
    ap(&mut g, 1, call(4, Trump::Spades));
    check(&g);
    for seat in [2, 3, 0] {
        ap(&mut g, seat, Action::Pass);
    }
    check(&g);
    ap(&mut g, 1, Action::Raise { num: 5 });
    check(&g);
}

#[test]
fn seq3_multiplier_caps_at_four_and_openers_rotate() {
    let mut g = game();
    let mut seen = vec![(g.round(), g.to_act())];
    let ev = void_round(&mut g);
    assert_eq!(ev.last(), Some(&Event::RoundVoid { round: 1, next_multiplier: 2 }));
    let ev = g.start_round_with_deal(suits_deal()).expect("r2");
    assert_eq!(started(&ev), (2, s(2), 2));
    seen.push((g.round(), g.to_act()));
    let ev = void_round(&mut g);
    assert_eq!(ev.last(), Some(&Event::RoundVoid { round: 2, next_multiplier: 4 }));
    let ev = g.start_round_with_deal(suits_deal()).expect("r3");
    assert_eq!(started(&ev), (3, s(3), 4));
    let ev = void_round(&mut g);
    assert_eq!(ev.last(), Some(&Event::RoundVoid { round: 3, next_multiplier: 4 }));
    let ev = g.start_round_with_deal(suits_deal()).expect("r4");
    assert_eq!(started(&ev), (4, s(0), 4));
    assert_eq!(g.phase(), Phase::Dash { turn: s(0) });
    assert_eq!(g.scores(), [0; 4]);
    assert_eq!(seen.len(), 2);
}

#[test]
fn thirteen_voids_reach_color_round_14_with_estimation_phase() {
    let mut g = game();
    for r in 1..=13u8 {
        assert_eq!(g.round(), r);
        void_round(&mut g);
        let ev = g.start_round_with_deal(suits_deal()).expect("next");
        assert_eq!(started(&ev).0, r + 1);
    }
    assert_eq!(g.round(), 14);
    // Openers run S1,S2,S3,S0,... so R14 opener = S2.
    assert_eq!(g.phase(), Phase::Estimation { turn: s(2) });
}
