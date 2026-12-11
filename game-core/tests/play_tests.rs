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
    // S2 holds only diamonds: anything goes, and no Avoid is emitted while playing (D58).
    let before = g.clone();
    assert_eq!(
        g.apply(s(2), Action::Play { card: c(Suit::Hearts, 5) }),
        Err(GameError::CardNotInHand)
    );
    assert_eq!(g, before);
    let ev = ap(&mut g, 2, Action::Play { card: c(Suit::Diamonds, 2) });
    assert_eq!(ev.len(), 1);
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
        ev.iter().find(|e| matches!(e, Event::EstimationDone { .. })),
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

// ---- D58: Avoid is announced once per round, when play starts ----

const SUITS: [Suit; 4] = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs];

/// Every seat holds 3 or 4 cards of every suit (cards dealt round-robin from a sorted deck).
fn mixed_deal() -> [Vec<Card>; 4] {
    let mut h: [Vec<Card>; 4] = Default::default();
    let mut i = 0;
    for su in SUITS {
        for r in RANKS {
            h[i % 4].push(Card::new(su, r));
            i += 1;
        }
    }
    h
}

fn lacks_a_suit(hand: &[Card]) -> bool {
    SUITS.iter().any(|su| !hand.iter().any(|c| c.suit == *su))
}

/// Gives every `suit` card of `from` to `donor` in exchange for cards from the donor's longest other
/// suit, so the donor keeps every suit and only `from` ends up without `suit`.
fn strip_suit(h: &mut [Vec<Card>; 4], from: usize, donor: usize, suit: Suit) {
    while let Some(pos) = h[from].iter().position(|x| x.suit == suit) {
        let give = h[from].remove(pos);
        let longest = SUITS
            .into_iter()
            .filter(|su| *su != suit)
            .max_by_key(|su| h[donor].iter().filter(|x| x.suit == *su).count())
            .expect("a suit");
        let dpos = h[donor].iter().position(|x| x.suit == longest).expect("donor card");
        let back = h[donor].remove(dpos);
        h[from].push(back);
        h[donor].push(give);
    }
}

/// Non-dash round: S1 calls `4` no trump, everyone else passes and estimates 1. Returns the
/// events of the last estimate (which ends estimation).
fn to_play_start(g: &mut Game) -> Vec<Event> {
    to_play_start_with(g, [1, 1, 1])
}

/// Like `to_play_start`, with the estimates of seats 2, 3 and 0 given.
fn to_play_start_with(g: &mut Game, ests: [u8; 3]) -> Vec<Event> {
    all_continue(g);
    ap(g, 1, call(4, Trump::NoTrump));
    for t in [2, 3, 0] {
        ap(g, t, Action::Pass);
    }
    ap(g, 1, Action::Confirm);
    let mut ev = Vec::new();
    for (t, n) in [2, 3, 0].into_iter().zip(ests) {
        ev = ap(g, t, est(n));
    }
    ev
}

fn avoids(ev: &[Event]) -> Vec<Seat> {
    ev.iter()
        .filter_map(|e| match e {
            Event::Avoid { seat } => Some(*seat),
            _ => None,
        })
        .collect()
}

fn avoid_flags(g: &Game) -> [bool; 4] {
    [0, 1, 2, 3].map(|i| g.view(s(i)).seats[i as usize].avoid)
}

#[test]
fn a_seat_with_no_clubs_is_announced_once_when_play_starts() {
    let mut h = mixed_deal();
    strip_suit(&mut h, 2, 3, Suit::Clubs);
    assert!(h.iter().enumerate().all(|(i, x)| lacks_a_suit(x) == (i == 2)), "fixture: only S2 lacks a suit");
    let mut g = Game::with_deal(GameConfig::default(), h).expect("deal");
    let ev = to_play_start(&mut g);
    assert!(ev.iter().find(|e| matches!(e, Event::EstimationDone { .. })).is_some());
    assert_eq!(avoids(&ev), vec![s(2)]);
    let done = ev.iter().position(|e| matches!(e, Event::EstimationDone { .. }));
    let avoid = ev.iter().position(|e| matches!(e, Event::Avoid { .. }));
    assert!(done.is_some() && done < avoid, "Avoid follows EstimationDone");
    assert_eq!(avoid_flags(&g), [false, false, true, false]);
    // The flag stays through the whole first trick, even for a seat that has played.
    let mut played = Vec::new();
    while g.view(s(0)).round_tricks.is_empty() {
        let t = g.to_act().expect("turn");
        let a = *g.legal_actions(t).first().expect("legal");
        let ev = g.apply(t, a).expect("play");
        assert!(avoids(&ev).is_empty(), "no Avoid while playing");
        played.push(t);
        if g.view(s(0)).round_tricks.is_empty() {
            assert_eq!(avoid_flags(&g), [false, false, true, false]);
        }
    }
    // Trick 1 is complete: the badge is gone and never comes back this round.
    assert_eq!(avoid_flags(&g), [false; 4]);
    let rest = play_out(&mut g);
    assert!(avoids(&rest).is_empty());
}

#[test]
fn running_out_of_a_suit_later_is_never_announced() {
    let h = mixed_deal();
    assert!(h.iter().all(|x| !lacks_a_suit(x)));
    let mut g = Game::with_deal(GameConfig::default(), h).expect("deal");
    let ev = to_play_start(&mut g);
    assert!(avoids(&ev).is_empty());
    assert_eq!(avoid_flags(&g), [false; 4]);
    let all = play_out(&mut g);
    assert!(avoids(&all).is_empty(), "failing to follow later gives no Avoid");
}

#[test]
fn two_void_seats_give_two_events_in_seat_order() {
    let mut h = mixed_deal();
    strip_suit(&mut h, 3, 0, Suit::Clubs);
    strip_suit(&mut h, 2, 1, Suit::Hearts);
    assert!(h[0..2].iter().all(|x| !lacks_a_suit(x)) && lacks_a_suit(&h[2]) && lacks_a_suit(&h[3]));
    let mut g = Game::with_deal(GameConfig::default(), h).expect("deal");
    let ev = to_play_start(&mut g);
    assert_eq!(avoids(&ev), vec![s(2), s(3)]);
    assert_eq!(avoid_flags(&g), [false, false, true, true]);
}

#[test]
fn a_dasher_with_a_void_is_announced() {
    let mut h = mixed_deal();
    strip_suit(&mut h, 1, 0, Suit::Spades);
    let mut g = Game::with_deal(GameConfig::default(), h).expect("deal");
    // S1 (the opener) Dashes and has no spades; S2, S3, S0 continue; S2 calls, the rest pass.
    ap(&mut g, 1, Action::DashDecision { dash: true });
    for t in [2, 3, 0] {
        ap(&mut g, t, Action::DashDecision { dash: false });
    }
    ap(&mut g, 2, call(4, Trump::NoTrump));
    for t in [3, 0] {
        ap(&mut g, t, Action::Pass);
    }
    ap(&mut g, 2, Action::Confirm);
    let mut ev = Vec::new();
    for t in [3, 0] {
        ev = ap(&mut g, t, est(1));
    }
    assert_eq!(avoids(&ev), vec![s(1)]);
    assert!(avoid_flags(&g)[1]);
}

#[test]
fn a_color_round_announces_from_the_dealt_hands() {
    // Thirteen void rounds, then round 14 (color): estimation starts at once.
    let mut g = Game::with_deal(GameConfig::default(), suits_deal()).expect("deal");
    for _ in 0..13 {
        void_round(&mut g);
        g.start_round_with_deal(suits_deal()).expect("next");
    }
    assert_eq!(g.round(), 14);
    let mut ev = Vec::new();
    while matches!(g.phase(), Phase::Estimation { .. }) {
        let t = g.to_act().expect("turn");
        ev = g.apply(t, est(if t == s(2) { 1 } else { 0 })).expect("estimate");
    }
    assert_eq!(avoids(&ev), vec![s(0), s(1), s(2), s(3)], "suits_deal: every seat holds one suit");
}

#[test]
fn a_void_round_announces_nothing() {
    let mut g = game();
    let mut all = Vec::new();
    all_continue(&mut g);
    for _ in 0..4 {
        let t = g.to_act().expect("turn");
        all.extend(g.apply(t, Action::Pass).expect("pass"));
    }
    assert_eq!(g.phase(), Phase::RoundOver);
    assert!(avoids(&all).is_empty());
    assert_eq!(avoid_flags(&g), [false; 4]);
}

// ---- D61: standing follows the totals, which change only when a scored round ends ----

fn standing_row(g: &Game) -> Vec<Option<game_core::Standing>> {
    g.view(s(0)).seats.iter().map(|x| x.standing).collect()
}

#[test]
fn standing_is_none_before_a_scored_round_then_set_at_round_end_and_unchanged_by_a_void_round() {
    let mut g = Game::with_deal(GameConfig::default(), mixed_deal()).expect("deal");
    assert_eq!(standing_row(&g), vec![None; 4], "pre-game: all zero, nobody marked");
    // Seat 2 estimates the 2 tricks it will take, so the round is not a saaydeh and totals separate.
    let ev = to_play_start_with(&mut g, [2, 1, 1]);
    assert!(ev.iter().all(|e| !matches!(e, Event::RoundScored { .. })));
    assert_eq!(standing_row(&g), vec![None; 4], "mid-round: unchanged");
    let ev = play_out(&mut g);
    let result = scored(&ev);
    let totals = g.scores();
    assert_eq!(totals.to_vec(), result.scores_after);
    let row = standing_row(&g);
    let max = totals.iter().max().copied().unwrap_or(0);
    let min = totals.iter().min().copied().unwrap_or(0);
    assert_ne!(max, min, "the fixture round must separate the totals");
    for i in 0..4 {
        let want = if totals[i] == max {
            Some(game_core::Standing::King)
        } else if totals[i] == min {
            Some(game_core::Standing::Kouz)
        } else {
            None
        };
        assert_eq!(row[i], want, "seat {i}");
    }
    // A void round changes nothing.
    g.start_round_with_deal(mixed_deal()).expect("next round");
    assert_eq!(standing_row(&g), row, "new round, mid-round");
    void_round(&mut g);
    assert_eq!(g.scores(), totals);
    assert_eq!(standing_row(&g), row, "after a void round");
}
