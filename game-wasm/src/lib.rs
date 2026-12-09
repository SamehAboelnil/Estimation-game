//! WASM wrapper around `game-core` for offline play (AD34).
//!
//! JSON strings cross the boundary using the server's wire shapes. Errors are
//! `{"code":"NotYourTurn","message":"not your turn"}` strings. The methods are plain Rust so
//! they are unit-tested natively; `#[wasm_bindgen]` only exposes them.
use game_core::fairness::seed_from_hex;
use game_core::{ai, Action, Game, GameError, Seat};
use rand_chacha::rand_core::{RngCore, SeedableRng};
use rand_chacha::ChaCha20Rng;
use serde::Serialize;
use wasm_bindgen::prelude::*;

/// Wire shape of an error (same as the server's `ErrorMsg`).
#[derive(Serialize)]
struct ErrorJson {
    code: String,
    message: String,
}

fn err_json(code: &str, message: &str) -> String {
    serde_json::to_string(&ErrorJson { code: code.to_string(), message: message.to_string() })
        .unwrap_or_else(|_| String::from(r#"{"code":"Internal","message":"internal error"}"#))
}

fn game_err(e: &GameError) -> String {
    err_json(&format!("{e:?}"), &e.to_string())
}

fn to_json<T: Serialize>(v: &T) -> Result<String, String> {
    serde_json::to_string(v).map_err(|e| err_json("Internal", &e.to_string()))
}

fn seat_of(i: u8) -> Result<Seat, String> {
    Seat::new(i).ok_or_else(|| err_json("InvalidSeat", "seat must be 0..=3"))
}

/// A full offline game plus the four bot RNG streams. Never leaves the worker.
#[wasm_bindgen]
pub struct WasmGame {
    game: Game,
    bots: Vec<ChaCha20Rng>,
}

#[wasm_bindgen]
impl WasmGame {
    /// 18-round game, round 1 dealt from `seed_hex` (64 hex chars); 4 bot streams drawn from
    /// a ChaCha20 stream seeded by `bot_seed_hex` (like the server's `Seeds`).
    #[wasm_bindgen(constructor)]
    pub fn new(seed_hex: &str, bot_seed_hex: &str) -> Result<WasmGame, String> {
        let seed = seed_from_hex(seed_hex).map_err(|e| game_err(&e))?;
        let bot_seed = seed_from_hex(bot_seed_hex).map_err(|e| game_err(&e))?;
        let mut master = ChaCha20Rng::from_seed(bot_seed);
        let bots = (0..4)
            .map(|_| {
                let mut s = [0u8; 32];
                master.fill_bytes(&mut s);
                ChaCha20Rng::from_seed(s)
            })
            .collect();
        Ok(WasmGame { game: Game::new(Default::default(), seed), bots })
    }

    /// Deals the next round; returns `Event[]` JSON.
    pub fn start_round(&mut self, seed_hex: &str) -> Result<String, String> {
        let seed = seed_from_hex(seed_hex).map_err(|e| game_err(&e))?;
        let events = self.game.start_round(seed).map_err(|e| game_err(&e))?;
        to_json(&events)
    }

    /// Applies `action_json` (`Action`) for `seat` (0..=3); returns `Event[]` JSON.
    pub fn apply(&mut self, seat: u8, action_json: &str) -> Result<String, String> {
        let seat = seat_of(seat)?;
        let action: Action = serde_json::from_str(action_json)
            .map_err(|e| err_json("BadAction", &e.to_string()))?;
        let events = self.game.apply(seat, action).map_err(|e| game_err(&e))?;
        to_json(&events)
    }

    /// `PlayerView` JSON for `seat`.
    pub fn view(&self, seat: u8) -> Result<String, String> {
        to_json(&self.game.view(seat_of(seat)?))
    }

    /// Seat whose decision is pending.
    pub fn to_act(&self) -> Option<u8> {
        self.game.to_act().map(|s| u8::try_from(s.index()).unwrap_or(u8::MAX))
    }

    /// D13 safe action (`Action` JSON) for `seat`, if it is that seat's decision.
    pub fn safe_action(&self, seat: u8) -> Option<String> {
        let seat = Seat::new(seat)?;
        self.game.safe_action(seat).and_then(|a| serde_json::to_string(&a).ok())
    }

    /// Expert bot action (AD19) for `seat` from its own stream: `ai::decide(&view(seat), rng)`.
    pub fn bot_action(&mut self, seat: u8) -> Option<String> {
        let s = Seat::new(seat)?;
        let view = self.game.view(s);
        let rng = self.bots.get_mut(s.index())?;
        ai::decide(&view, rng).and_then(|a| serde_json::to_string(&a).ok())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const S1: &str = "0101010101010101010101010101010101010101010101010101010101010101";
    const S2: &str = "0202020202020202020202020202020202020202020202020202020202020202";
    const B: &str = "0303030303030303030303030303030303030303030303030303030303030303";

    fn seed_n(n: u8) -> String {
        game_core::fairness::to_hex(&[n; 32])
    }

    #[test]
    fn same_seeds_same_view() {
        let a = WasmGame::new(S1, B).unwrap();
        let b = WasmGame::new(S1, B).unwrap();
        assert_eq!(a.view(0).unwrap(), b.view(0).unwrap());
        let c = WasmGame::new(S2, B).unwrap();
        assert_ne!(a.view(0).unwrap(), c.view(0).unwrap());
    }

    #[test]
    fn bad_seed_is_error_json() {
        let e = WasmGame::new("abc", B).err().unwrap();
        assert!(e.contains(r#""code":"InvalidSeed""#), "{e}");
    }

    #[test]
    fn illegal_apply_returns_not_your_turn() {
        let mut g = WasmGame::new(S1, B).unwrap();
        assert_eq!(g.to_act(), Some(1));
        let e = g.apply(0, r#"{"type":"Pass"}"#).unwrap_err();
        let v: serde_json::Value = serde_json::from_str(&e).unwrap();
        assert_eq!(v["code"], "NotYourTurn");
        assert_eq!(v["message"], "not your turn");
        assert!(g.apply(9, r#"{"type":"Pass"}"#).unwrap_err().contains("InvalidSeat"));
        assert!(g.apply(1, "nonsense").unwrap_err().contains("BadAction"));
    }

    #[test]
    fn drives_to_game_over_at_round_18() {
        let mut g = WasmGame::new(S1, B).unwrap();
        let mut steps = 0u32;
        loop {
            steps += 1;
            assert!(steps < 20_000, "no progress");
            match g.to_act() {
                Some(seat) => {
                    let a = if seat == 0 {
                        g.safe_action(seat).unwrap()
                    } else {
                        g.bot_action(seat).unwrap()
                    };
                    g.apply(seat, &a).unwrap();
                }
                None => {
                    let v: serde_json::Value = serde_json::from_str(&g.view(0).unwrap()).unwrap();
                    let round = v["round"].as_u64().unwrap();
                    match g.start_round(&seed_n(u8::try_from(round % 200).unwrap() + 10)) {
                        Ok(_) => {}
                        Err(e) => {
                            assert!(e.contains("GameOver"), "{e}");
                            assert_eq!(round, 18);
                            break;
                        }
                    }
                }
            }
        }
    }

    #[test]
    fn other_seats_never_see_my_hand() {
        let g = WasmGame::new(S1, B).unwrap();
        let mine: Vec<serde_json::Value> =
            serde_json::from_str::<serde_json::Value>(&g.view(0).unwrap()).unwrap()["hand"]
                .as_array()
                .unwrap()
                .clone();
        assert_eq!(mine.len(), 13);
        let other = g.view(1).unwrap();
        for c in &mine {
            assert!(!other.contains(&c.to_string()), "leaked {c}");
        }
    }
}
