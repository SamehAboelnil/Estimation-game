//! Pure game logic for the Estimation card game. No I/O, no networking.
pub mod card;
pub mod deck;
pub mod error;
pub mod legacy;
pub mod rng;
pub mod trick;
pub mod types;

pub use card::{sort_hand, Card, Rank, Suit};
pub use error::GameError;
pub use rng::deal;
pub use types::*;
