//! Card play strategy (M2-T3). Until then: first legal action.
use crate::action::Action;
use crate::view::PlayerView;

/// Chooses a card to play.
pub(crate) fn card(view: &PlayerView) -> Action {
    super::first_legal(view)
}
