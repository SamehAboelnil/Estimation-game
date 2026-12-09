//! Rules-engine error type.
use serde::Serialize;
use thiserror::Error;

/// Reasons an action or setup request is rejected. Unit variants serialize as their name.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Debug, Error, Clone, PartialEq, Eq, Serialize)]
pub enum GameError {
    /// The acting seat is not the seat to act.
    #[error("not your turn")]
    NotYourTurn,
    /// The action kind does not match the current phase.
    #[error("action not valid in this phase")]
    WrongPhase,
    /// A call number is outside 4..=13.
    #[error("call out of range")]
    CallOutOfRange,
    /// A call does not beat the current high call.
    #[error("call does not beat the current call")]
    CallTooLow,
    /// A raise is not strictly higher than the current call, or exceeds 13.
    #[error("invalid raise")]
    InvalidRaise,
    /// An estimate is outside the allowed range.
    #[error("estimate out of range")]
    EstimateOutOfRange,
    /// The last estimate would make the total exactly 13.
    #[error("total estimates cannot equal 13")]
    TotalThirteen,
    /// A Super Call is not allowed here.
    #[error("super call not allowed")]
    SuperCallNotAllowed,
    /// The played card is not in the player's hand.
    #[error("card not in hand")]
    CardNotInHand,
    /// The player must follow the led suit.
    #[error("must follow suit")]
    MustFollowSuit,
    /// The round has not finished yet.
    #[error("round not over")]
    RoundNotOver,
    /// The game has finished.
    #[error("game over")]
    GameOver,
    /// The supplied deal is not 4 hands of 13 unique cards.
    #[error("invalid deal")]
    InvalidDeal,
    /// A seed is not 64 hexadecimal characters.
    #[error("invalid seed")]
    InvalidSeed,
}
