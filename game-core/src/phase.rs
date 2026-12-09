//! Round phases of the state machine.
use crate::types::Seat;
use serde::{Deserialize, Serialize};

/// The current phase of the game. `turn`/`leader` is the seat that must decide.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(tag = "type", content = "payload")]
pub enum Phase {
    /// Dash Call decision (rounds 1-13).
    Dash {
        /// Seat deciding.
        turn: Seat,
    },
    /// Auction (rounds 1-13).
    Auction {
        /// Seat to call or pass.
        turn: Seat,
    },
    /// The auction leader confirms or raises (D2).
    Confirm {
        /// The auction leader.
        leader: Seat,
    },
    /// Estimation.
    Estimation {
        /// Seat estimating.
        turn: Seat,
    },
    /// Trick play.
    Playing {
        /// Seat to play.
        turn: Seat,
    },
    /// Round finished; waiting for the next deal.
    RoundOver,
    /// Game finished.
    GameOver,
}
