//! WASM wrapper around `game-core` for offline play (AD34).
//!
//! JSON strings cross the boundary using the server's wire shapes. Errors are
//! `{"code":"NotYourTurn","message":"not your turn"}` strings. The methods are plain Rust so
//! they are unit-tested natively; `#[wasm_bindgen]` only exposes them.
use game_core::fairness::{audit_deal as core_audit_deal, seed_from_hex};
use game_core::types::CompletedTrick;
use game_core::ai::sameh::{self, Params};
use game_core::ai::sameh_record::{GameRecord, Source};
use game_core::{ai, Action, Card, Game, GameError, Seat};
use rand_chacha::rand_core::{RngCore, SeedableRng};
use rand_chacha::ChaCha20Rng;
use serde::Serialize;
use wasm_bindgen::prelude::*;

/// The seat SamehTheBot plays in offline games (D45).
const SAMEH_SEAT: u8 = 1;
/// Search budget for his decisions; 0 is the playbook only.
const SAMEH_BUDGET: f64 = 0.25;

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
    record: GameRecord,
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
        let me = Seat::new(SAMEH_SEAT).ok_or_else(|| err_json("InvalidSeat", "bad sameh seat"))?;
        let record = GameRecord::new(String::new(), String::new(), Source::Offline, sameh::POLICY, false, me);
        Ok(WasmGame { game: Game::new(Default::default(), seed), record, bots })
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
        self.update_record();
        to_json(&events)
    }

    /// SamehTheBot's record so far as JSON, stamped with the host's id and date (D46).
    pub fn sameh_record(&self, id: &str, date: &str) -> Result<String, String> {
        let mut r = self.record.clone();
        r.id = id.to_string();
        r.date = date.to_string();
        to_json(&r)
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

    /// The seat SamehTheBot plays (D45).
    pub fn sameh_seat(&self) -> u8 {
        SAMEH_SEAT
    }

    /// Bot action for `seat`: SamehTheBot's policy for his seat, otherwise Expert (AD19) from the
    /// seat's own stream: `ai::decide(&view(seat), rng)`.
    pub fn bot_action(&mut self, seat: u8) -> Option<String> {
        let s = Seat::new(seat)?;
        let view = self.game.view(s);
        if seat == SAMEH_SEAT {
            let m = sameh::decide(&view, self.game.round_actions(), &Params::with_budget(SAMEH_BUDGET))?;
            return serde_json::to_string(&m.action).ok();
        }
        let rng = self.bots.get_mut(s.index())?;
        ai::decide(&view, rng).and_then(|a| serde_json::to_string(&a).ok())
    }
}

impl WasmGame {
    /// Adds the finished round to his record (a no-op mid-round).
    fn update_record(&mut self) {
        if let Some(me) = Seat::new(SAMEH_SEAT) {
            self.record.add_round(&self.game.view(me), self.game.round_actions());
        }
    }
}

/// Verifies a revealed deal (AD38); returns `DealAudit` JSON from `game_core::fairness::audit_deal`.
/// `hand_json` is the `Card[]` seen at the deal or `"null"`; `tricks_json` is `CompletedTrick[]`.
#[wasm_bindgen]
pub fn audit_deal(
    seed_hex: &str,
    commitment: &str,
    seat: u8,
    hand_json: &str,
    tricks_json: &str,
) -> Result<String, String> {
    let seed = seed_from_hex(seed_hex).map_err(|e| game_err(&e))?;
    let seat = seat_of(seat)?;
    let hand: Option<Vec<Card>> =
        serde_json::from_str(hand_json).map_err(|e| err_json("BadHand", &e.to_string()))?;
    let tricks: Vec<CompletedTrick> =
        serde_json::from_str(tricks_json).map_err(|e| err_json("BadTricks", &e.to_string()))?;
    to_json(&core_audit_deal(&seed, commitment, seat, hand.as_deref(), &tricks))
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
    fn sameh_seat_plays_his_policy() {
        let mut g = WasmGame::new(S1, B).unwrap();
        assert_eq!(g.sameh_seat(), 1);
        assert_eq!(g.to_act(), Some(1));
        let view: game_core::PlayerView = serde_json::from_str(&g.view(1).unwrap()).unwrap();
        let want = sameh::decide(&view, g.game.round_actions(), &Params::with_budget(SAMEH_BUDGET))
            .map(|m| serde_json::to_string(&m.action).unwrap());
        assert!(want.is_some());
        assert_eq!(g.bot_action(1), want);
    }

    #[test]
    fn record_covers_the_game_and_leaks_no_foreign_card() {
        let mut g = WasmGame::new(S1, B).unwrap();
        let mut hands: Vec<Vec<String>> = Vec::new();
        let deal = |g: &WasmGame, hands: &mut Vec<Vec<String>>| {
            let mut cards = Vec::new();
            for s in [0u8, 2, 3] {
                let v: serde_json::Value = serde_json::from_str(&g.view(s).unwrap()).unwrap();
                for c in v["hand"].as_array().unwrap() {
                    cards.push(c.to_string());
                }
            }
            hands.push(cards);
        };
        deal(&g, &mut hands);
        loop {
            match g.to_act() {
                Some(seat) => {
                    let a = if seat == 0 { g.safe_action(seat).unwrap() } else { g.bot_action(seat).unwrap() };
                    g.apply(seat, &a).unwrap();
                }
                None => {
                    let v: serde_json::Value = serde_json::from_str(&g.view(0).unwrap()).unwrap();
                    let round = v["round"].as_u64().unwrap();
                    if g.start_round(&seed_n(u8::try_from(round % 200).unwrap() + 10)).is_err() {
                        break;
                    }
                    deal(&g, &mut hands);
                }
            }
        }
        let json = g.sameh_record("abc", "2026-12-10T00:00:00Z").unwrap();
        let v: serde_json::Value = serde_json::from_str(&json).unwrap();
        assert_eq!(v["id"], "abc");
        assert_eq!(v["date"], "2026-12-10T00:00:00Z");
        let rounds = v["rounds"].as_array().unwrap();
        assert_eq!(rounds.len(), 18);
        assert_ne!(v["outcome"], "Unfinished");
        for (r, foreign) in rounds.iter().zip(&hands) {
            let mine: Vec<String> = r["hand"].as_array().unwrap().iter().map(|c| c.to_string()).collect();
            assert_eq!(mine.len(), 13);
            let text = r.to_string();
            for c in foreign.iter().filter(|c| !mine.contains(c)) {
                assert!(!text.contains(c.as_str()), "leaked {c}");
            }
        }
    }

    #[test]
    fn audit_honest_and_tampered() {
        let seed = seed_n(7);
        let sb = seed_from_hex(&seed).unwrap();
        let commit = game_core::fairness::commitment(&sb);
        let hand = serde_json::to_string(&game_core::deal(sb)[2]).unwrap();
        let parse = |s: String| serde_json::from_str::<serde_json::Value>(&s).unwrap();
        let ok = parse(audit_deal(&seed, &commit, 2, &hand, "[]").unwrap());
        assert_eq!(ok["commitment_ok"], true);
        assert_eq!(ok["hand_ok"], true);
        assert_eq!(ok["plays_ok"], true);
        let none = parse(audit_deal(&seed, &commit, 2, "null", "[]").unwrap());
        assert!(none["hand_ok"].is_null());
        let bad = parse(audit_deal(&seed_n(8), &commit, 2, &hand, "[]").unwrap());
        assert_eq!(bad["commitment_ok"], false);
        assert_eq!(bad["hand_ok"], false);
        assert!(audit_deal("xyz", &commit, 2, "null", "[]").unwrap_err().contains("InvalidSeed"));
        assert!(audit_deal(&seed, &commit, 9, "null", "[]").unwrap_err().contains("InvalidSeat"));
        assert!(audit_deal(&seed, &commit, 1, "x", "[]").unwrap_err().contains("BadHand"));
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
