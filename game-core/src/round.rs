//! Per-round state.
use crate::action::Action;
use crate::types::{Call, CompletedTrick, PlayedCard, Risk, Role, Seat, Trump};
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
    /// Last call made by each seat (a raise counts).
    pub last_call: [Option<Call>; 4],
    /// Current auction leader and call.
    pub high: Option<(Seat, Call)>,
    /// Trump fixed by the confirmed contract or, in color rounds, by estimation.
    pub trump: Option<Trump>,
    /// Contract winner (auction winner, or the D10 caller in color rounds).
    pub caller: Option<Seat>,
    /// Estimate per seat (`None` = not yet estimated; the caller's is filled at the end).
    pub estimates: [Option<u8>; 4],
    /// Super Call trump named with each estimate (color rounds only).
    pub super_trump: [Option<Trump>; 4],
    /// Roles, fixed when estimation ends.
    pub roles: Option<[Role; 4]>,
    /// Automatic Risk of the last estimator.
    pub risk: Option<Risk>,
    /// Sum of all estimates, fixed when estimation ends.
    pub estimate_total: Option<u8>,
    /// Cards on the table in the current trick, in play order.
    pub trick: Vec<PlayedCard>,
    /// Tricks won per seat this round.
    pub tricks_won: [u8; 4],
    /// Seats that could not follow suit in the current trick.
    pub avoid: [bool; 4],
    /// Tricks completed this round.
    pub completed: Vec<CompletedTrick>,
    /// Every accepted action this round, in order (public information).
    #[serde(default)]
    pub actions: Vec<(Seat, Action)>,
}

impl RoundState {
    pub fn new(opener: Seat, multiplier: u8) -> Self {
        RoundState {
            opener,
            multiplier,
            dash: [None; 4],
            passed: [false; 4],
            last_call: [None; 4],
            high: None,
            trump: None,
            caller: None,
            estimates: [None; 4],
            super_trump: [None; 4],
            roles: None,
            risk: None,
            estimate_total: None,
            trick: Vec::new(),
            tricks_won: [0; 4],
            avoid: [false; 4],
            completed: Vec::new(),
            actions: Vec::new(),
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
