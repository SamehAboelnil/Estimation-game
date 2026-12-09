//! Game lifecycle and the `apply` reducer (T3: up to Estimation entry).
use crate::action::Action;
use crate::auction::{beating_calls, call_in_range, first_non_dasher, next_bidder};
use crate::card::Card;
use crate::error::GameError;
use crate::event::Event;
use crate::phase::Phase;
use crate::rng::deal;
use crate::round::RoundState;
use crate::scoring::{next_multiplier, FinalResult};
use crate::types::{Call, GameConfig, Seat};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Full game state. Never sent to clients (AD2).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Game {
    pub(crate) cfg: GameConfig,
    pub(crate) round: u8,
    pub(crate) phase: Phase,
    #[allow(dead_code)] // read from T5 (play) and T6 (view)
    hands: [Vec<Card>; 4],
    pub(crate) rs: RoundState,
    /// Opener of the next round (D5).
    next_opener: Seat,
    /// Multiplier armed for the next round (D11).
    armed: u8,
    scores: [i32; 4],
    final_result: Option<FinalResult>,
}

fn valid_deal(hands: &[Vec<Card>; 4]) -> bool {
    if hands.iter().any(|h| h.len() != 13) {
        return false;
    }
    hands.iter().flatten().copied().collect::<HashSet<Card>>().len() == 52
}

const FIRST_OPENER: Seat = Seat::ALL[1];

impl Game {
    /// Creates a game and deals round 1 from `seed`; phase is `Dash{turn: Seat(1)}`.
    pub fn new(cfg: GameConfig, seed: [u8; 32]) -> Game {
        Self::build(cfg, deal(seed))
    }

    /// Creates a game from explicit hands (tests/replays). Fails with `InvalidDeal`
    /// unless the hands are 4 x 13 distinct cards.
    pub fn with_deal(cfg: GameConfig, hands: [Vec<Card>; 4]) -> Result<Game, GameError> {
        if !valid_deal(&hands) {
            return Err(GameError::InvalidDeal);
        }
        Ok(Self::build(cfg, hands))
    }

    fn build(cfg: GameConfig, hands: [Vec<Card>; 4]) -> Game {
        let mut g = Game {
            cfg,
            round: 0,
            phase: Phase::RoundOver,
            hands: Default::default(),
            rs: RoundState::new(FIRST_OPENER, 1),
            next_opener: FIRST_OPENER,
            armed: 1,
            scores: [0; 4],
            final_result: None,
        };
        g.begin_round(hands);
        g
    }

    /// Deals the next round from `seed`. Only valid from `RoundOver`.
    pub fn start_round(&mut self, seed: [u8; 32]) -> Result<Vec<Event>, GameError> {
        self.start_round_with_deal(deal(seed))
    }

    /// Deals the next round from explicit hands. Only valid from `RoundOver`.
    pub fn start_round_with_deal(&mut self, hands: [Vec<Card>; 4]) -> Result<Vec<Event>, GameError> {
        match self.phase {
            Phase::GameOver => return Err(GameError::GameOver),
            Phase::RoundOver => {}
            _ => return Err(GameError::RoundNotOver),
        }
        if !valid_deal(&hands) {
            return Err(GameError::InvalidDeal);
        }
        Ok(self.begin_round(hands))
    }

    fn begin_round(&mut self, hands: [Vec<Card>; 4]) -> Vec<Event> {
        self.round += 1;
        self.hands = hands;
        let opener = self.next_opener;
        self.rs = RoundState::new(opener, self.armed);
        let preset_trump = crate::types::Trump::preset(self.round);
        self.phase = if self.round >= self.cfg.first_color_round() {
            Phase::Estimation { turn: opener }
        } else {
            Phase::Dash { turn: opener }
        };
        vec![Event::RoundStarted {
            round: self.round,
            opener,
            preset_trump,
            multiplier: self.rs.multiplier,
        }]
    }

    /// Current phase.
    pub fn phase(&self) -> Phase {
        self.phase
    }

    /// The seat that must decide, if any.
    pub fn to_act(&self) -> Option<Seat> {
        match self.phase {
            Phase::Dash { turn }
            | Phase::Auction { turn }
            | Phase::Estimation { turn }
            | Phase::Playing { turn } => Some(turn),
            Phase::Confirm { leader } => Some(leader),
            Phase::RoundOver | Phase::GameOver => None,
        }
    }

    /// Current round number (1..=18).
    pub fn round(&self) -> u8 {
        self.round
    }

    /// Cumulative scores by seat.
    pub fn scores(&self) -> [i32; 4] {
        self.scores
    }

    /// Final standings once the game is over.
    pub fn final_result(&self) -> Option<&FinalResult> {
        self.final_result.as_ref()
    }

    /// Every action `seat` may legally take now; empty unless it is `seat`'s decision.
    /// Play is added in T5.
    pub fn legal_actions(&self, seat: Seat) -> Vec<Action> {
        if self.to_act() != Some(seat) {
            return Vec::new();
        }
        match self.phase {
            Phase::Dash { .. } => vec![
                Action::DashDecision { dash: false },
                Action::DashDecision { dash: true },
            ],
            Phase::Auction { .. } => {
                let mut v: Vec<Action> = beating_calls(self.rs.high.map(|(_, c)| c))
                    .into_iter()
                    .map(|call| Action::Call { call })
                    .collect();
                v.push(Action::Pass);
                v
            }
            Phase::Confirm { .. } => {
                let mut v = vec![Action::Confirm];
                if let Some((_, c)) = self.rs.high {
                    v.extend((c.num + 1..=13).map(|num| Action::Raise { num }));
                }
                v
            }
            Phase::Estimation { .. } => self.legal_estimates(seat),
            _ => Vec::new(),
        }
    }

    /// Applies `action` by `seat`. Validates fully before mutating: an `Err` leaves
    /// the game unchanged (AD12).
    pub fn apply(&mut self, seat: Seat, action: Action) -> Result<Vec<Event>, GameError> {
        match self.phase {
            Phase::GameOver => return Err(GameError::GameOver),
            Phase::RoundOver => return Err(GameError::WrongPhase),
            _ => {}
        }
        if self.to_act() != Some(seat) {
            return Err(GameError::NotYourTurn);
        }
        match (self.phase, action) {
            (Phase::Dash { .. }, Action::DashDecision { dash }) => Ok(self.do_dash(seat, dash)),
            (Phase::Auction { .. }, Action::Call { call }) => self.do_call(seat, call),
            (Phase::Auction { .. }, Action::Pass) => Ok(self.do_pass(seat)),
            (Phase::Confirm { .. }, Action::Confirm) => Ok(self.do_confirm(seat)),
            (Phase::Confirm { .. }, Action::Raise { num }) => self.do_raise(seat, num),
            (Phase::Estimation { .. }, Action::Estimate { num, super_trump }) => {
                self.do_estimate(seat, num, super_trump)
            }
            _ => Err(GameError::WrongPhase),
        }
    }

    fn do_dash(&mut self, seat: Seat, dash: bool) -> Vec<Event> {
        self.rs.dash[seat.index()] = Some(dash);
        let ev = vec![Event::DashDecided { seat, dash }];
        // D17: after the second Dash Call the remaining seats are skipped (Continue).
        if self.rs.dash_count() >= 2 {
            for d in self.rs.dash.iter_mut().filter(|d| d.is_none()) {
                *d = Some(false);
            }
        }
        if self.rs.dash.iter().all(|d| d.is_some()) {
            let first = first_non_dasher(&self.rs, self.rs.opener);
            self.phase = Phase::Auction { turn: first };
        } else {
            self.phase = Phase::Dash { turn: seat.next() };
        }
        ev
    }

    fn do_call(&mut self, seat: Seat, call: Call) -> Result<Vec<Event>, GameError> {
        if !call_in_range(&call) {
            return Err(GameError::CallOutOfRange);
        }
        if let Some((_, high)) = self.rs.high {
            if call <= high {
                return Err(GameError::CallTooLow);
            }
        }
        self.rs.high = Some((seat, call));
        let mut ev = vec![Event::Called { seat, call }];
        self.advance_auction(seat, &mut ev);
        Ok(ev)
    }

    fn do_pass(&mut self, seat: Seat) -> Vec<Event> {
        self.rs.passed[seat.index()] = true;
        let mut ev = vec![Event::Passed { seat }];
        self.advance_auction(seat, &mut ev);
        ev
    }

    /// Moves to the next bidder, or to confirm / void when nobody is left.
    fn advance_auction(&mut self, actor: Seat, ev: &mut Vec<Event>) {
        if let Some(turn) = next_bidder(&self.rs, actor) {
            self.phase = Phase::Auction { turn };
        } else if let Some((leader, call)) = self.rs.high {
            self.phase = Phase::Confirm { leader };
            ev.push(Event::AwaitingConfirm { leader, call });
        } else {
            // D3 / D16: void round consumes the round; D11 arms the multiplier.
            let nm = next_multiplier(self.rs.multiplier, false);
            self.armed = nm;
            self.next_opener = self.rs.opener.next();
            self.phase = Phase::RoundOver;
            ev.push(Event::RoundVoid {
                round: self.round,
                next_multiplier: nm,
            });
        }
    }

    fn do_confirm(&mut self, seat: Seat) -> Vec<Event> {
        let call = match self.rs.high {
            Some((_, c)) => c,
            None => return Vec::new(), // unreachable: Confirm phase always has a leader
        };
        self.rs.trump = Some(call.trump);
        self.rs.caller = Some(seat);
        self.phase = Phase::Estimation {
            turn: self.rs.next_nd(seat),
        };
        vec![Event::Confirmed { seat, call }]
    }

    fn do_raise(&mut self, seat: Seat, num: u8) -> Result<Vec<Event>, GameError> {
        let high = match self.rs.high {
            Some((_, c)) => c,
            None => return Err(GameError::WrongPhase),
        };
        if num <= high.num || num > 13 {
            return Err(GameError::InvalidRaise);
        }
        let call = Call {
            num,
            trump: high.trump,
        };
        self.rs.high = Some((seat, call));
        self.rs.passed = [false; 4];
        let turn = self.rs.next_nd(seat);
        self.phase = Phase::Auction { turn };
        Ok(vec![Event::Raised { seat, call }])
    }
}
