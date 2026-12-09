//! Dash, auction and confirm decisions and estimation.
use super::eval::{best_trump, dash_viable, evaluate_hand};
use crate::action::Action;
use crate::scoring::risk_level;
use crate::types::{Call, Trump};
use crate::view::PlayerView;
use rand::Rng;
use rand_chacha::ChaCha20Rng;

/// Dash iff legal and the hand is dash-viable (D21).
pub(crate) fn dash(view: &PlayerView) -> Action {
    let want = Action::DashDecision { dash: dash_viable(&view.hand) };
    if view.legal_actions.contains(&want) {
        want
    } else {
        Action::DashDecision { dash: false }
    }
}

/// Opens or calls at the hand's potential when it is at least 4 and legal; otherwise passes.
pub(crate) fn auction(view: &PlayerView) -> Action {
    let (trump, p) = best_trump(&view.hand);
    if p >= 4 {
        let call = Action::Call { call: Call { num: p.min(13), trump } };
        if view.legal_actions.contains(&call) {
            return call;
        }
    }
    Action::Pass
}

/// D2/D20: 20% chance (drawn every time) to raise by 1 when the hand supports it.
pub(crate) fn confirm(view: &PlayerView, rng: &mut ChaCha20Rng) -> Action {
    let draw = rng.gen_bool(0.2);
    let Some(high) = view.high_call else {
        return Action::Confirm;
    };
    let raise = Action::Raise { num: high.num.saturating_add(1) };
    let supported = evaluate_hand(&view.hand, high.trump.suit()).trick_potential > high.num;
    if draw && supported && view.legal_actions.contains(&raise) {
        raise
    } else {
        Action::Confirm
    }
}

const ALL_TRUMPS: [Trump; 5] = [Trump::Clubs, Trump::Diamonds, Trump::Hearts, Trump::Spades, Trump::NoTrump];
/// Smallest estimate that may carry a Super Call (D10).
const SUPER_MIN: u8 = 8;

/// True when no other seat estimates after the viewer (D6: the last estimator carries the Risk).
fn is_last_estimator(view: &PlayerView) -> bool {
    let others_pending = view.seats.iter().any(|s| {
        s.seat != view.seat
            && s.estimate.is_none()
            && s.dash != Some(true)
            && (view.color_round || view.caller != Some(s.seat))
    });
    !others_pending
}

/// Estimation (D6, D9, D10): estimate the hand's potential, nudged by legality, Risk and the
/// final-round chase; Super Call in color rounds when a non-preset trump is far stronger.
pub(crate) fn estimate(view: &PlayerView) -> Action {
    let trump = view
        .trump
        .or(view.high_call.map(|c| c.trump))
        .or(view.preset_trump)
        .unwrap_or(Trump::NoTrump);
    let mut target = evaluate_hand(&view.hand, trump.suit()).trick_potential;
    let best_other = view.seats.iter().filter(|s| s.seat != view.seat).map(|s| s.score).max();
    let mine = view.seats.iter().find(|s| s.seat == view.seat).map(|s| s.score);
    if view.round == view.total_rounds && matches!((mine, best_other), (Some(m), Some(o)) if m < o) {
        target = target.saturating_add(1);
    }
    let last = is_last_estimator(view);
    let total = view.estimate_total.unwrap_or(0);
    let risk = |num: u8| if last { risk_level(total.saturating_add(num)).unwrap_or(0) } else { 0 };
    let key = |num: u8, goal: u8| (num.abs_diff(goal), risk(num), num);

    if view.color_round {
        let preset_p = evaluate_hand(&view.hand, view.preset_trump.and_then(Trump::suit)).trick_potential;
        let best = ALL_TRUMPS
            .into_iter()
            .filter(|t| Some(*t) != view.preset_trump)
            .map(|t| (evaluate_hand(&view.hand, t.suit()).trick_potential, t))
            .max();
        if let Some((p, t)) = best {
            if p >= SUPER_MIN && p >= preset_p.saturating_add(2) {
                let pick = super_pick(view, t, p);
                if let Some(num) = pick {
                    return Action::Estimate { num, super_trump: Some(t) };
                }
            }
        }
    }
    view.legal_actions
        .iter()
        .filter_map(|a| match a {
            Action::Estimate { num, super_trump: None } => Some(*num),
            _ => None,
        })
        .min_by_key(|n| key(*n, target))
        .map_or_else(|| super::first_legal(view), |num| Action::Estimate { num, super_trump: None })
}

/// Legal Super Call number (>= 8) naming `t`, nearest to the hand's potential `p`.
fn super_pick(view: &PlayerView, t: Trump, p: u8) -> Option<u8> {
    view.legal_actions
        .iter()
        .filter_map(|a| match a {
            Action::Estimate { num, super_trump: Some(st) } if *st == t && *num >= SUPER_MIN => Some(*num),
            _ => None,
        })
        .min_by_key(|n| (n.abs_diff(p), *n))
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::game::Game;
    use crate::types::GameConfig;

    #[test]
    fn super_pick_is_nearest_legal_and_at_least_eight() {
        let mut g = Game::new(GameConfig::default(), [3; 32]);
        loop {
            while let Some(seat) = g.to_act() {
                let a = g.safe_action(seat).expect("safe");
                g.apply(seat, a).expect("apply");
            }
            if g.round() == 13 {
                break;
            }
            g.start_round([g.round(); 32]).expect("next");
        }
        g.start_round([99; 32]).expect("round 14");
        let seat = g.to_act().expect("turn");
        let v = g.view(seat);
        assert_eq!(super_pick(&v, Trump::Hearts, 9), Some(9));
        assert_eq!(super_pick(&v, Trump::Hearts, 5), Some(8));
        assert_eq!(super_pick(&v, Trump::Hearts, 13), Some(13));
        // The preset trump is never a legal Super Call.
        assert_eq!(super_pick(&v, Trump::NoTrump, 9), None);
    }
}
