//! Dash, auction and confirm decisions (estimation lands in M2-T2).
use super::eval::{best_trump, dash_viable, evaluate_hand};
use crate::action::Action;
use crate::types::Call;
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

/// Estimation strategy (M2-T2). Until then: first legal action.
pub(crate) fn estimate(view: &PlayerView) -> Action {
    super::first_legal(view)
}

