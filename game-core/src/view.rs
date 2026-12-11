//! Redacted per-seat view of the game (AD2) and the D13 safe action.
use crate::action::Action;
use crate::card::{Card, Rank, Suit};
use crate::game::Game;
use crate::phase::Phase;
use crate::scoring::{standings, FinalResult, RoundResult, Standing};
use crate::types::{
    Call, CompletedTrick, OverUnder, PlayedCard, Risk, Role, Seat, Trump,
};
use serde::{Deserialize, Serialize};

/// Public information about one seat.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct SeatInfo {
    /// The seat.
    pub seat: Seat,
    /// Cards still in the seat's hand.
    pub card_count: u8,
    /// Dash decision, if made.
    pub dash: Option<bool>,
    /// Last call made by the seat this round.
    pub last_call: Option<Call>,
    /// Whether the seat has passed in the current auction.
    pub passed: bool,
    /// Estimate, once made.
    pub estimate: Option<u8>,
    /// Super Call trump named with the estimate.
    pub super_trump: Option<Trump>,
    /// Role, once known (Dash is known as soon as it is declared).
    pub role: Option<Role>,
    /// Tricks won this round.
    pub tricks: u8,
    /// Cumulative score.
    pub score: i32,
    /// Announced a missing suit (D58); true from the start of play until the first trick is complete.
    pub avoid: bool,
    /// King or Kouz by the running totals (D61); `None` for everyone while all totals are equal.
    pub standing: Option<Standing>,
}

/// Everything one seat may know about the game. Contains only the seat's own cards.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct PlayerView {
    /// The viewing seat.
    pub seat: Seat,
    /// Current round 1..=18.
    pub round: u8,
    /// Total rounds in the game.
    pub total_rounds: u8,
    /// Whether this is a color round.
    pub color_round: bool,
    /// Current phase.
    pub phase: Phase,
    /// Opener of this round.
    pub opener: Seat,
    /// Current high call of the auction.
    pub high_call: Option<Call>,
    /// Seat holding the high call.
    pub high_seat: Option<Seat>,
    /// Caller, once fixed.
    pub caller: Option<Seat>,
    /// Trump, once fixed.
    pub trump: Option<Trump>,
    /// Preset trump of a color round.
    pub preset_trump: Option<Trump>,
    /// The viewer's own hand, sorted.
    pub hand: Vec<Card>,
    /// Public info per seat, indexed by seat.
    pub seats: Vec<SeatInfo>,
    /// Sum of estimates so far (running during estimation, final afterwards).
    pub estimate_total: Option<u8>,
    /// Over or Under, once estimation is done.
    pub over_under: Option<OverUnder>,
    /// Automatic Risk of the last estimator.
    pub risk: Option<Risk>,
    /// Multiplier armed for this round.
    pub multiplier: u8,
    /// Cards on the table in the current trick.
    pub current_trick: Vec<PlayedCard>,
    /// The most recently completed trick of this round.
    pub last_trick: Option<CompletedTrick>,
    /// All completed tricks of this round.
    pub round_tricks: Vec<CompletedTrick>,
    /// Actions the viewer may take now (empty if not their decision).
    pub legal_actions: Vec<Action>,
    /// Result of the last scored round.
    pub last_result: Option<RoundResult>,
    /// Final standings once the game is over.
    pub final_result: Option<FinalResult>,
    /// Lowercase hex sha256 of the current round's seed (AD38); `None` for constructed deals.
    pub deal_commitment: Option<String>,
}

fn suit_weakness(s: Suit) -> u8 {
    match s {
        Suit::Clubs => 0,
        Suit::Diamonds => 1,
        Suit::Hearts => 2,
        Suit::Spades => 3,
    }
}

fn play_key(c: Card) -> (Rank, u8) {
    (c.rank, suit_weakness(c.suit))
}

impl Game {
    /// The redacted view for `seat`: own hand only, card counts for everyone else (AD2).
    pub fn view(&self, seat: Seat) -> PlayerView {
        let rs = &self.rs;
        let estimating = matches!(self.phase, Phase::Estimation { .. });
        let estimate_total = rs
            .estimate_total
            .or(if estimating { Some(self.running_total()) } else { None });
        let seats = Seat::ALL
            .into_iter()
            .map(|s| {
                let i = s.index();
                SeatInfo {
                    seat: s,
                    card_count: u8::try_from(self.hands[i].len()).unwrap_or(u8::MAX),
                    dash: rs.dash[i],
                    last_call: rs.last_call[i],
                    passed: rs.passed[i],
                    estimate: rs.estimates[i],
                    super_trump: rs.super_trump[i],
                    role: match rs.roles {
                        Some(r) => Some(r[i]),
                        None if rs.is_dasher(s) => Some(Role::Dash),
                        None => None,
                    },
                    tricks: rs.tricks_won[i],
                    score: self.scores()[i],
                    avoid: rs.avoid[i],
                    standing: standings(self.scores())[i],
                }
            })
            .collect();
        PlayerView {
            seat,
            round: self.round,
            total_rounds: self.cfg.total_rounds(),
            color_round: self.round >= self.cfg.first_color_round(),
            phase: self.phase,
            opener: rs.opener,
            high_call: rs.high.map(|(_, c)| c),
            high_seat: rs.high.map(|(s, _)| s),
            caller: rs.caller,
            trump: rs.trump,
            preset_trump: Trump::preset(self.round),
            hand: self.hands[seat.index()].clone(),
            seats,
            estimate_total,
            over_under: rs.estimate_total.map(|t| if t > 13 { OverUnder::Over } else { OverUnder::Under }),
            risk: rs.risk,
            multiplier: rs.multiplier,
            current_trick: rs.trick.clone(),
            last_trick: rs.completed.last().cloned(),
            round_tricks: rs.completed.clone(),
            legal_actions: self.legal_actions(seat),
            last_result: self.last_result.clone(),
            final_result: self.final_result().cloned(),
            deal_commitment: self.seed.map(|s| crate::fairness::commitment(&s)),
        }
    }

    /// The D13 timeout action for `seat`: Continue, Pass, Confirm, the lowest legal estimate,
    /// or the lowest legal card (ties: weakest suit first, AD12). `None` unless it is the
    /// seat's decision. Always a member of `legal_actions(seat)`.
    pub fn safe_action(&self, seat: Seat) -> Option<Action> {
        let legal = self.legal_actions(seat);
        match self.phase {
            Phase::Dash { .. } => legal.into_iter().find(|a| matches!(a, Action::DashDecision { dash: false })),
            Phase::Auction { .. } => legal.into_iter().find(|a| matches!(a, Action::Pass)),
            Phase::Confirm { .. } => legal.into_iter().find(|a| matches!(a, Action::Confirm)),
            Phase::Estimation { .. } => legal
                .into_iter()
                .filter_map(|a| match a {
                    Action::Estimate { num, super_trump: None } => Some((num, a)),
                    _ => None,
                })
                .min_by_key(|(n, _)| *n)
                .map(|(_, a)| a),
            Phase::Playing { .. } => legal
                .into_iter()
                .filter_map(|a| match a {
                    Action::Play { card } => Some((play_key(card), a)),
                    _ => None,
                })
                .min_by_key(|(k, _)| *k)
                .map(|(_, a)| a),
            Phase::RoundOver | Phase::GameOver => None,
        }
    }
}
