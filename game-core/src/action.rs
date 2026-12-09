//! Player actions accepted by `Game::apply`.
use crate::card::Card;
use crate::types::{Call, Trump};
use serde::{Deserialize, Serialize};

/// A decision made by a seat.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(tag = "type", content = "payload")]
pub enum Action {
    /// Dash Call (`true`) or Continue (`false`).
    DashDecision {
        /// Whether the seat declares Dash.
        dash: bool,
    },
    /// Auction call.
    Call {
        /// The call.
        call: Call,
    },
    /// Pass in the auction.
    Pass,
    /// Confirm the leading call.
    Confirm,
    /// Raise the leading call's number (suit locked).
    Raise {
        /// New number.
        num: u8,
    },
    /// Estimate tricks, with an optional Super Call in color rounds.
    Estimate {
        /// Estimated tricks.
        num: u8,
        /// New trump (Super Call), color rounds only.
        super_trump: Option<Trump>,
    },
    /// Play a card.
    Play {
        /// The card.
        card: Card,
    },
}
