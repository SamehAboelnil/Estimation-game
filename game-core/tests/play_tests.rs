//! T5 tests: play, Avoid, trick winners, scoring wiring, Sa'aydeh, openers, game over.
//! Golden Seq1, Seq2, Seq5 and the D17 acceptance played through.
use game_core::{
    Action, Call, Card, Event, Game, GameConfig, GameError, OverUnder, Phase, Rank, Risk, Role, Seat,
    Suit, Trump,
};

fn s(i: u8) -> Seat {
    Seat::new(i).expect("valid seat")
}

const RANKS: [Rank; 13] = [
    Rank::Two, Rank::Three, Rank::Four, Rank::Five, Rank::Six, Rank::Seven, Rank::Eight,
    Rank::Nine, Rank::Ten, Rank::Jack, Rank::Queen, Rank::King, Rank::Ace,
];

/// `n` is the rank number 2..=14 (14 = Ace).
fn c(suit: Suit, n: usize) -> Card {
    Card::new(suit, RANKS[n - 2])
}

/// S0 all spades, S1 all hearts, S2 all diamonds, S3 all clubs.
fn suits_deal() -> [Vec<Card>; 4] {
    [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs]
        .map(|su| RANKS.iter().map(|r| Card::new(su, *r)).collect())
}

fn game() -> Game {
    Game::with_deal(GameConfig::default(), suits_deal()).expect("valid deal")
}

fn call(num: u8, trump: Trump) -> Action {
    Action::Call { call: Call { num, trump } }
}

fn est(num: u8) -> Action {
    Action::Estimate { num, super_trump: None }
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

fn void_round(g: &mut Game) {
    all_continue(g);
    for _ in 0..4 {
        let t = g.to_act().expect("auction turn");
        g.apply(t, Action::Pass).expect("pass");
    }
}

/// Plays the first legal card for whoever is to act until the round ends; returns all events.
fn play_out(g: &mut Game) -> Vec<Event> {
    let mut all = Vec::new();
    while matches!(g.phase(), Phase::Playing { .. }) {
        let t = g.to_act().expect("turn");
        let a = *g.legal_actions(t).first().expect("a legal card");
        all.extend(g.apply(t, a).expect("legal play"));
    }
    all
}

fn scored(ev: &[Event]) -> &game_core::RoundResult {
    ev.iter()
        .find_map(|e| match e {
            Event::RoundScored { result } => Some(result),
            _ => None,
        })
        .expect("RoundScored event")
}

/// Round with S-opener calling `num` in `trump`, everybody else passing, then `ests`
/// in estimation order, then everyone plays their first legal card.
fn called_round(g: &mut Game, caller: u8, num: u8, trump: Trump, dashers: &[u8], ests: &[(u8, u8)]) -> Vec<Event> {
    for _ in 0..4 {
        if !matches!(g.phase(), Phase::Dash { .. }) {
            break;
        }
        let t = g.to_act().expect("dash turn");
        let d = dashers.contains(&(t.index() as u8));
        g.apply(t, Action::DashDecision { dash: d }).expect("dash");
    }
    loop {
        let t = g.to_act().expect("auction turn");
        let a = if t == s(caller) && matches!(g.phase(), Phase::Auction { .. }) && g.legal_actions(t).len() > 1 {
            call(num, trump)
        } else {
            Action::Pass
        };
        g.apply(t, a).expect("auction");
        if matches!(g.phase(), Phase::Confirm { .. }) {
            break;
        }
    }
    ap(g, caller, Action::Confirm);
    for (seat, n) in ests {
        ap(g, *seat, est(*n));
    }
    play_out(g)
}

#[test]
fn seq1_void_then_saaydeh_then_times_four() {
    let mut g = game();
    void_round(&mut g);
    assert_eq!(g.phase(), Phase::RoundOver);
    g.start_round_with_deal(suits_deal()).expect("r2");
    assert_eq!((g.round(), g.phase()), (2, Phase::Dash { turn: s(2) }));
    // R2 (x2): S2 calls 4 spades, S3/S0/S1 estimate 1 (total 7, risk S1 L3). S0 takes 13.
    let ev = called_round(&mut g, 2, 4, Trump::Spades, &[], &[(3, 1), (0, 1), (1, 1)]);
    let r = scored(&ev);
    assert!(r.saaydeh);
    assert_eq!(r.multiplier, 2);
    assert_eq!(r.next_multiplier, 4);
    assert_eq!(g.scores(), [0; 4]);
    assert_eq!(r.scores_after, vec![0; 4]);
    assert_eq!(g.phase(), Phase::RoundOver);
    // R3 (x4): opener = R2 caller S2.
    let ev = g.start_round_with_deal(suits_deal()).expect("r3");
    assert!(matches!(
        ev.first(),
        Some(Event::RoundStarted { round: 3, multiplier: 4, opener, .. }) if *opener == s(2)
    ));
    let ev = called_round(&mut g, 2, 4, Trump::NoTrump, &[3], &[(0, 0), (1, 0)]);
    let r = scored(&ev);
    assert!(!r.saaydeh);
    assert_eq!(r.next_multiplier, 1);
    assert_eq!(g.scores(), [40, 160, -116, 132]);
    assert_eq!(r.scores_after, vec![40, 160, -116, 132]);
    // R4: opener is the R3 caller S2, multiplier back to x1.
    let ev = g.start_round_with_deal(suits_deal()).expect("r4");
    assert!(matches!(
        ev.first(),
        Some(Event::RoundStarted { round: 4, multiplier: 1, opener, .. }) if *opener == s(2)
    ));
}

#[test]
fn seq2_two_saaydeh_in_a_row() {
    let mut g = game();
    // R1 (opener S1): S1 calls 4 spades; S2, S3, S0 estimate 1; S0 takes 13.
    let ev = called_round(&mut g, 1, 4, Trump::Spades, &[], &[(2, 1), (3, 1), (0, 1)]);
    let r = scored(&ev);
    assert!(r.saaydeh);
    assert_eq!((r.multiplier, r.next_multiplier), (1, 2));
    let ev = g.start_round_with_deal(suits_deal()).expect("r2");
    assert!(matches!(
        ev.first(),
        Some(Event::RoundStarted { round: 2, multiplier: 2, opener, .. }) if *opener == s(1)
    ));
    let ev = called_round(&mut g, 1, 4, Trump::Spades, &[], &[(2, 1), (3, 1), (0, 1)]);
    let r = scored(&ev);
    assert!(r.saaydeh);
    assert_eq!((r.multiplier, r.next_multiplier), (2, 4));
    assert_eq!(g.scores(), [0; 4]);
    let ev = g.start_round_with_deal(suits_deal()).expect("r3");
    assert!(matches!(ev.first(), Some(Event::RoundStarted { round: 3, multiplier: 4, .. })));
}

/// Plays one color round: every seat estimates `n`; first legal cards.
fn color_round(g: &mut Game, n: u8) -> Vec<Event> {
    let mut ev = Vec::new();
    for _ in 0..4 {
        let t = g.to_act().expect("estimator");
        ev.extend(g.apply(t, est(n)).expect("estimate"));
    }
    ev.extend(play_out(g));
    ev
}

fn to_round_14() -> Game {
    let mut g = game();
    for _ in 0..13 {
        void_round(&mut g);
        g.start_round_with_deal(suits_deal()).expect("next");
    }
    g
}

#[test]
fn seq5_game_ends_after_round_18_with_a_dropped_multiplier() {
    let mut g = to_round_14();
    assert_eq!(g.round(), 14);
    for r in 14..=17 {
        assert_eq!(g.round(), r);
        color_round(&mut g, 1);
        assert_eq!(g.phase(), Phase::RoundOver);
        g.start_round_with_deal(suits_deal()).expect("next");
    }
    assert_eq!(g.round(), 18);
    let before = g.scores();
    let ev = color_round(&mut g, 1);
    let r = scored(&ev);
    // All estimate 1; the club holder S3 takes 13 with trump clubs: everyone misses.
    assert!(r.saaydeh);
    assert_eq!(g.scores(), before);
    assert_eq!(g.phase(), Phase::GameOver);
    let fin = g.final_result().expect("final result");
    assert_eq!(fin.scores, before.to_vec());
    let max = *before.iter().max().expect("max");
    let winners: Vec<Seat> = Seat::ALL.into_iter().filter(|x| before[x.index()] == max).collect();
    assert_eq!(fin.winners, winners);
    assert!(matches!(ev.last(), Some(Event::GameOver { .. })));
    assert_eq!(g.start_round_with_deal(suits_deal()), Err(GameError::GameOver));
    assert_eq!(g.start_round([3; 32]), Err(GameError::GameOver));
    assert_eq!(g.apply(s(0), Action::Pass), Err(GameError::GameOver));
    assert_eq!(g.to_act(), None);
}

#[test]
fn color_all_zero_through_round_15_has_no_caller_and_risk_level_three() {
    // Round 14 cannot be void, so it is played (all estimate 1, caller = opener S2 by tie).
    let mut g = to_round_14();
    color_round(&mut g, 1);
    g.start_round_with_deal(suits_deal()).expect("r15");
    assert_eq!(g.round(), 15);
    // Opener of R15 = R14 caller = S2.
    assert_eq!(g.phase(), Phase::Estimation { turn: s(2) });
    let mut done = None;
    for t in [2, 3, 0, 1] {
        for e in ap(&mut g, t, est(0)) {
            if let Event::EstimationDone { .. } = e {
                done = Some(e);
            }
        }
    }
    assert_eq!(
        done,
        Some(Event::EstimationDone {
            caller: s(2),
            trump: Trump::Spades,
            total: 0,
            over_under: OverUnder::Under,
            risk: Some(Risk { seat: s(1), level: 3 }),
        })
    );
    assert_eq!(g.phase(), Phase::Playing { turn: s(2) });
    let ev = play_out(&mut g);
    let r = scored(&ev);
    assert!(r.players.iter().all(|p| p.role == Role::Estimator && p.call_bonus == 0));
}

#[test]
fn must_follow_suit_and_card_not_in_hand() {
    // Give S1 a mixed hand: S1 holds ♥2 and ♠2, S0 holds ♥ A and ♠ rest.
    let mut h = suits_deal();
    let (a, b) = (c(Suit::Spades, 2), c(Suit::Hearts, 14));
    h[0].retain(|x| *x != a);
    h[1].retain(|x| *x != b);
    h[0].push(b);
    h[1].push(a);
    let mut g = Game::with_deal(GameConfig::default(), h).expect("deal");
    all_continue(&mut g);
    ap(&mut g, 1, call(4, Trump::NoTrump));
    for t in [2, 3, 0] {
        ap(&mut g, t, Action::Pass);
    }
    ap(&mut g, 1, Action::Confirm);
    for t in [2, 3, 0] {
        ap(&mut g, t, est(1));
    }
    ap(&mut g, 1, Action::Play { card: c(Suit::Hearts, 2) });
    // S2 holds only diamonds: anything goes. Check S2 is told it is void (Avoid) and plays on.
    let before = g.clone();
    assert_eq!(
        g.apply(s(2), Action::Play { card: c(Suit::Hearts, 5) }),
        Err(GameError::CardNotInHand)
    );
    assert_eq!(g, before);
    let ev = ap(&mut g, 2, Action::Play { card: c(Suit::Diamonds, 2) });
    assert_eq!(ev.len(), 2);
    assert_eq!(ev[1], Event::Avoid { seat: s(2), led: Suit::Hearts });
    ap(&mut g, 3, Action::Play { card: c(Suit::Clubs, 2) });
    // S0 holds ♥A: ♠ cards are illegal; legal_actions agrees.
    let before = g.clone();
    assert_eq!(
        g.apply(s(0), Action::Play { card: c(Suit::Spades, 3) }),
        Err(GameError::MustFollowSuit)
    );
    assert_eq!(g, before);
    assert_eq!(g.legal_actions(s(0)), vec![Action::Play { card: b }]);
    let ev = ap(&mut g, 0, Action::Play { card: b });
    // Following suit emits no Avoid; the ace of hearts wins and S0 leads (no trump round).
    assert!(ev.iter().all(|e| !matches!(e, Event::Avoid { .. })));
    assert!(matches!(ev.last(), Some(Event::TrickWon { number: 1, trick }) if trick.winner == s(0) && trick.leader == s(1)));
    assert_eq!(g.phase(), Phase::Playing { turn: s(0) });
}

/// D17 acceptance played through: S1 and S2 Dash, S3 calls 6 spades, S0 passes and estimates
/// 5; tricks S1 0, S2 1, S3 7, S0 5. Hands are derived from the scripted tricks.
#[test]
fn d17_acceptance_through_estimation_and_play() {
    use Suit::{Clubs as C, Diamonds as D, Hearts as H, Spades as S};
    // Each trick lists plays in order starting from the leader; the trump is spades.
    let sp = [(14, 7), (13, 6), (12, 5), (11, 4), (10, 3), (9, 2)];
    let mut script: Vec<[(u8, Card); 4]> = Vec::new();
    for (i, (s3, s0)) in sp.iter().enumerate() {
        script.push([
            (3, c(S, *s3)),
            (0, c(S, *s0)),
            (1, c(H, i + 2)),
            (2, c(D, i + 2)),
        ]);
    }
    script.push([(3, c(S, 8)), (0, c(C, 2)), (1, c(H, 8)), (2, c(D, 8))]); // T7
    script.push([(3, c(C, 3)), (0, c(C, 9)), (1, c(H, 9)), (2, c(C, 14))]); // T8: S2 wins
    script.push([(2, c(D, 9)), (3, c(C, 4)), (0, c(D, 14)), (1, c(H, 10))]); // T9: S0 wins
    for (k, n) in [(10, 5), (11, 6), (12, 7), (13, 8)].into_iter().enumerate() {
        let (lead, low) = n;
        script.push([
            (0, c(C, lead)),
            (1, c(H, 11 + k)),
            (2, c(D, 10 + k)),
            (3, c(C, low)),
        ]);
    }
    let mut hands: [Vec<Card>; 4] = Default::default();
    for t in &script {
        for (seat, card) in t {
            hands[*seat as usize].push(*card);
        }
    }
    let mut g = Game::with_deal(GameConfig::default(), hands).expect("script is a valid deal");
    ap(&mut g, 1, Action::DashDecision { dash: true });
    ap(&mut g, 2, Action::DashDecision { dash: true });
    ap(&mut g, 3, call(6, Trump::Spades));
    ap(&mut g, 0, Action::Pass);
    assert_eq!(g.phase(), Phase::Confirm { leader: s(3) });
    ap(&mut g, 3, Action::Confirm);
    let ev = ap(&mut g, 0, est(5));
    assert_eq!(
        ev.last(),
        Some(&Event::EstimationDone {
            caller: s(3),
            trump: Trump::Spades,
            total: 11,
            over_under: OverUnder::Under,
            risk: Some(Risk { seat: s(0), level: 1 }),
        })
    );
    let mut all = Vec::new();
    for t in &script {
        for (seat, card) in t {
            all.extend(ap(&mut g, *seat, Action::Play { card: *card }));
        }
    }
    let wins = |x: u8| {
        all.iter()
            .filter(|e| matches!(e, Event::TrickWon { trick, .. } if trick.winner == s(x)))
            .count()
    };
    assert_eq!([wins(0), wins(1), wins(2), wins(3)], [5, 0, 1, 7]);
    let r = scored(&all);
    assert!(!r.saaydeh);
    assert_eq!(g.scores(), [35, 33, -33, -21]);
    assert_eq!(g.phase(), Phase::RoundOver);
    // D5: the next opener is this round's caller S3.
    let ev = g.start_round_with_deal(suits_deal()).expect("next");
    assert!(matches!(ev.first(), Some(Event::RoundStarted { round: 2, opener, .. }) if *opener == s(3)));
}
