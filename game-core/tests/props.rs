//! Property tests (M1 invariants 1-8). Case count: `PROPTEST_CASES` if set, else
//! `LOCAL_CASES` (AD15, AD25). CI runs these in a separate `--release` step.
use game_core::{
    Action, Call, Card, CompletedTrick, Event, Game, GameConfig, Phase, Rank, Seat, Suit, Trump,
};
use game_core::fairness::{audit_deal, commitment, seed_from_hex, to_hex};
use proptest::prelude::*;
use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha20Rng;

/// Upper bound on actions in one full game (invariant 1).
const MAX_ACTIONS: usize = 3000;
/// Cases per property when `PROPTEST_CASES` is unset: a quick local smoke run
/// (~0.3 s per case in debug). CI sets `PROPTEST_CASES` explicitly (AD25).
const LOCAL_CASES: u32 = 16;

/// Proptest config: `PROPTEST_CASES` wins, otherwise `LOCAL_CASES`.
fn config() -> ProptestConfig {
    let cases = std::env::var("PROPTEST_CASES")
        .ok()
        .and_then(|v| v.parse().ok())
        .unwrap_or(LOCAL_CASES);
    ProptestConfig { cases, ..ProptestConfig::default() }
}
const SUITS: [Suit; 4] = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs];
const RANKS: [Rank; 13] = [
    Rank::Two, Rank::Three, Rank::Four, Rank::Five, Rank::Six, Rank::Seven, Rank::Eight,
    Rank::Nine, Rank::Ten, Rank::Jack, Rank::Queen, Rank::King, Rank::Ace,
];
const TRUMPS: [Trump; 5] = [Trump::Clubs, Trump::Diamonds, Trump::Hearts, Trump::Spades, Trump::NoTrump];

fn seat(i: u8) -> Seat {
    Seat::new(i % 4).expect("seat in range")
}

fn round_seed(seed: [u8; 32], round: u8) -> [u8; 32] {
    let mut s = seed;
    s[31] = s[31].wrapping_add(round).wrapping_mul(31).wrapping_add(7);
    s[0] ^= round;
    s
}

/// A random action of any kind (mostly illegal), for invariants 5 and 6.
fn random_action(rng: &mut ChaCha20Rng) -> Action {
    match rng.gen_range(0..8) {
        0 => Action::DashDecision { dash: rng.gen() },
        1 => Action::Call { call: Call { num: rng.gen_range(0..16), trump: TRUMPS[rng.gen_range(0..5)] } },
        2 => Action::Pass,
        3 => Action::Confirm,
        4 => Action::Raise { num: rng.gen_range(0..16) },
        5 | 6 => Action::Estimate {
            num: rng.gen_range(0..16),
            super_trump: if rng.gen() { Some(TRUMPS[rng.gen_range(0..5)]) } else { None },
        },
        _ => Action::Play { card: Card::new(SUITS[rng.gen_range(0..4)], RANKS[rng.gen_range(0..13)]) },
    }
}

fn hand_total(g: &Game) -> usize {
    Seat::ALL.iter().map(|s| g.view(*s).hand.len()).sum()
}

/// Result of a full random game.
struct Played {
    game: Game,
    events: Vec<Event>,
    actions: usize,
}

/// Plays a whole game choosing a random action kind, then a random legal action of that kind,
/// checking invariants on the way.
fn play_game(seed: [u8; 32], pick_seed: u64, checks: bool) -> Played {
    let mut rng = ChaCha20Rng::seed_from_u64(pick_seed);
    let mut g = Game::new(GameConfig::default(), round_seed(seed, 0));
    let mut events = Vec::new();
    let mut actions = 0usize;
    let mut tricks_in_round = 0usize;
    let mut score_sum = [0i32; 4];
    let mut dealt = dealt_hands(&g);
    let mut round_tricks: Vec<CompletedTrick> = Vec::new();
    while g.phase() != Phase::GameOver {
        assert!(actions <= MAX_ACTIONS, "game exceeded {MAX_ACTIONS} actions");
        if g.phase() == Phase::RoundOver {
            let ev = g.start_round(round_seed(seed, g.round())).expect("start_round");
            events.extend(ev);
            dealt = dealt_hands(&g);
            round_tricks.clear();
            continue;
        }
        let who = g.to_act().expect("a decision is pending");
        if checks { assert!([1u8, 2, 4].contains(&g.view(who).multiplier), "multiplier"); }
        let legal = g.legal_actions(who);
        assert!(!legal.is_empty(), "decision pending but no legal action");

        // Invariant 6: safe_action is legal; only the seat to act has one.
        let safe = g.safe_action(who).expect("safe action for the seat to act");
        assert!(legal.contains(&safe), "safe_action {safe:?} not legal");
        for s in Seat::ALL.into_iter().filter(|s| *s != who) {
            assert!(g.safe_action(s).is_none() && g.legal_actions(s).is_empty());
        }

        // Invariants 5 and 6: a random action succeeds iff it is legal, and Err changes nothing.
        if checks {
        let (probe_seat, probe) = (seat(rng.gen()), random_action(&mut rng));
        let mut probe_game = g.clone();
        let res = probe_game.apply(probe_seat, probe);
        let is_legal = probe_seat == who && legal.contains(&probe);
        assert_eq!(res.is_ok(), is_legal, "apply/legal_actions disagree on {probe:?} by {probe_seat:?}");
        if res.is_err() {
            assert_eq!(probe_game, g, "Err changed the game");
        }

        }
        // Invariant 7: views are redacted.
        if checks && actions.is_multiple_of(6) {
            check_views(&g);
        }

        // Pick an action kind uniformly, then a member: a uniform pick over ~50 auction Calls
        // would almost never Pass, Confirm or Dash.
        let mut kinds = Vec::new();
        for d in legal.iter().map(std::mem::discriminant) {
            if !kinds.contains(&d) {
                kinds.push(d);
            }
        }
        let kind = kinds[rng.gen_range(0..kinds.len())];
        let pool: Vec<Action> =
            legal.iter().copied().filter(|a| std::mem::discriminant(a) == kind).collect();
        let action = pool[rng.gen_range(0..pool.len())];
        let before = if checks { hand_total(&g) } else { 0 };
        let ev = g.apply(who, action).expect("legal action applies");
        actions += 1;
        let played = ev.iter().filter(|e| matches!(e, Event::CardPlayed { .. })).count();
        // Invariant 2: hands shrink by one per card played.
        if checks {
            assert_eq!(before - hand_total(&g), played);
        }
        if checks {
            check_fairness(&g, &ev, &round_seed(seed, g.round() - 1), &dealt, &mut round_tricks);
        }
        for e in &ev {
            match e {
                Event::TrickWon { .. } => tricks_in_round += 1,
                Event::EstimationDone { total, risk, .. } => {
                    // Invariant 3.
                    assert_ne!(*total, 13);
                    let diff = u8::try_from((i16::from(*total) - 13).abs()).expect("small");
                    match risk {
                        Some(r) => {
                            assert!(diff >= 2 && (1..=3).contains(&r.level));
                            assert_eq!(r.level, (diff / 2).min(3));
                        }
                        None => assert!(diff < 2),
                    }
                }
                Event::RoundScored { result } => {
                    assert_eq!(tricks_in_round, 13, "RoundScored must follow 13 TrickWon");
                    tricks_in_round = 0;
                    assert_eq!(result.players.iter().map(|p| u32::from(p.tricks)).sum::<u32>(), 13);
                    // Invariant 4.
                    assert!([1, 2, 4].contains(&result.multiplier));
                    assert!([1, 2, 4].contains(&result.next_multiplier));
                    for p in &result.players {
                        score_sum[p.seat.index()] += p.total;
                    }
                    assert_eq!(g.scores(), score_sum, "scores != sum of round totals");
                }
                Event::RoundVoid { next_multiplier, .. } => {
                    assert_eq!(tricks_in_round, 0);
                    assert!([2, 4].contains(next_multiplier));
                }
                _ => {}
            }
        }
        events.extend(ev);
    }
    Played { game: g, events, actions }
}

/// Hands of every seat at the deal, from the views.
fn dealt_hands(g: &Game) -> Vec<Vec<Card>> {
    Seat::ALL.iter().map(|s| g.view(*s).hand).collect()
}

/// AD38 invariants for one action's events: the round seed is absent from every view and event
/// until `DealRevealed`; `DealRevealed` follows `RoundScored`/`RoundVoid` directly, matches
/// every seat's view commitment and passes `audit_deal` for all seats.
fn check_fairness(
    g: &Game,
    ev: &[Event],
    seed: &[u8; 32],
    dealt: &[Vec<Card>],
    tricks: &mut Vec<CompletedTrick>,
) {
    let hex = to_hex(seed);
    let revealed = ev.iter().position(|e| matches!(e, Event::DealRevealed { .. }));
    let visible = revealed.map_or(ev.len(), |i| i);
    for e in &ev[..visible] {
        assert!(!serde_json::to_string(e).expect("event json").contains(&hex), "seed in event");
        if let Event::TrickWon { trick, .. } = e {
            tricks.push(trick.clone());
        }
    }
    for s in Seat::ALL {
        let v = g.view(s);
        let json = serde_json::to_string(&v).expect("view json");
        assert!(!json.contains(&hex), "seed in view of {s:?}");
        assert_eq!(v.deal_commitment.as_deref(), Some(commitment(seed).as_str()));
    }
    let Some(i) = revealed else { return };
    assert!(i > 0 && matches!(ev[i - 1], Event::RoundScored { .. } | Event::RoundVoid { .. }));
    assert!(ev[i + 1..].iter().all(|e| matches!(e, Event::GameOver { .. })));
    let Event::DealRevealed { seed: shown, commitment: c, .. } = &ev[i] else { return };
    assert_eq!(seed_from_hex(shown).expect("hex"), *seed);
    for s in Seat::ALL {
        assert_eq!(g.view(s).deal_commitment.as_deref(), Some(c.as_str()));
        let a = audit_deal(seed, c, s, Some(&dealt[s.index()]), tricks);
        assert!(a.commitment_ok && a.hand_ok == Some(true) && a.plays_ok, "audit {s:?}: {a:?}");
    }
}

/// Invariant 7 for every seat: own hand only, counts match, JSON leaks no other hand.
fn check_views(g: &Game) {
    let views: Vec<_> = Seat::ALL.iter().map(|s| g.view(*s)).collect();
    for (i, v) in views.iter().enumerate() {
        assert_eq!(v.seat.index(), i);
        for (j, info) in v.seats.iter().enumerate() {
            assert_eq!(usize::from(info.card_count), views[j].hand.len());
        }
        let json = serde_json::to_string(v).expect("serialize view");
        for (j, other) in views.iter().enumerate().filter(|(j, _)| *j != i) {
            for c in &other.hand {
                let needle = serde_json::to_string(c).expect("serialize card");
                assert!(!json.contains(&needle), "view of seat {i} leaks {c:?} of seat {j}");
            }
        }
    }
}

proptest! {
    #![proptest_config(config())]

    /// Invariants 1-7: random legal games reach GameOver at round 18.
    #[test]
    fn random_games_hold_all_invariants(seed in any::<[u8; 32]>(), pick_seed in any::<u64>()) {
        let mut p = play_game(seed, pick_seed, true);
        prop_assert_eq!(p.game.phase(), Phase::GameOver);
        prop_assert_eq!(p.game.round(), 18);
        prop_assert!(p.actions <= MAX_ACTIONS);
        let fr = p.game.final_result().expect("final result");
        prop_assert_eq!(&fr.scores[..], &p.game.scores()[..]);
        let max = *p.game.scores().iter().max().expect("scores");
        prop_assert!(fr.winners.iter().all(|w| p.game.scores()[w.index()] == max));
        prop_assert!(!fr.winners.is_empty());
        prop_assert!(p.game.apply(seat(0), Action::Pass).is_err());
    }

    /// Invariant 8: same seeds and picks give the same event log, game and scores.
    #[test]
    fn same_seeds_same_game(seed in any::<[u8; 32]>(), pick_seed in any::<u64>()) {
        let a = play_game(seed, pick_seed, false);
        let b = play_game(seed, pick_seed, false);
        prop_assert_eq!(&a.events, &b.events);
        prop_assert_eq!(&a.game, &b.game);
        prop_assert_eq!(a.game.scores(), b.game.scores());
    }
}
