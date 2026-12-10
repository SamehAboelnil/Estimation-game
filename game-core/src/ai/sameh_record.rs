//! SamehTheBot's game history (D46, AD53): one record per game, built from his own view and the
//! public round log. It holds his own cards and actions and public results by seat number; never
//! another seat's cards, any name, user id, room id or seed.
use crate::action::Action;
use crate::ai::sameh::RoundLog;
use crate::card::{sort_hand, Card};
use crate::phase::Phase;
use crate::scoring::{FinalResult, RoundResult};
use crate::types::{Seat, Trump};
use crate::view::PlayerView;
use serde::{Deserialize, Serialize};

/// Format version of [`GameRecord`].
pub const RECORD_VERSION: u8 = 1;

/// Where the game was played.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum Source {
    /// On the server.
    Online,
    /// In the browser, against bots.
    Offline,
}

/// How the game ended for him.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum Outcome {
    /// Not finished (yet).
    Unfinished,
    /// Sole winner.
    Win,
    /// Shared win (D18).
    Tie,
    /// Not among the winners.
    Loss,
}

/// One round from his side.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct RoundRecord {
    /// Round number, 1-based.
    pub round: u8,
    /// Trump of the round, if fixed.
    pub trump: Option<Trump>,
    /// His dealt hand, sorted.
    pub hand: Vec<Card>,
    /// His own actions, in order.
    pub actions: Vec<Action>,
    /// The round's result; `None` for a void round.
    pub result: Option<RoundResult>,
}

/// One game from his side.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct GameRecord {
    /// Format version, [`RECORD_VERSION`].
    pub v: u8,
    /// Identifier chosen by the host (never a room id).
    pub id: String,
    /// Game start, ISO 8601, chosen by the host.
    pub date: String,
    /// Online or offline.
    pub source: Source,
    /// Policy version that played.
    pub policy: String,
    /// Whether the optional LLM was on.
    pub llm: bool,
    /// His seat.
    pub seat: Seat,
    /// Finished rounds.
    pub rounds: Vec<RoundRecord>,
    /// Final standings, once the game is over.
    pub final_result: Option<FinalResult>,
    /// Result for him.
    pub outcome: Outcome,
}

impl GameRecord {
    /// An empty record. `id` and `date` (ISO 8601, game start) come from the host.
    pub fn new(id: String, date: String, source: Source, policy: &str, llm: bool, seat: Seat) -> Self {
        GameRecord {
            v: RECORD_VERSION,
            id,
            date,
            source,
            policy: policy.to_string(),
            llm,
            seat,
            rounds: Vec::new(),
            final_result: None,
            outcome: Outcome::Unfinished,
        }
    }

    /// Adds the round that just ended, from his own `view`. Does nothing outside
    /// `RoundOver`/`GameOver`, for another seat's view, or if that round is already added.
    /// On `GameOver` also sets `final_result` and `outcome`.
    pub fn add_round(&mut self, view: &PlayerView, log: &RoundLog) {
        if view.seat != self.seat || !matches!(view.phase, Phase::RoundOver | Phase::GameOver) {
            return;
        }
        if self.rounds.last().is_none_or(|r| r.round != view.round) {
            let mut hand = view.hand.clone();
            hand.extend(
                view.round_tricks
                    .iter()
                    .flat_map(|t| t.cards.iter())
                    .filter(|p| p.seat == self.seat)
                    .map(|p| p.card),
            );
            sort_hand(&mut hand);
            hand.dedup();
            self.rounds.push(RoundRecord {
                round: view.round,
                trump: view.trump,
                hand,
                actions: log.iter().filter(|(s, _)| *s == self.seat).map(|(_, a)| *a).collect(),
                result: view.last_result.clone(),
            });
        }
        if view.phase == Phase::GameOver {
            if let Some(fin) = &view.final_result {
                self.outcome = if !fin.winners.contains(&self.seat) {
                    Outcome::Loss
                } else if fin.winners.len() == 1 {
                    Outcome::Win
                } else {
                    Outcome::Tie
                };
                self.final_result = Some(fin.clone());
            }
        }
    }
}
