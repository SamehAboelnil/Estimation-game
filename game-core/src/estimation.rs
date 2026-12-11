//! Estimation phase for rounds 1-13 and color rounds 14-18 (D6, D9, D10, D15).
use crate::action::Action;
use crate::card::Suit;
use crate::error::GameError;
use crate::event::Event;
use crate::game::Game;
use crate::phase::Phase;
use crate::scoring::risk_level;
use crate::types::{OverUnder, Risk, Role, Seat, Trump};

/// Highest estimate in a color round.
const COLOR_MAX: u8 = 13;
/// Lowest estimate that may carry a Super Call.
const SUPER_CALL_MIN: u8 = 8;

impl Game {
    fn is_color_round(&self) -> bool {
        self.round >= self.cfg.first_color_round()
    }

    /// Seats that still estimate, in play order. Rounds 1-13: non-dashers after the caller;
    /// color rounds: all four from the opener.
    fn estimation_order(&self) -> Vec<Seat> {
        let (start, skip_dashers) = if self.is_color_round() {
            (self.rs.opener, false)
        } else {
            (self.rs.caller.unwrap_or(self.rs.opener).next(), true)
        };
        let caller = if self.is_color_round() { None } else { self.rs.caller };
        let mut v = Vec::new();
        let mut c = start;
        for _ in 0..4 {
            let skip = (skip_dashers && self.rs.is_dasher(c)) || Some(c) == caller;
            if !skip {
                v.push(c);
            }
            c = c.next();
        }
        v
    }

    /// Sum of the estimates made so far (the caller's number counts in rounds 1-13).
    pub(crate) fn running_total(&self) -> u8 {
        let made: u8 = self.rs.estimates.iter().flatten().sum();
        if self.is_color_round() {
            made
        } else {
            made + self.rs.high.map_or(0, |(_, c)| c.num)
        }
    }

    fn estimate_cap(&self) -> u8 {
        if self.is_color_round() {
            COLOR_MAX
        } else {
            self.rs.high.map_or(0, |(_, c)| c.num)
        }
    }

    /// Validates an estimate without mutating anything.
    fn check_estimate(&self, seat: Seat, num: u8, super_trump: Option<Trump>) -> Result<(), GameError> {
        if num > self.estimate_cap() {
            return Err(GameError::EstimateOutOfRange);
        }
        if let Some(t) = super_trump {
            let preset = Trump::preset(self.round);
            if !self.is_color_round() || num < SUPER_CALL_MIN || Some(t) == preset {
                return Err(GameError::SuperCallNotAllowed);
            }
        }
        let is_last = self.estimation_order().last() == Some(&seat);
        if is_last && self.running_total() + num == 13 {
            return Err(GameError::TotalThirteen);
        }
        Ok(())
    }

    /// Every legal `Estimate` action for `seat` (the seat to act).
    pub(crate) fn legal_estimates(&self, seat: Seat) -> Vec<Action> {
        let mut v = Vec::new();
        for num in 0..=self.estimate_cap() {
            if self.check_estimate(seat, num, None).is_ok() {
                v.push(Action::Estimate { num, super_trump: None });
            }
            if self.is_color_round() {
                for t in [Trump::Clubs, Trump::Diamonds, Trump::Hearts, Trump::Spades, Trump::NoTrump] {
                    if self.check_estimate(seat, num, Some(t)).is_ok() {
                        v.push(Action::Estimate { num, super_trump: Some(t) });
                    }
                }
            }
        }
        v
    }

    /// Applies an estimate by `seat` (the seat to act). Validates before mutating.
    pub(crate) fn do_estimate(
        &mut self,
        seat: Seat,
        num: u8,
        super_trump: Option<Trump>,
    ) -> Result<Vec<Event>, GameError> {
        self.check_estimate(seat, num, super_trump)?;
        self.rs.estimates[seat.index()] = Some(num);
        self.rs.super_trump[seat.index()] = super_trump;
        let mut ev = vec![Event::Estimated { seat, num, super_trump }];
        let next = self
            .estimation_order()
            .into_iter()
            .find(|s| self.rs.estimates[s.index()].is_none());
        match next {
            Some(turn) => self.phase = Phase::Estimation { turn },
            None => self.finish_estimation(&mut ev),
        }
        Ok(ev)
    }

    /// Fixes caller, trump, roles, total and Risk, then starts play.
    fn finish_estimation(&mut self, ev: &mut Vec<Event>) {
        let last = self.estimation_order().last().copied();
        let color = self.is_color_round();
        let (caller, trump) = if color {
            self.resolve_color_caller()
        } else {
            let caller = self.rs.caller.unwrap_or(self.rs.opener);
            let (num, trump) = self.rs.high.map_or((0, Trump::NoTrump), |(_, c)| (c.num, c.trump));
            self.rs.estimates[caller.index()] = Some(num);
            (caller, self.rs.trump.unwrap_or(trump))
        };
        self.rs.caller = Some(caller);
        self.rs.trump = Some(trump);
        let caller_est = self.rs.estimates[caller.index()].unwrap_or(0);
        let mut roles = [Role::Estimator; 4];
        for s in Seat::ALL {
            let est = self.rs.estimates[s.index()];
            roles[s.index()] = if self.rs.is_dasher(s) {
                Role::Dash
            } else if caller_est == 0 {
                // D15: nobody commits at 0, so no Caller / With.
                Role::Estimator
            } else if s == caller {
                Role::Caller
            } else if est == Some(caller_est) {
                Role::With
            } else {
                Role::Estimator
            };
        }
        self.rs.roles = Some(roles);
        let total: u8 = self.rs.estimates.iter().flatten().sum();
        self.rs.estimate_total = Some(total);
        let risk = last.and_then(|seat| risk_level(total).map(|level| Risk { seat, level }));
        self.rs.risk = risk;
        let over_under = if total > 13 { OverUnder::Over } else { OverUnder::Under };
        self.phase = Phase::Playing { turn: caller };
        ev.push(Event::EstimationDone { caller, trump, total, over_under, risk });
        // D58: announced once, from the dealt hands (all four still hold 13 cards), Dashers included.
        for s in Seat::ALL {
            let hand = &self.hands[s.index()];
            if [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs].iter().any(|su| !hand.iter().any(|c| c.suit == *su)) {
                self.rs.avoid[s.index()] = true;
                ev.push(Event::Avoid { seat: s });
            }
        }
    }

    /// D10: caller = highest estimate (ties: earliest from the opener); a Super Call by the
    /// caller renames trump, otherwise the preset applies. Other Super Calls are discarded.
    fn resolve_color_caller(&self) -> (Seat, Trump) {
        let mut best: Option<(Seat, u8)> = None;
        for s in self.estimation_order() {
            let e = self.rs.estimates[s.index()].unwrap_or(0);
            if best.is_none_or(|(_, b)| e > b) {
                best = Some((s, e));
            }
        }
        let caller = best.map_or(self.rs.opener, |(s, _)| s);
        let preset = Trump::preset(self.round).unwrap_or(Trump::NoTrump);
        let trump = self.rs.super_trump[caller.index()].unwrap_or(preset);
        (caller, trump)
    }
}

#[cfg(test)]
mod tests {
    /// The `EstimationDone` event of a batch (Avoid announcements follow it).
    fn done(ev: &[Event]) -> Option<&Event> {
        ev.iter().find(|e| matches!(e, Event::EstimationDone { .. }))
    }

    use super::*;
    use crate::card::{Card, Rank, Suit};
    use crate::types::{Call, GameConfig};

    const RANKS: [Rank; 13] = [
        Rank::Two, Rank::Three, Rank::Four, Rank::Five, Rank::Six, Rank::Seven, Rank::Eight,
        Rank::Nine, Rank::Ten, Rank::Jack, Rank::Queen, Rank::King, Rank::Ace,
    ];

    fn s(i: u8) -> Seat {
        Seat::new(i).expect("seat")
    }

    fn game() -> Game {
        let hands = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs]
            .map(|su| RANKS.iter().map(|r| Card::new(su, *r)).collect::<Vec<_>>());
        Game::with_deal(GameConfig::default(), hands).expect("deal")
    }

    fn est(n: u8) -> Action {
        Action::Estimate { num: n, super_trump: None }
    }

    /// Round 1 (opener S1): optional dashers, `caller` calls `num` with trump, others pass.
    fn to_estimation(dashers: &[u8], caller: u8, num: u8) -> Game {
        let mut g = game();
        for _ in 0..4 {
            let Some(t) = g.to_act() else { break };
            if !matches!(g.phase(), Phase::Dash { .. }) {
                break;
            }
            let d = dashers.contains(&(t.index() as u8));
            g.apply(t, Action::DashDecision { dash: d }).expect("dash");
        }
        loop {
            let t = g.to_act().expect("auction turn");
            let a = if t == s(caller) && g.rs.high.is_none() {
                Action::Call { call: Call { num, trump: Trump::Spades } }
            } else {
                Action::Pass
            };
            g.apply(t, a).expect("auction");
            if matches!(g.phase(), Phase::Confirm { .. }) {
                break;
            }
        }
        g.apply(s(caller), Action::Confirm).expect("confirm");
        g
    }

    #[test]
    fn order_starts_after_caller_and_skips_dashers() {
        let g = to_estimation(&[0], 2, 5);
        assert_eq!(g.phase(), Phase::Estimation { turn: s(3) });
        assert_eq!(g.estimation_order(), vec![s(3), s(1)]);
    }

    #[test]
    fn cap_is_caller_number_and_zero_is_legal() {
        let mut g = to_estimation(&[], 1, 5);
        assert_eq!(g.apply(s(2), est(6)), Err(GameError::EstimateOutOfRange));
        assert!(g.apply(s(2), est(0)).is_ok());
    }

    #[test]
    fn last_estimator_cannot_make_thirteen_and_error_leaves_state() {
        let mut g = to_estimation(&[], 1, 5);
        g.apply(s(2), est(3)).expect("s2");
        g.apply(s(3), est(2)).expect("s3");
        let before = g.clone();
        assert_eq!(g.apply(s(0), est(3)), Err(GameError::TotalThirteen));
        assert_eq!(g, before);
        assert!(!g.legal_estimates(s(0)).contains(&est(3)));
        assert_eq!(g.legal_estimates(s(0)).len(), 5); // 0,1,2,4,5
    }

    #[test]
    fn non_last_may_reach_thirteen_and_wrong_seat_rejected() {
        let mut g = to_estimation(&[], 1, 5);
        assert_eq!(g.apply(s(3), est(1)), Err(GameError::NotYourTurn));
        g.apply(s(2), est(5)).expect("s2");
        g.apply(s(3), est(3)).expect("s3 makes 13 so far, not last");
    }

    #[test]
    fn super_call_rejected_in_rounds_1_to_13() {
        let mut g = to_estimation(&[], 1, 8);
        let a = Action::Estimate { num: 8, super_trump: Some(Trump::Hearts) };
        assert_eq!(g.apply(s(2), a), Err(GameError::SuperCallNotAllowed));
    }

    #[test]
    fn roles_caller_with_estimator_dash_and_risk() {
        // S0 dashes, S1 calls 5; S2 estimates 5 (With), S3 estimates 2 (last): total 12.
        let mut g = to_estimation(&[0], 1, 5);
        g.apply(s(2), est(5)).expect("s2");
        let ev = g.apply(s(3), est(2)).expect("s3");
        assert_eq!(
            g.rs.roles,
            Some([Role::Dash, Role::Caller, Role::With, Role::Estimator])
        );
        assert_eq!(g.phase(), Phase::Playing { turn: s(1) });
        assert!(matches!(
            done(&ev),
            Some(Event::EstimationDone { total: 12, over_under: OverUnder::Under, risk: None, .. })
        ));
    }

    #[test]
    fn automatic_risk_levels_for_last_estimator() {
        // S1 calls 4, S2 0, S3 0, S0 0 -> total 4, |4-13| = 9 -> level 3 capped (floor 4).
        let mut g = to_estimation(&[], 1, 4);
        g.apply(s(2), est(0)).expect("s2");
        g.apply(s(3), est(0)).expect("s3");
        let ev = g.apply(s(0), est(0)).expect("s0");
        assert!(matches!(
            done(&ev),
            Some(Event::EstimationDone { risk: Some(Risk { level: 3, .. }), total: 4, .. })
        ));
        // Total 12 -> no risk; total 14 -> no risk (|diff| = 1).
        let mut g = to_estimation(&[], 1, 4);
        g.apply(s(2), est(4)).expect("s2");
        g.apply(s(3), est(4)).expect("s3");
        let ev = g.apply(s(0), est(2)).expect("s0");
        assert!(matches!(done(&ev), Some(Event::EstimationDone { risk: None, total: 14, .. })));
        // Total 15 -> level 1.
        let mut g = to_estimation(&[], 1, 4);
        g.apply(s(2), est(4)).expect("s2");
        g.apply(s(3), est(4)).expect("s3");
        let ev = g.apply(s(0), est(3)).expect("s0");
        assert!(matches!(
            done(&ev),
            Some(Event::EstimationDone { risk: Some(Risk { level: 1, seat }), .. }) if *seat == s(0)
        ));
    }

    /// Reaches round 14 (opener S2) through 13 void rounds.
    fn color_game() -> Game {
        let mut g = game();
        for _ in 0..13 {
            for _ in 0..4 {
                let t = g.to_act().expect("turn");
                g.apply(t, Action::DashDecision { dash: false }).expect("continue");
            }
            for _ in 0..4 {
                let t = g.to_act().expect("turn");
                g.apply(t, Action::Pass).expect("pass");
            }
            let hands = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs]
                .map(|su| RANKS.iter().map(|r| Card::new(su, *r)).collect::<Vec<_>>());
            g.start_round_with_deal(hands).expect("next round");
        }
        g
    }

    #[test]
    fn color_round_starts_with_opener_and_ties_go_to_earliest() {
        let mut g = color_game();
        assert_eq!((g.round(), g.phase()), (14, Phase::Estimation { turn: s(2) }));
        g.apply(s(2), est(4)).expect("s2");
        g.apply(s(3), est(4)).expect("s3");
        g.apply(s(0), est(1)).expect("s0");
        let ev = g.apply(s(1), est(1)).expect("s1");
        assert!(matches!(
            done(&ev),
            Some(Event::EstimationDone { caller, trump: Trump::NoTrump, total: 10, .. }) if *caller == s(2)
        ));
        assert_eq!(g.rs.roles, Some([Role::Estimator, Role::Estimator, Role::Caller, Role::With]));
    }

    #[test]
    fn color_super_call_range_and_preset_rejected() {
        let mut g = color_game();
        let sc = |n, t| Action::Estimate { num: n, super_trump: Some(t) };
        assert_eq!(g.apply(s(2), sc(8, Trump::NoTrump)), Err(GameError::SuperCallNotAllowed));
        assert_eq!(g.apply(s(2), sc(7, Trump::Spades)), Err(GameError::SuperCallNotAllowed));
        assert_eq!(g.apply(s(2), est(14)), Err(GameError::EstimateOutOfRange));
        assert!(g.apply(s(2), sc(8, Trump::Clubs)).is_ok());
    }

    #[test]
    fn color_all_zero_has_no_caller_or_with_but_tie_seat_leads() {
        let mut g = color_game();
        for t in [2, 3, 0] {
            g.apply(s(t), est(0)).expect("zero");
        }
        let ev = g.apply(s(1), est(0)).expect("last");
        assert_eq!(g.rs.roles, Some([Role::Estimator; 4]));
        assert_eq!(g.phase(), Phase::Playing { turn: s(2) });
        assert!(matches!(
            done(&ev),
            Some(Event::EstimationDone { caller, total: 0, risk: Some(Risk { level: 3, .. }), .. }) if *caller == s(2)
        ));
    }

    #[test]
    fn color_last_estimator_may_not_make_thirteen() {
        let mut g = color_game();
        g.apply(s(2), est(5)).expect("s2");
        g.apply(s(3), est(4)).expect("s3");
        g.apply(s(0), est(2)).expect("s0");
        assert_eq!(g.apply(s(1), est(2)), Err(GameError::TotalThirteen));
        let legal = g.legal_estimates(s(1));
        assert!(!legal.contains(&est(2)));
        assert!(legal.contains(&est(3)));
    }
}
