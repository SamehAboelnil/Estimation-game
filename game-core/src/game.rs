//! Game lifecycle and the `apply` reducer (round lifecycle through scoring and game over).
use crate::action::Action;
use crate::auction::{beating_calls, call_in_range, first_non_dasher, next_bidder};
use crate::card::Card;
use crate::error::GameError;
use crate::event::Event;
use crate::phase::Phase;
use crate::rng::deal;
use crate::round::RoundState;
use crate::scoring::{next_multiplier, score_round, FinalResult, RoundResult, ScoringInput};
use crate::trick::Trick;
use crate::types::{Call, CompletedTrick, GameConfig, PlayedCard, Role, Seat};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;

/// Full game state. Never sent to clients (AD2).
#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
pub struct Game {
    pub(crate) cfg: GameConfig,
    pub(crate) round: u8,
    pub(crate) phase: Phase,
    pub(crate) hands: [Vec<Card>; 4],
    pub(crate) rs: RoundState,
    /// Opener of the next round (D5).
    next_opener: Seat,
    /// Multiplier armed for the next round (D11).
    armed: u8,
    scores: [i32; 4],
    final_result: Option<FinalResult>,
    /// Result of the most recently scored round, kept until the next deal.
    pub(crate) last_result: Option<RoundResult>,
    /// Seed of the current round's deal; `None` for constructed deals. Never put in a view (AD2).
    pub(crate) seed: Option<[u8; 32]>,
}

fn valid_deal(hands: &[Vec<Card>; 4]) -> bool {
    if hands.iter().any(|h| h.len() != 13) {
        return false;
    }
    hands.iter().flatten().copied().collect::<HashSet<Card>>().len() == 52
}

/// Tricks in every round.
const TRICKS_PER_ROUND: u8 = 13;

const FIRST_OPENER: Seat = Seat::ALL[1];

impl Game {
    /// Creates a game and deals round 1 from `seed`; phase is `Dash{turn: Seat(1)}`.
    pub fn new(cfg: GameConfig, seed: [u8; 32]) -> Game {
        let hands = deal(seed);
        debug_assert!(valid_deal(&hands));
        Self::build(cfg, hands, Some(seed))
    }

    /// Creates a game from explicit hands (tests/replays). Fails with `InvalidDeal`
    /// unless the hands are 4 x 13 distinct cards.
    pub fn with_deal(cfg: GameConfig, hands: [Vec<Card>; 4]) -> Result<Game, GameError> {
        if !valid_deal(&hands) {
            return Err(GameError::InvalidDeal);
        }
        Ok(Self::build(cfg, hands, None))
    }

    fn build(cfg: GameConfig, hands: [Vec<Card>; 4], seed: Option<[u8; 32]>) -> Game {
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
            last_result: None,
            seed: None,
        };
        g.begin_round(hands, seed);
        g
    }

    /// A game positioned just before round `round` is dealt, with the given opener, multiplier
    /// and scores, for SamehTheBot's search (AD51). `None` for round 0. Deal into it with
    /// `start_round_with_deal`.
    pub(crate) fn sameh_shell(round: u8, opener: Seat, multiplier: u8, scores: [i32; 4]) -> Option<Game> {
        Some(Game {
            cfg: GameConfig::default(),
            round: round.checked_sub(1)?,
            phase: Phase::RoundOver,
            hands: Default::default(),
            rs: RoundState::new(opener, multiplier),
            next_opener: opener,
            armed: multiplier,
            scores,
            final_result: None,
            last_result: None,
            seed: None,
        })
    }

    /// Deals the next round from `seed`. Only valid from `RoundOver`.
    pub fn start_round(&mut self, seed: [u8; 32]) -> Result<Vec<Event>, GameError> {
        let hands = deal(seed);
        self.start_hands(hands, Some(seed))
    }

    /// Deals the next round from explicit hands. Only valid from `RoundOver`.
    pub fn start_round_with_deal(&mut self, hands: [Vec<Card>; 4]) -> Result<Vec<Event>, GameError> {
        self.start_hands(hands, None)
    }

    fn start_hands(&mut self, hands: [Vec<Card>; 4], seed: Option<[u8; 32]>) -> Result<Vec<Event>, GameError> {
        match self.phase {
            Phase::GameOver => return Err(GameError::GameOver),
            Phase::RoundOver => {}
            _ => return Err(GameError::RoundNotOver),
        }
        if !valid_deal(&hands) {
            return Err(GameError::InvalidDeal);
        }
        Ok(self.begin_round(hands, seed))
    }

    fn begin_round(&mut self, hands: [Vec<Card>; 4], seed: Option<[u8; 32]>) -> Vec<Event> {
        self.round += 1;
        self.seed = seed;
        self.hands = hands;
        let opener = self.next_opener;
        self.rs = RoundState::new(opener, self.armed);
        self.last_result = None;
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
            Phase::Playing { .. } => {
                let trick = self.current_trick();
                let hand = &self.hands[seat.index()];
                hand.iter()
                    .filter(|c| trick.is_legal_play(**c, hand))
                    .map(|card| Action::Play { card: *card })
                    .collect()
            }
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
        let result = self.dispatch(seat, action);
        if result.is_ok() {
            self.rs.actions.push((seat, action));
        }
        result
    }

    /// The current round's actions in order. Public information; reset at each deal.
    pub fn round_actions(&self) -> &[(Seat, Action)] {
        &self.rs.actions
    }

    fn dispatch(&mut self, seat: Seat, action: Action) -> Result<Vec<Event>, GameError> {
        match (self.phase, action) {
            (Phase::Dash { .. }, Action::DashDecision { dash }) => Ok(self.do_dash(seat, dash)),
            (Phase::Auction { .. }, Action::Call { call }) => self.do_call(seat, call),
            (Phase::Auction { .. }, Action::Pass) => Ok(self.do_pass(seat)),
            (Phase::Confirm { .. }, Action::Confirm) => self.do_confirm(seat),
            (Phase::Playing { .. }, Action::Play { card }) => self.do_play(seat, card),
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
        self.rs.last_call[seat.index()] = Some(call);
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
            ev.push(Event::RoundVoid {
                round: self.round,
                next_multiplier: nm,
            });
            ev.extend(self.deal_revealed());
            let opener = self.rs.opener.next();
            ev.extend(self.finish_round(opener, nm));
        }
    }

    fn do_confirm(&mut self, seat: Seat) -> Result<Vec<Event>, GameError> {
        let call = match self.rs.high {
            Some((_, c)) => c,
            None => return Err(GameError::WrongPhase), // unreachable: Confirm always has a leader
        };
        self.rs.trump = Some(call.trump);
        self.rs.caller = Some(seat);
        self.phase = Phase::Estimation {
            turn: self.rs.next_nd(seat),
        };
        Ok(vec![Event::Confirmed { seat, call }])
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
        self.rs.last_call[seat.index()] = Some(call);
        self.rs.passed = [false; 4];
        let turn = self.rs.next_nd(seat);
        self.phase = Phase::Auction { turn };
        Ok(vec![Event::Raised { seat, call }])
    }

    /// Trick currently on the table, as a `Trick`.
    fn current_trick(&self) -> Trick {
        let mut t = Trick::new();
        for p in &self.rs.trick {
            t.play_card(p.seat.index(), p.card);
        }
        t
    }

    /// The `DealRevealed` event for the round just ended (D37), if the deal came from a seed.
    fn deal_revealed(&self) -> Option<Event> {
        self.seed.map(|seed| Event::DealRevealed {
            round: self.round,
            seed: crate::fairness::to_hex(&seed),
            commitment: crate::fairness::commitment(&seed),
        })
    }

    /// Ends the round: records the next opener and armed multiplier (AD18 b) and moves to
    /// `RoundOver`, or to `GameOver` after the last round (an armed multiplier is dropped, D11).
    fn finish_round(&mut self, next_opener: Seat, next_mult: u8) -> Option<Event> {
        self.next_opener = next_opener;
        if self.round == self.cfg.total_rounds() {
            self.armed = 1;
            let max = self.scores.iter().copied().max().unwrap_or(0);
            let result = FinalResult {
                scores: self.scores.to_vec(),
                winners: Seat::ALL
                    .into_iter()
                    .filter(|s| self.scores[s.index()] == max)
                    .collect(),
            };
            self.final_result = Some(result.clone());
            self.phase = Phase::GameOver;
            Some(Event::GameOver { result })
        } else {
            self.armed = next_mult;
            self.phase = Phase::RoundOver;
            None
        }
    }

    fn do_play(&mut self, seat: Seat, card: Card) -> Result<Vec<Event>, GameError> {
        let hand = &self.hands[seat.index()];
        if !hand.contains(&card) {
            return Err(GameError::CardNotInHand);
        }
        if !self.current_trick().is_legal_play(card, hand) {
            return Err(GameError::MustFollowSuit);
        }
        let led = self.rs.trick.first().map(|p| p.card.suit);
        let void = led.filter(|l| !hand.iter().any(|c| c.suit == *l));
        self.hands[seat.index()].retain(|c| *c != card);
        self.rs.trick.push(PlayedCard { seat, card });
        let mut ev = vec![Event::CardPlayed { seat, card }];
        if let Some(led) = void {
            self.rs.avoid[seat.index()] = true;
            ev.push(Event::Avoid { seat, led });
        }
        if self.rs.trick.len() < 4 {
            self.phase = Phase::Playing { turn: seat.next() };
        } else {
            self.complete_trick(&mut ev);
        }
        Ok(ev)
    }

    fn complete_trick(&mut self, ev: &mut Vec<Event>) {
        let trump = self.rs.trump.and_then(|t| t.suit());
        let leader = self.rs.trick.first().map_or(self.rs.opener, |p| p.seat);
        let winner = self
            .current_trick()
            .winner(trump)
            .and_then(|i| u8::try_from(i).ok())
            .and_then(Seat::new)
            .unwrap_or(leader);
        let trick = CompletedTrick {
            leader,
            cards: std::mem::take(&mut self.rs.trick),
            winner,
        };
        self.rs.tricks_won[winner.index()] += 1;
        self.rs.avoid = [false; 4];
        self.rs.completed.push(trick.clone());
        let number = u8::try_from(self.rs.completed.len()).unwrap_or(u8::MAX);
        ev.push(Event::TrickWon { trick, number });
        if number < TRICKS_PER_ROUND {
            self.phase = Phase::Playing { turn: winner };
        } else {
            self.score_round_end(ev);
        }
    }

    fn score_round_end(&mut self, ev: &mut Vec<Event>) {
        let input = ScoringInput {
            round: self.round,
            roles: self.rs.roles.unwrap_or([Role::Estimator; 4]),
            estimates: self.rs.estimates.map(|e| e.unwrap_or(0)),
            tricks: self.rs.tricks_won,
            risk: self.rs.risk,
            multiplier: self.rs.multiplier,
        };
        let mut result = score_round(&input);
        for p in &result.players {
            self.scores[p.seat.index()] += p.total;
        }
        result.scores_after = self.scores.to_vec();
        let next_mult = result.next_multiplier;
        self.last_result = Some(result.clone());
        ev.push(Event::RoundScored { result });
        ev.extend(self.deal_revealed());
        // D5: the next opener is this round's caller (D15: the leader in an all-zero color round).
        let opener = self.rs.caller.unwrap_or(self.rs.opener);
        ev.extend(self.finish_round(opener, next_mult));
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::card::{Rank, Suit};

    const RANKS: [Rank; 13] = [
        Rank::Two, Rank::Three, Rank::Four, Rank::Five, Rank::Six, Rank::Seven, Rank::Eight,
        Rank::Nine, Rank::Ten, Rank::Jack, Rank::Queen, Rank::King, Rank::Ace,
    ];

    fn s(i: u8) -> Seat {
        Seat::new(i).expect("seat")
    }

    #[test]
    fn avoid_flag_is_set_when_void_and_cleared_when_the_trick_ends() {
        let hands = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs]
            .map(|su| RANKS.iter().map(|r| Card::new(su, *r)).collect::<Vec<_>>());
        let mut g = Game::with_deal(GameConfig::default(), hands).expect("deal");
        for t in [1, 2, 3, 0] {
            g.apply(s(t), Action::DashDecision { dash: false }).expect("continue");
        }
        g.apply(s(1), Action::Call { call: Call { num: 4, trump: crate::types::Trump::Spades } })
            .expect("call");
        for t in [2, 3, 0] {
            g.apply(s(t), Action::Pass).expect("pass");
        }
        g.apply(s(1), Action::Confirm).expect("confirm");
        for t in [2, 3, 0] {
            g.apply(s(t), Action::Estimate { num: 1, super_trump: None }).expect("estimate");
        }
        let lead = Card::new(Suit::Hearts, Rank::Two);
        g.apply(s(1), Action::Play { card: lead }).expect("lead");
        let ev = g.apply(s(2), Action::Play { card: Card::new(Suit::Diamonds, Rank::Two) }).expect("avoid");
        assert_eq!(ev.last(), Some(&Event::Avoid { seat: s(2), led: Suit::Hearts }));
        assert!(g.rs.avoid[2] && !g.rs.avoid[1]);
        g.apply(s(3), Action::Play { card: Card::new(Suit::Clubs, Rank::Two) }).expect("p");
        g.apply(s(0), Action::Play { card: Card::new(Suit::Spades, Rank::Two) }).expect("p");
        assert_eq!(g.rs.avoid, [false; 4]);
        // S0 trumped in with the only spade played: S0 won and leads.
        assert_eq!(g.phase(), Phase::Playing { turn: s(0) });
    }
}
