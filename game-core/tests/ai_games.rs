//! All-bot harness (M2-T4): legality, determinism and a passive-play sanity check.
use game_core::ai::decide;
use game_core::{Action, Game, GameConfig, Phase, Seat};
use rand::SeedableRng;
use rand_chacha::ChaCha20Rng;

const DEFAULT_GAMES: u64 = 1000;
const MAX_ACTIONS: usize = 3000;

fn games() -> u64 {
    std::env::var("AI_GAMES").ok().and_then(|v| v.parse().ok()).unwrap_or(DEFAULT_GAMES)
}

fn seed(g: u64) -> [u8; 32] {
    let mut s = [0u8; 32];
    s[..8].copy_from_slice(&g.to_le_bytes());
    s
}

fn derive(g: u64, round: u8) -> [u8; 32] {
    let mut s = seed(g);
    s[8] = round;
    s[9] = 0xA5;
    s
}

/// Plays one game; `bot(seat)` says whether a seat uses the bot (else `safe_action`).
fn play(g: u64, bot: impl Fn(usize) -> bool) -> (Game, Vec<(usize, Action)>) {
    let mut game = Game::new(GameConfig::default(), seed(g));
    let mut rngs: Vec<ChaCha20Rng> = (0..4u64).map(|s| ChaCha20Rng::seed_from_u64(g * 4 + s)).collect();
    let mut log = Vec::new();
    loop {
        if let Some(seat) = game.to_act() {
            let i = seat.index();
            let a = if bot(i) {
                decide(&game.view(seat), &mut rngs[i]).expect("bot returned no action")
            } else {
                game.safe_action(seat).expect("safe action")
            };
            if let Err(e) = game.apply(seat, a) {
                panic!("game {g}: illegal {a:?} by seat {i}: {e:?}");
            }
            log.push((i, a));
            assert!(log.len() <= MAX_ACTIONS, "game {g}: too many actions");
        } else {
            match game.phase() {
                Phase::GameOver => break,
                Phase::RoundOver => {
                    let r = game.round();
                    game.start_round(derive(g, r)).expect("start_round");
                }
                other => panic!("game {g}: stuck in {other:?}"),
            }
        }
    }
    assert_eq!(game.round(), 18);
    (game, log)
}

#[test]
fn all_bot_games_are_legal() {
    for g in 0..games() {
        play(g, |_| true);
    }
}

#[test]
fn bot_games_are_deterministic() {
    for g in 0..20 {
        let (g1, l1) = play(g, |_| true);
        let (g2, l2) = play(g, |_| true);
        assert_eq!(l1, l2, "game {g} logs differ");
        assert_eq!(g1, g2, "game {g} final state differs");
    }
}

#[test]
fn bots_beat_safe_players() {
    let (mut bots, mut safe) = (0i64, 0i64);
    for g in 0..200 {
        let (game, _) = play(g, |s| s % 2 == 0);
        let sc = game.scores();
        for s in Seat::ALL {
            let v = i64::from(sc[s.index()]);
            if s.index() % 2 == 0 {
                bots += v;
            } else {
                safe += v;
            }
        }
    }
    assert!(bots > safe, "bots {bots} vs safe {safe} (sums over 200 games, equal seat counts)");
}
