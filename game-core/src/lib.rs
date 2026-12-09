//! Pure game logic for the Estimation card game. No I/O, no networking.
pub mod action;
pub mod ai;
pub(crate) mod auction;
pub mod card;
pub mod deck;
pub mod error;
pub(crate) mod estimation;
pub mod event;
pub mod fairness;
pub mod game;
pub mod phase;
pub mod rng;
pub(crate) mod round;
pub mod scoring;
pub mod trick;
pub mod types;
pub mod view;

pub use action::Action;
pub use card::{sort_hand, Card, Rank, Suit};
pub use error::GameError;
pub use event::Event;
pub use game::Game;
pub use phase::Phase;
pub use rng::deal;
pub use scoring::*;
pub use types::*;
pub use view::{PlayerView, SeatInfo};
