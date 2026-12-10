//! SamehTheBot's game record (G1).
use game_core::ai::sameh::{decide, Params};
use game_core::ai::sameh_record::{GameRecord, Outcome, Source};
use game_core::scoring::FinalResult;
use game_core::{ai, Action, Card, Game, GameConfig, Phase, Seat};
use rand_chacha::rand_core::SeedableRng;
use rand_chacha::ChaCha20Rng;

const SEAT: usize = 1;

fn seed(n: u8, round: u8) -> [u8; 32] {
    let mut s = [n; 32];
    s[0] = round;
    s
}

fn me() -> Seat {
    Seat::new(SEAT as u8).unwrap()
}

fn new_record() -> GameRecord {
    GameRecord::new("id1".into(), "2026-12-10T00:00:00Z".into(), Source::Offline, "playbook-v1", false, me())
}

/// Plays a full game, recording each round. Returns the record and every dealt hand per round
/// of all seats, to check for leaks.
fn play(n: u8) -> (GameRecord, Vec<[Vec<Card>; 4]>) {
    let (rec, deals, _) = play_logged(n);
    (rec, deals)
}

/// Like [`play`], also returning his entries of `round_actions()` at the end of each round.
type Logged = (GameRecord, Vec<[Vec<Card>; 4]>, Vec<Vec<Action>>);

fn play_logged(n: u8) -> Logged {
    let mut g = Game::new(GameConfig::default(), seed(n, 0));
    let mut rec = new_record();
    let mut rngs: Vec<ChaCha20Rng> =
        (0..4u64).map(|i| ChaCha20Rng::seed_from_u64(u64::from(n) * 10 + i)).collect();
    let mut deals = Vec::new();
    let mut logs: Vec<Vec<Action>> = Vec::new();
    let mine = |g: &Game| -> Vec<Action> {
        g.round_actions().iter().filter(|(s, _)| *s == me()).map(|(_, a)| *a).collect()
    };
    let snap = |g: &Game| Seat::ALL.map(|s| g.view(s).hand);
    deals.push(snap(&g));
    loop {
        match g.phase() {
            Phase::GameOver => {
                rec.add_round(&g.view(me()), g.round_actions());
                logs.push(mine(&g));
                return (rec, deals, logs);
            }
            Phase::RoundOver => {
                rec.add_round(&g.view(me()), g.round_actions());
                logs.push(mine(&g));
                g.start_round(seed(n, g.round())).unwrap();
                deals.push(snap(&g));
            }
            _ => {
                let who = g.to_act().unwrap();
                let v = g.view(who);
                let a = if who == me() {
                    decide(&v, g.round_actions(), &Params::playbook()).unwrap().action
                } else {
                    ai::decide(&v, &mut rngs[who.index()]).unwrap()
                };
                g.apply(who, a).unwrap();
            }
        }
    }
}

#[test]
fn full_game_has_18_rounds_of_his_own_data() {
    let (rec, deals) = play(1);
    assert_eq!(rec.rounds.len(), 18);
    assert_ne!(rec.outcome, Outcome::Unfinished);
    assert!(rec.final_result.is_some());
    for (r, dealt) in rec.rounds.iter().zip(&deals) {
        assert_eq!(r.hand.len(), 13);
        let mut d = r.hand.clone();
        d.dedup();
        assert_eq!(d.len(), 13, "distinct");
        let mut mine = dealt[SEAT].clone();
        let mut got = r.hand.clone();
        mine.sort_by_key(|c| (c.suit as u8, c.rank as u8));
        got.sort_by_key(|c| (c.suit as u8, c.rank as u8));
        assert_eq!(mine, got, "round {}", r.round);
    }
}

#[test]
fn json_has_no_card_outside_his_hand_and_no_names_or_seed() {
    for n in [1u8, 2, 3] {
        let (rec, deals) = play(n);
        let json = serde_json::to_string(&rec).unwrap();
        let v: serde_json::Value = serde_json::from_str(&json).unwrap();
        for (i, round) in v["rounds"].as_array().unwrap().iter().enumerate() {
            let mine: Vec<Card> = serde_json::from_value(round["hand"].clone()).unwrap();
            // Every card object appearing anywhere in the round must be one of his own.
            let text = round.to_string();
            for seat in Seat::ALL.into_iter().filter(|s| *s != me()) {
                for c in &deals[i][seat.index()] {
                    let needle = serde_json::to_string(c).unwrap();
                    assert!(
                        mine.contains(c) || !text.contains(&needle),
                        "round {} leaks {needle}",
                        i + 1
                    );
                }
            }
        }
        for k in ["seed", "commitment", "user", "name", "room"] {
            assert!(!json.to_lowercase().contains(k), "unexpected key {k}");
        }
    }
}

#[test]
fn actions_are_only_his() {
    let (rec, _, logs) = play_logged(4);
    assert_eq!(rec.rounds.len(), logs.len());
    for (r, want) in rec.rounds.iter().zip(&logs) {
        assert_eq!(&r.actions, want, "round {}", r.round);
    }
    assert!(rec.rounds.iter().any(|r| !r.actions.is_empty()));
}

#[test]
fn a_void_round_has_no_result_and_13_cards() {
    for n in 1..=30u8 {
        let (rec, _) = play(n);
        if let Some(r) = rec.rounds.iter().find(|r| r.result.is_none()) {
            assert_eq!(r.hand.len(), 13);
            return;
        }
    }
    panic!("no void round in 30 games");
}

#[test]
fn outcome_from_winners() {
    let fin = |w: Vec<u8>| FinalResult {
        scores: vec![0; 4],
        winners: w.into_iter().map(|i| Seat::new(i).unwrap()).collect(),
    };
    // Re-derive through add_round on a constructed final view.
    let mut g = Game::new(GameConfig::default(), seed(5, 0));
    let mut rngs = ChaCha20Rng::seed_from_u64(1);
    while g.phase() != Phase::RoundOver {
        let w = g.to_act().unwrap();
        let a = ai::decide(&g.view(w), &mut rngs).unwrap();
        g.apply(w, a).unwrap();
    }
    for (winners, want) in [
        (vec![1], Outcome::Win),
        (vec![1, 2], Outcome::Tie),
        (vec![0], Outcome::Loss),
    ] {
        let mut view = g.view(me());
        view.phase = Phase::GameOver;
        view.final_result = Some(fin(winners));
        let mut rec = new_record();
        rec.add_round(&view, g.round_actions());
        assert_eq!(rec.outcome, want);
    }
}

#[test]
fn abandoned_game_stays_unfinished_and_add_round_is_idempotent() {
    let mut g = Game::new(GameConfig::default(), seed(6, 0));
    let mut rec = new_record();
    rec.add_round(&g.view(me()), g.round_actions());
    assert!(rec.rounds.is_empty(), "mid-round is ignored");
    let mut rng = ChaCha20Rng::seed_from_u64(2);
    while g.phase() != Phase::RoundOver {
        let w = g.to_act().unwrap();
        let a = ai::decide(&g.view(w), &mut rng).unwrap();
        g.apply(w, a).unwrap();
    }
    rec.add_round(&g.view(me()), g.round_actions());
    rec.add_round(&g.view(me()), g.round_actions());
    assert_eq!(rec.rounds.len(), 1);
    assert_eq!(rec.outcome, Outcome::Unfinished);
    assert!(rec.final_result.is_none());
}
