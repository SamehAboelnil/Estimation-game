//! Per-round state.
use crate::types::{Call, Seat, Trump};
use serde::{Deserialize, Serialize};

/// State that is reset at the start of every round.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub(crate) struct RoundState {
    pub opener: Seat,
    pub multiplier: u8,
    /// Dash decision per seat (`None` = undecided).
    pub dash: [Option<bool>; 4],
    /// Sticky pass flags; cleared by a raise.
    pub passed: [bool; 4],
    /// Current auction leader and call.
    pub high: Option<(Seat, Call)>,
    /// Trump fixed by the confirmed contract (read from T4 on).
    #[allow(dead_code)]
    pub trump: Option<Trump>,
    /// Contract winner (read from T4 on).
    #[allow(dead_code)]
    pub caller: Option<Seat>,
}

impl RoundState {
    pub fn new(opener: Seat, multiplier: u8) -> Self {
        RoundState {
            opener,
            multiplier,
            dash: [None; 4],
            passed: [false; 4],
            high: None,
            trump: None,
            caller: None,
        }
    }

    pub fn is_dasher(&self, s: Seat) -> bool {
        self.dash[s.index()] == Some(true)
    }

    pub fn dash_count(&self) -> usize {
        self.dash.iter().filter(|d| **d == Some(true)).count()
    }

    /// First seat after `s` in play order that is not a dasher.
    pub fn next_nd(&self, s: Seat) -> Seat {
        let mut c = s.next();
        for _ in 0..4 {
            if !self.is_dasher(c) {
                return c;
            }
            c = c.next();
        }
        s
    }
}
