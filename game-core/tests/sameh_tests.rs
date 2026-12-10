//! SamehTheBot policy (A) and the round action log (AD51).
use game_core::ai::sameh::{decide, Params};
use game_core::{ai, Action, Game, GameConfig, Phase, Seat};
use rand_chacha::rand_core::SeedableRng;
use rand_chacha::ChaCha20Rng;

const SAMEH: usize = 1;

fn seed(n: u8, round: u8) -> [u8; 32] {
    let mut s = [n; 32];
    s[0] = round;
    s
}

fn sameh_move(g: &Game, who: Seat) -> Action {
    let v = g.view(who);
    decide(&v, g.round_actions(), &Params::playbook()).expect("a move").action
}

/// Plays a full game, Sameh in seat 1, Expert elsewhere. Returns how often his move differs
/// from Expert's at his own decisions.
fn play(n: u8) -> usize {
    let mut g = Game::new(GameConfig::default(), seed(n, 0));
    let mut rngs: Vec<ChaCha20Rng> =
        (0..4u64).map(|i| ChaCha20Rng::seed_from_u64(u64::from(n) * 10 + i)).collect();
    let mut differs = 0;
    let mut steps = 0;
    while g.phase() != Phase::GameOver {
        steps += 1;
        assert!(steps < 5000);
        if g.phase() == Phase::RoundOver {
            g.start_round(seed(n, g.round())).unwrap();
            continue;
        }
        let who = g.to_act().unwrap();
        let view = g.view(who);
        let a = if who.index() == SAMEH {
            let m = sameh_move(&g, who);
            let mut r = ChaCha20Rng::seed_from_u64(1);
            if ai::decide(&view, &mut r) != Some(m) {
                differs += 1;
            }
            m
        } else {
            ai::decide(&view, &mut rngs[who.index()]).unwrap()
        };
        assert!(view.legal_actions.contains(&a), "illegal {a:?}");
        g.apply(who, a).expect("legal move applies");
    }
    differs
}

#[test]
fn twenty_full_games_are_legal() {
    for n in 1..=20 {
        play(n);
    }
}

#[test]
fn same_inputs_same_move() {
    let g = Game::new(GameConfig::default(), seed(3, 0));
    let who = g.to_act().unwrap();
    let v = g.view(who);
    let a = decide(&v, g.round_actions(), &Params::playbook()).unwrap();
    let b = decide(&v, g.round_actions(), &Params::with_budget(0.0)).unwrap();
    assert_eq!(a.action, b.action);
}

#[test]
fn not_a_relabelled_expert() {
    let total: usize = (30..35).map(play).sum();
    assert!(total > 0, "his choices never differ from Expert's");
}

#[test]
fn none_when_nothing_is_legal() {
    let g = Game::new(GameConfig::default(), seed(3, 0));
    let not_me = Seat::new(((g.to_act().unwrap().index() + 1) % 4) as u8).unwrap();
    let v = g.view(not_me);
    assert!(v.legal_actions.is_empty());
    assert!(decide(&v, &[], &Params::playbook()).is_none());
}

#[test]
fn round_actions_replay_reproduces_the_view() {
    let s0 = seed(7, 0);
    let mut g = Game::new(GameConfig::default(), s0);
    assert!(g.round_actions().is_empty());
    for step in 0..40 {
        let Some(who) = g.to_act() else { break };
        let a = g.safe_action(who).unwrap();
        g.apply(who, a).unwrap();
        if step % 7 == 0 {
            let mut fresh = Game::new(GameConfig::default(), s0);
            for (s, act) in g.round_actions().to_vec() {
                fresh.apply(s, act).unwrap();
            }
            for s in Seat::ALL {
                assert_eq!(fresh.view(s), g.view(s));
            }
            assert_eq!(fresh.round_actions(), g.round_actions());
        }
    }
}

#[test]
fn log_is_empty_after_a_deal_and_ignores_rejected_actions() {
    let mut g = Game::new(GameConfig::default(), seed(9, 0));
    let who = g.to_act().unwrap();
    let wrong = Seat::new(((who.index() + 1) % 4) as u8).unwrap();
    assert!(g.apply(wrong, Action::Pass).is_err());
    assert!(g.round_actions().is_empty());
    let a = g.safe_action(who).unwrap();
    g.apply(who, a).unwrap();
    assert_eq!(g.round_actions(), &[(who, a)]);
    let before = g.round_actions().to_vec();
    assert!(g.apply(wrong, Action::Pass).is_err());
    assert_eq!(g.round_actions(), before.as_slice());
    while g.phase() != Phase::RoundOver {
        let w = g.to_act().unwrap();
        let a = g.safe_action(w).unwrap();
        g.apply(w, a).unwrap();
    }
    assert!(!g.round_actions().is_empty());
    g.start_round(seed(9, 1)).unwrap();
    assert!(g.round_actions().is_empty());
}

#[test]
fn budget_zero_is_the_playbook_and_budget_one_is_default() {
    use game_core::ai::sameh::{playbook::playbook_action, Decider};
    let p = Params::with_budget(1.0);
    let d = Params::default();
    assert_eq!((p.budget, p.samples_play, p.samples_bid), (d.budget, d.samples_play, d.samples_bid));
    assert_eq!(Params::playbook().budget, 0.0);
    let mut g = Game::new(GameConfig::default(), seed(3, 0));
    let mut checked = 0;
    while checked < 40 && g.phase() != Phase::GameOver {
        if g.phase() == Phase::RoundOver {
            g.start_round(seed(3, g.round())).unwrap();
            continue;
        }
        let who = g.to_act().unwrap();
        let v = g.view(who);
        let m = decide(&v, g.round_actions(), &Params::with_budget(0.0)).unwrap();
        assert_eq!(m.decider, Decider::Playbook);
        if let Some(pb) = playbook_action(&v) {
            assert_eq!(m.action, pb);
        }
        let mut r = ChaCha20Rng::seed_from_u64(5);
        g.apply(who, ai::decide(&v, &mut r).unwrap()).unwrap();
        checked += 1;
    }
}

#[test]
fn search_games_are_legal_and_search_decides_some_moves() {
    use game_core::ai::sameh::Decider;
    let params = Params::with_budget(0.1);
    let mut g = Game::new(GameConfig::default(), seed(8, 0));
    let mut rngs: Vec<ChaCha20Rng> = (0..4u64).map(|i| ChaCha20Rng::seed_from_u64(80 + i)).collect();
    let mut searched = 0;
    let mut steps = 0;
    while g.phase() != Phase::GameOver {
        steps += 1;
        assert!(steps < 5000);
        if g.phase() == Phase::RoundOver {
            g.start_round(seed(8, g.round())).unwrap();
            continue;
        }
        let who = g.to_act().unwrap();
        let v = g.view(who);
        let a = if who.index() == SAMEH {
            let m = decide(&v, g.round_actions(), &params).unwrap();
            assert_eq!(m.action, decide(&v, g.round_actions(), &params).unwrap().action);
            searched += usize::from(m.decider == Decider::Search);
            m.action
        } else {
            ai::decide(&v, &mut rngs[who.index()]).unwrap()
        };
        assert!(v.legal_actions.contains(&a));
        g.apply(who, a).unwrap();
    }
    assert!(searched > 50, "only {searched} searched moves");
}

// ---- Opponents unlike Expert -------------------------------------------------------------

use game_core::ai::sameh::Decider;
use rand::Rng;
use std::time::{Duration, Instant};

#[derive(Clone, Copy)]
enum Opp {
    /// Uniform over legal actions: raises, dashes and Super Calls occur.
    Random,
    /// Lowest legal call while its number is at most 8, else Pass (long auctions).
    LowCalls,
}

struct Stats {
    moves: usize,
    fallback: usize,
    worst: Duration,
}

fn opp_action(kind: Opp, view: &game_core::PlayerView, rng: &mut ChaCha20Rng) -> Action {
    match kind {
        Opp::Random => view.legal_actions[rng.gen_range(0..view.legal_actions.len())],
        Opp::LowCalls => {
            if matches!(view.phase, Phase::Auction { .. }) {
                let low = view
                    .legal_actions
                    .iter()
                    .filter_map(|a| match a {
                        Action::Call { call } if call.num <= 8 => Some(*call),
                        _ => None,
                    })
                    .min();
                return low.map_or(Action::Pass, |call| Action::Call { call });
            }
            ai::decide(view, rng).expect("expert move")
        }
    }
}

fn play_vs(n: u8, kind: Opp, budget: f64) -> Stats {
    let params = Params::with_budget(budget);
    let mut g = Game::new(GameConfig::default(), seed(n, 0));
    let mut rng = ChaCha20Rng::seed_from_u64(u64::from(n) + 900);
    let mut st = Stats { moves: 0, fallback: 0, worst: Duration::ZERO };
    let mut steps = 0;
    while g.phase() != Phase::GameOver {
        steps += 1;
        assert!(steps < 8000, "no progress");
        if g.phase() == Phase::RoundOver {
            g.start_round(seed(n, g.round())).unwrap();
            continue;
        }
        let who = g.to_act().unwrap();
        let view = g.view(who);
        let a = if who.index() == SAMEH {
            let t = Instant::now();
            let m = decide(&view, g.round_actions(), &params).expect("a move");
            st.worst = st.worst.max(t.elapsed());
            st.moves += 1;
            if m.decider == Decider::Fallback {
                st.fallback += 1;
            }
            m.action
        } else {
            opp_action(kind, &view, &mut rng)
        };
        assert!(view.legal_actions.contains(&a), "illegal {a:?}");
        g.apply(who, a).expect("legal move applies");
    }
    st
}

fn check(st: &Stats) {
    assert!(st.moves > 0);
    assert!(st.fallback * 20 < st.moves, "fallback {} of {}", st.fallback, st.moves);
}

#[test]
fn random_opponents_three_games() {
    for n in 40..43 {
        check(&play_vs(n, Opp::Random, 0.02));
    }
}

#[test]
fn long_auctions_one_game() {
    let budget = std::env::var("SAMEH_TEST_BUDGET").ok().and_then(|v| v.parse().ok()).unwrap_or(0.02);
    let st = play_vs(50, Opp::LowCalls, budget);
    check(&st);
    eprintln!("worst decision {:?} over {} moves (budget {budget})", st.worst, st.moves);
}
