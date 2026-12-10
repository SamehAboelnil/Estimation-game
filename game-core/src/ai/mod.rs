//! Expert bot (AD19). Pure: depends only on a [`PlayerView`] and a seeded RNG.
use crate::action::Action;
use crate::phase::Phase;
use crate::view::PlayerView;
use rand_chacha::ChaCha20Rng;

pub(crate) mod bid;
pub mod eval;
pub mod sameh;
pub mod sameh_record;
pub(crate) mod play;

/// Expert bot decision. Pure: depends only on `view` and `rng`.
/// Returns `None` iff `view.legal_actions` is empty; otherwise an element of `view.legal_actions`.
pub fn decide(view: &PlayerView, rng: &mut ChaCha20Rng) -> Option<Action> {
    if view.legal_actions.is_empty() {
        return None;
    }
    let a = match view.phase {
        Phase::Dash { .. } => bid::dash(view),
        Phase::Auction { .. } => bid::auction(view),
        Phase::Confirm { .. } => bid::confirm(view, rng),
        Phase::Estimation { .. } => bid::estimate(view),
        Phase::Playing { .. } => play::card(view),
        Phase::RoundOver | Phase::GameOver => return None,
    };
    debug_assert!(view.legal_actions.contains(&a), "bot chose illegal {a:?}");
    if view.legal_actions.contains(&a) {
        Some(a)
    } else {
        view.legal_actions.first().copied()
    }
}

/// First legal action; placeholder for phases whose strategy is a later task.
pub(crate) fn first_legal(view: &PlayerView) -> Action {
    view.legal_actions.first().copied().unwrap_or(Action::Pass)
}
