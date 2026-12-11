//! Public events emitted by the engine. Safe to broadcast to every seat.
use crate::card::Card;
use crate::scoring::{FinalResult, RoundResult};
use crate::types::{Call, CompletedTrick, OverUnder, Risk, Seat, Trump};
use serde::{Deserialize, Serialize};

/// Something that happened as a result of a deal or an action.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "type", content = "payload")]
pub enum Event {
    /// A round was dealt.
    RoundStarted {
        /// Round number 1..=18.
        round: u8,
        /// Seat that acts first.
        opener: Seat,
        /// Preset trump in color rounds.
        preset_trump: Option<Trump>,
        /// Armed multiplier for this round.
        multiplier: u8,
    },
    /// A seat decided on Dash.
    DashDecided {
        /// Deciding seat.
        seat: Seat,
        /// Dash or Continue.
        dash: bool,
    },
    /// A seat made a call.
    Called {
        /// Calling seat.
        seat: Seat,
        /// The call.
        call: Call,
    },
    /// A seat passed.
    Passed {
        /// Passing seat.
        seat: Seat,
    },
    /// All others passed; the leader must confirm or raise.
    AwaitingConfirm {
        /// The leader.
        leader: Seat,
        /// Their call.
        call: Call,
    },
    /// The leader raised.
    Raised {
        /// Raising seat.
        seat: Seat,
        /// The new call.
        call: Call,
    },
    /// The leader confirmed; the contract is fixed.
    Confirmed {
        /// Caller.
        seat: Seat,
        /// Final call.
        call: Call,
    },
    /// Everyone passed: void round (D3).
    RoundVoid {
        /// The void round.
        round: u8,
        /// Multiplier armed for the next round.
        next_multiplier: u8,
    },
    /// A seat estimated.
    Estimated {
        /// Estimating seat.
        seat: Seat,
        /// Estimate.
        num: u8,
        /// Super Call trump, if any.
        super_trump: Option<Trump>,
    },
    /// Estimation finished.
    EstimationDone {
        /// The caller.
        caller: Seat,
        /// Trump for the round.
        trump: Trump,
        /// Sum of all estimates.
        total: u8,
        /// Over or Under.
        over_under: OverUnder,
        /// Automatic Risk of the last estimator.
        risk: Option<Risk>,
    },
    /// A card was played.
    CardPlayed {
        /// Player.
        seat: Seat,
        /// Card.
        card: Card,
    },
    /// A seat was dealt no cards in at least one suit (D58). Announced once per round, for each
    /// such seat in seat order, right after `EstimationDone`; it does not name the suit.
    Avoid {
        /// The seat with a missing suit.
        seat: Seat,
    },
    /// A trick was won.
    TrickWon {
        /// The trick.
        trick: CompletedTrick,
        /// Trick number 1..=13.
        number: u8,
    },
    /// A round was scored.
    RoundScored {
        /// The result.
        result: RoundResult,
    },
    /// The finished round's seed, revealed for verification (AD38, D37). Emitted after
    /// `RoundScored`/`RoundVoid`, before `GameOver`; absent for constructed deals.
    DealRevealed {
        /// Round number 1..=18.
        round: u8,
        /// The round seed, 64 lowercase hex chars.
        seed: String,
        /// sha256 of the seed bytes, as shown in the view at the deal.
        commitment: String,
    },
    /// The game ended.
    GameOver {
        /// Final standings.
        result: FinalResult,
    },
}
