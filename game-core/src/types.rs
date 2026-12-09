//! Core value types of the rules engine.
use crate::card::{Card, Suit};
use serde::{Deserialize, Serialize};
use thiserror::Error;

/// Error converting a number to a [`Seat`].
#[derive(Debug, Error, Clone, Copy, PartialEq, Eq)]
#[error("seat index must be 0..=3, got {0}")]
pub struct InvalidSeat(pub u8);

/// A table seat 0..=3. Play order is increasing index (wrapping).
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[cfg_attr(feature = "ts", ts(type = "number"))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
#[serde(try_from = "u8", into = "u8")]
pub struct Seat(u8);

impl Seat {
    /// All four seats in index order.
    pub const ALL: [Seat; 4] = [Seat(0), Seat(1), Seat(2), Seat(3)];

    /// Creates a seat from an index, or `None` if `i > 3`.
    pub fn new(i: u8) -> Option<Seat> {
        if i < 4 {
            Some(Seat(i))
        } else {
            None
        }
    }

    /// The seat index as `usize`.
    pub fn index(self) -> usize {
        usize::from(self.0)
    }

    /// The next seat in play order.
    pub fn next(self) -> Seat {
        Seat((self.0 + 1) % 4)
    }
}

impl TryFrom<u8> for Seat {
    type Error = InvalidSeat;
    fn try_from(v: u8) -> Result<Self, Self::Error> {
        Seat::new(v).ok_or(InvalidSeat(v))
    }
}

impl From<Seat> for u8 {
    fn from(s: Seat) -> u8 {
        s.0
    }
}

/// Trump declaration. Declaration order is call strength (weakest first).
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub enum Trump {
    /// Clubs trump (weakest call).
    Clubs,
    /// Diamonds trump.
    Diamonds,
    /// Hearts trump.
    Hearts,
    /// Spades trump.
    Spades,
    /// No trump (strongest call).
    NoTrump,
}

impl Trump {
    /// The trump suit, or `None` for No Trump.
    pub fn suit(self) -> Option<Suit> {
        match self {
            Trump::Clubs => Some(Suit::Clubs),
            Trump::Diamonds => Some(Suit::Diamonds),
            Trump::Hearts => Some(Suit::Hearts),
            Trump::Spades => Some(Suit::Spades),
            Trump::NoTrump => None,
        }
    }

    /// Preset trump of a color round (14..=18); `None` for other rounds.
    pub fn preset(round: u8) -> Option<Trump> {
        match round {
            14 => Some(Trump::NoTrump),
            15 => Some(Trump::Spades),
            16 => Some(Trump::Hearts),
            17 => Some(Trump::Diamonds),
            18 => Some(Trump::Clubs),
            _ => None,
        }
    }
}

/// An auction call. Derived `Ord` (number, then trump) is exactly "beats".
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Hash)]
pub struct Call {
    /// Tricks called.
    pub num: u8,
    /// Declared trump.
    pub trump: Trump,
}

/// Game mode. More modes may be added later.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
pub enum GameMode {
    /// 18 rounds, 4 players, all vs all.
    #[default]
    FullSingle,
}

/// Game configuration.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Default)]
pub struct GameConfig {
    /// The game mode.
    pub mode: GameMode,
}

impl GameConfig {
    /// Total number of rounds.
    pub fn total_rounds(&self) -> u8 {
        18
    }

    /// First color (preset-trump) round.
    pub fn first_color_round(&self) -> u8 {
        14
    }
}

/// A seat's role in a round.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum Role {
    /// Contract winner.
    Caller,
    /// Estimated the same as the caller.
    With,
    /// Ordinary estimator.
    Estimator,
    /// Declared Dash.
    Dash,
}

/// Whether total estimates are above or below 13.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum OverUnder {
    /// Total above 13.
    Over,
    /// Total below 13.
    Under,
}

/// Risk taken by the last estimator.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct Risk {
    /// The risking seat.
    pub seat: Seat,
    /// Risk level 1..=3.
    pub level: u8,
}

/// A card played by a seat.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct PlayedCard {
    /// Who played it.
    pub seat: Seat,
    /// The card.
    pub card: Card,
}

/// A finished trick.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct CompletedTrick {
    /// Seat that led.
    pub leader: Seat,
    /// Cards in play order.
    pub cards: Vec<PlayedCard>,
    /// Trick winner.
    pub winner: Seat,
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn seat_next_wraps() {
        assert_eq!(Seat::ALL[0].next(), Seat::ALL[1]);
        assert_eq!(Seat::ALL[3].next(), Seat::ALL[0]);
        assert_eq!(Seat::ALL[2].index(), 2);
    }

    #[test]
    fn seat_serde_roundtrip_and_rejects_four() {
        assert_eq!(serde_json::to_string(&Seat::ALL[2]).unwrap(), "2");
        assert_eq!(serde_json::from_str::<Seat>("3").unwrap(), Seat::ALL[3]);
        assert!(serde_json::from_str::<Seat>("4").is_err());
        assert!(Seat::new(4).is_none());
    }

    #[test]
    fn call_ordering() {
        let c = |num, trump| Call { num, trump };
        assert!(c(4, Trump::Spades) > c(4, Trump::Hearts));
        assert!(c(5, Trump::Clubs) > c(4, Trump::NoTrump));
        assert!(c(4, Trump::NoTrump) > c(4, Trump::Spades));
        assert!(Trump::Hearts > Trump::Diamonds && Trump::Diamonds > Trump::Clubs);
    }

    #[test]
    fn trump_preset_and_suit() {
        assert_eq!(Trump::preset(13), None);
        assert_eq!(Trump::preset(14), Some(Trump::NoTrump));
        assert_eq!(Trump::preset(15), Some(Trump::Spades));
        assert_eq!(Trump::preset(16), Some(Trump::Hearts));
        assert_eq!(Trump::preset(17), Some(Trump::Diamonds));
        assert_eq!(Trump::preset(18), Some(Trump::Clubs));
        assert_eq!(Trump::preset(19), None);
        assert_eq!(Trump::NoTrump.suit(), None);
        assert_eq!(Trump::Hearts.suit(), Some(Suit::Hearts));
    }

    #[test]
    fn config_defaults() {
        let c = GameConfig::default();
        assert_eq!((c.total_rounds(), c.first_color_round()), (18, 14));
    }
}
