//! Round scoring (D1, D6, D7, D9, D11, D12, D15, D18). Pure functions, no I/O.
use serde::{Deserialize, Serialize};

use crate::types::{OverUnder, Risk, Role, Seat};

/// Points for a Dash Call made or missed in an Over round (D1).
const DASH_OVER: i32 = 25;
/// Points for a Dash Call made or missed in an Under round (D1).
const DASH_UNDER: i32 = 33;
/// Bonus or penalty for Caller/With, sole winner/loser and each Risk level.
const BONUS: i32 = 10;
/// Highest multiplier (D11).
const MAX_MULTIPLIER: u8 = 4;
/// Highest Risk level (D6).
const MAX_RISK_LEVEL: u8 = 3;

/// One seat's score for a round, broken down by component.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub struct PlayerRoundScore {
    /// The seat.
    pub seat: Seat,
    /// Role in this round.
    pub role: Role,
    /// The seat's estimate (0 for a Dash Call).
    pub estimate: u8,
    /// Tricks actually won.
    pub tricks: u8,
    /// Estimate met exactly (for a Dash Call: zero tricks).
    pub made: bool,
    /// Base points: `10 + tricks` if made, `-|tricks - estimate|` if missed.
    pub base: i32,
    /// Caller/With bonus or penalty (±10).
    pub call_bonus: i32,
    /// Sole winner/loser bonus or penalty (±10).
    pub sole_bonus: i32,
    /// Risk bonus or penalty (±10 per level).
    pub risk: i32,
    /// Dash Call points (±25 Over, ±33 Under).
    pub dash: i32,
    /// Multiplier applied (D11).
    pub multiplier: u8,
    /// `(base + call_bonus + sole_bonus + risk + dash) × multiplier`.
    pub total: i32,
}

/// The scored result of one round.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct RoundResult {
    /// Round number (1-based).
    pub round: u8,
    /// Every non-Dash player missed (D7): everything scores 0.
    pub saaydeh: bool,
    /// Sum of all estimates, the caller's included.
    pub estimate_total: u8,
    /// Over if the total is above 13, otherwise Under.
    pub over_under: OverUnder,
    /// Multiplier used for this round.
    pub multiplier: u8,
    /// Multiplier armed for the next round (D11).
    pub next_multiplier: u8,
    /// Per-seat scores, indexed by seat.
    pub players: Vec<PlayerRoundScore>,
    /// Cumulative scores after this round, by seat (filled in by the game).
    pub scores_after: Vec<i32>,
}

/// Final standings after the last round.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct FinalResult {
    /// Final scores by seat.
    pub scores: Vec<i32>,
    /// All seats tied on the maximum score.
    pub winners: Vec<Seat>,
}

/// Everything `score_round` needs.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct ScoringInput {
    /// Round number (1-based).
    pub round: u8,
    /// Role of each seat.
    pub roles: [Role; 4],
    /// Estimates by seat (the caller's number for the caller, 0 for dashers).
    pub estimates: [u8; 4],
    /// Tricks won by seat; must sum to 13.
    pub tricks: [u8; 4],
    /// Automatic Risk of the last estimator, if any (D6).
    pub risk: Option<Risk>,
    /// Multiplier armed for this round.
    pub multiplier: u8,
}

/// Risk level for a total of estimates (D6): `floor(|total - 13| / 2)`, max 3; `None` if below 1.
pub fn risk_level(total: u8) -> Option<u8> {
    let level = (i16::from(total) - 13).unsigned_abs() / 2;
    let level = level.min(u16::from(MAX_RISK_LEVEL));
    // level is at most 3, so the conversion cannot fail; 0 maps to None.
    u8::try_from(level).ok().filter(|l| *l >= 1)
}

/// Multiplier armed for the next round (D11): a scored round resets to 1,
/// a void or Sa'aydeh round doubles it, capped at 4.
pub fn next_multiplier(current: u8, round_scored: bool) -> u8 {
    if round_scored {
        1
    } else {
        current.saturating_mul(2).min(MAX_MULTIPLIER)
    }
}

/// Scores one round. Pure; `scores_after` is left empty for the caller to fill.
pub fn score_round(input: &ScoringInput) -> RoundResult {
    let estimate_wide: u16 = input.estimates.iter().map(|e| u16::from(*e)).sum();
    let estimate_total = u8::try_from(estimate_wide).unwrap_or(u8::MAX);
    let over_under = if estimate_wide > 13 {
        OverUnder::Over
    } else {
        OverUnder::Under
    };
    let dash_points = match over_under {
        OverUnder::Over => DASH_OVER,
        OverUnder::Under => DASH_UNDER,
    };

    let is_dash = |i: usize| input.roles[i] == Role::Dash;
    let made = |i: usize| input.tricks[i] == input.estimates[i];
    let non_dash: Vec<usize> = (0..4).filter(|i| !is_dash(*i)).collect();
    let made_count = non_dash.iter().filter(|i| made(**i)).count();
    let missed_count = non_dash.len() - made_count;
    // D7: every non-Dash player missed. (No non-Dash players cannot happen in play.)
    let saaydeh = !non_dash.is_empty() && made_count == 0;

    let mut players = Vec::with_capacity(4);
    for seat in Seat::ALL {
        let i = seat.index();
        let ok = if is_dash(i) {
            input.tricks[i] == 0
        } else {
            made(i)
        };
        let mut p = PlayerRoundScore {
            seat,
            role: input.roles[i],
            estimate: input.estimates[i],
            tricks: input.tricks[i],
            made: ok,
            base: 0,
            call_bonus: 0,
            sole_bonus: 0,
            risk: 0,
            dash: 0,
            multiplier: input.multiplier,
            total: 0,
        };
        if !saaydeh {
            if is_dash(i) {
                p.dash = if ok { dash_points } else { -dash_points };
            } else {
                let sign = if ok { 1 } else { -1 };
                p.base = if ok {
                    10 + i32::from(input.tricks[i])
                } else {
                    -(i32::from(input.tricks[i]) - i32::from(input.estimates[i])).abs()
                };
                if matches!(input.roles[i], Role::Caller | Role::With) {
                    p.call_bonus = sign * BONUS;
                }
                let sole = if ok { made_count == 1 } else { missed_count == 1 };
                if sole {
                    p.sole_bonus = sign * BONUS;
                }
                if let Some(r) = input.risk {
                    if r.seat == seat {
                        p.risk = sign * BONUS * i32::from(r.level.min(MAX_RISK_LEVEL));
                    }
                }
            }
        }
        p.total = (p.base + p.call_bonus + p.sole_bonus + p.risk + p.dash)
            * i32::from(input.multiplier);
        players.push(p);
    }

    RoundResult {
        round: input.round,
        saaydeh,
        estimate_total,
        over_under,
        multiplier: input.multiplier,
        next_multiplier: next_multiplier(input.multiplier, !saaydeh),
        players,
        scores_after: Vec::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn risk_level_table() {
        for t in [12, 14] {
            assert_eq!(risk_level(t), None, "{t}");
        }
        for t in [11, 15, 10, 16] {
            assert_eq!(risk_level(t), Some(1), "{t}");
        }
        for t in [9, 17, 8, 18] {
            assert_eq!(risk_level(t), Some(2), "{t}");
        }
        for t in [7, 19, 0, 39] {
            assert_eq!(risk_level(t), Some(3), "{t}");
        }
        assert_eq!(risk_level(13), None);
    }

    #[test]
    fn next_multiplier_table() {
        assert_eq!(next_multiplier(1, false), 2);
        assert_eq!(next_multiplier(2, false), 4);
        assert_eq!(next_multiplier(4, false), 4);
        for m in [1, 2, 4] {
            assert_eq!(next_multiplier(m, true), 1);
        }
    }
}

/// A seat's place in the running totals (D61).
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum Standing {
    /// Tied for the highest total.
    King,
    /// Tied for the lowest total.
    Kouz,
}

/// King for every seat tied on the highest total, Kouz for every seat tied on the lowest; nobody
/// when all four totals are equal (this includes all zeros before any scored round).
pub fn standings(scores: [i32; 4]) -> [Option<Standing>; 4] {
    let max = scores.iter().copied().max().unwrap_or(0);
    let min = scores.iter().copied().min().unwrap_or(0);
    if max == min {
        return [None; 4];
    }
    scores.map(|s| {
        if s == max {
            Some(Standing::King)
        } else if s == min {
            Some(Standing::Kouz)
        } else {
            None
        }
    })
}

#[cfg(test)]
mod standing_tests {
    use super::*;
    use Standing::{King, Kouz};

    #[test]
    fn all_equal_gives_nobody_including_all_zero() {
        assert_eq!(standings([0; 4]), [None; 4]);
        assert_eq!(standings([7; 4]), [None; 4]);
        assert_eq!(standings([-3; 4]), [None; 4]);
    }

    #[test]
    fn one_king_one_kouz() {
        assert_eq!(standings([10, 0, 5, -2]), [Some(King), None, None, Some(Kouz)].map(|x| x));
    }

    #[test]
    fn tie_for_top_all_get_king() {
        assert_eq!(standings([9, 9, 1, 3]), [Some(King), Some(King), Some(Kouz), None]);
    }

    #[test]
    fn tie_for_bottom_all_get_kouz() {
        assert_eq!(standings([9, 4, 4, 4]), [Some(King), Some(Kouz), Some(Kouz), Some(Kouz)]);
    }

    #[test]
    fn all_negative_lowest_is_kouz_highest_is_king() {
        assert_eq!(standings([-5, -20, -10, -5]), [Some(King), Some(Kouz), None, Some(King)]);
    }

    #[test]
    fn lowest_is_kouz_even_when_positive() {
        assert_eq!(standings([30, 12, 20, 25]), [Some(King), Some(Kouz), None, None]);
    }
}
