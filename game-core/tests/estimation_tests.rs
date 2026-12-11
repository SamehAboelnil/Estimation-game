//! T4 golden Seq4: color round estimation, Super Call, ties, multiplier carried from voids.
use game_core::{Action, Card, Event, Game, GameConfig, GameError, OverUnder, Phase, Rank, Risk, Seat, Suit, Trump};

fn s(i: u8) -> Seat {
    Seat::new(i).expect("valid seat")
}

const RANKS: [Rank; 13] = [
    Rank::Two, Rank::Three, Rank::Four, Rank::Five, Rank::Six, Rank::Seven, Rank::Eight,
    Rank::Nine, Rank::Ten, Rank::Jack, Rank::Queen, Rank::King, Rank::Ace,
];

fn suits_deal() -> [Vec<Card>; 4] {
    [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs]
        .map(|su| RANKS.iter().map(|r| Card::new(su, *r)).collect())
}

/// Thirteen void rounds, ending at the start of round 14 (opener S2, preset No Trump).
fn round_14() -> Game {
    let mut g = Game::with_deal(GameConfig::default(), suits_deal()).expect("deal");
    for _ in 0..13 {
        for _ in 0..4 {
            let t = g.to_act().expect("dash turn");
            g.apply(t, Action::DashDecision { dash: false }).expect("continue");
        }
        for _ in 0..4 {
            let t = g.to_act().expect("auction turn");
            g.apply(t, Action::Pass).expect("pass");
        }
        g.start_round_with_deal(suits_deal()).expect("next");
    }
    g
}

fn est(num: u8, super_trump: Option<Trump>) -> Action {
    Action::Estimate { num, super_trump }
}

/// Plays the four estimates (in order S2, S3, S0, S1) and returns the final `EstimationDone`.
fn run(g: &mut Game, acts: [Action; 4]) -> Event {
    let order = [2, 3, 0, 1];
    let mut last = Vec::new();
    for (seat, a) in order.into_iter().zip(acts) {
        last = g.apply(s(seat), a).expect("estimate");
    }
    last.into_iter().find(|e| matches!(e, Event::EstimationDone { .. })).expect("EstimationDone")
}

#[test]
fn seq4_setup_round_14_carries_multiplier_four() {
    let mut g = round_14();
    assert_eq!((g.round(), g.phase()), (14, Phase::Estimation { turn: s(2) }));
    // Multiplier armed by the 13 voids is 4; observable via the next RoundStarted of a fresh round 14 view.
    let mut g2 = Game::with_deal(GameConfig::default(), suits_deal()).expect("deal");
    let mut mult = 1;
    for _ in 0..13 {
        for _ in 0..4 {
            let t = g2.to_act().expect("turn");
            g2.apply(t, Action::DashDecision { dash: false }).expect("c");
        }
        for _ in 0..4 {
            let t = g2.to_act().expect("turn");
            g2.apply(t, Action::Pass).expect("p");
        }
        let ev = g2.start_round_with_deal(suits_deal()).expect("next");
        if let Some(Event::RoundStarted { multiplier, .. }) = ev.first() {
            mult = *multiplier;
        }
    }
    assert_eq!(mult, 4);
    assert!(g.apply(s(2), est(1, None)).is_ok());
}

#[test]
fn seq4a_super_call_renames_trump() {
    let mut g = round_14();
    let ev = run(
        &mut g,
        [est(8, Some(Trump::Clubs)), est(2, None), est(1, None), est(1, None)],
    );
    assert_eq!(
        ev,
        Event::EstimationDone {
            caller: s(2),
            trump: Trump::Clubs,
            total: 12,
            over_under: OverUnder::Under,
            risk: None,
        }
    );
    assert_eq!(g.phase(), Phase::Playing { turn: s(2) });
}

#[test]
fn seq4b_super_call_beaten_keeps_preset() {
    let mut g = round_14();
    let ev = run(
        &mut g,
        [est(8, Some(Trump::Hearts)), est(9, None), est(0, None), est(0, None)],
    );
    assert_eq!(
        ev,
        Event::EstimationDone {
            caller: s(3),
            trump: Trump::NoTrump,
            total: 17,
            over_under: OverUnder::Over,
            risk: Some(Risk { seat: s(1), level: 2 }),
        }
    );
    assert_eq!(g.phase(), Phase::Playing { turn: s(3) });
}

#[test]
fn seq4c_tie_goes_to_earlier_seat_and_its_super_call() {
    let mut g = round_14();
    let ev = run(
        &mut g,
        [est(8, Some(Trump::Clubs)), est(8, None), est(0, None), est(0, None)],
    );
    assert_eq!(
        ev,
        Event::EstimationDone {
            caller: s(2),
            trump: Trump::Clubs,
            total: 16,
            over_under: OverUnder::Over,
            risk: Some(Risk { seat: s(1), level: 1 }),
        }
    );
}

#[test]
fn seq4_illegal_super_calls() {
    let mut g = round_14();
    assert_eq!(
        g.apply(s(2), est(8, Some(Trump::NoTrump))),
        Err(GameError::SuperCallNotAllowed)
    );
    assert_eq!(
        g.apply(s(2), est(7, Some(Trump::Spades))),
        Err(GameError::SuperCallNotAllowed)
    );
    assert_eq!(g.phase(), Phase::Estimation { turn: s(2) });
}

#[test]
fn legal_actions_match_apply_in_color_estimation() {
    let mut g = round_14();
    for seat in [2u8, 3, 0, 1] {
        let legal = g.legal_actions(s(seat));
        assert!(g.legal_actions(s((seat + 1) % 4)).is_empty());
        for n in 0..=14u8 {
            for st in [None, Some(Trump::Clubs), Some(Trump::NoTrump)] {
                let a = est(n, st);
                let mut c = g.clone();
                assert_eq!(c.apply(s(seat), a).is_ok(), legal.contains(&a), "{a:?}");
            }
        }
        g.apply(s(seat), est(2, None)).expect("estimate 2");
    }
}
