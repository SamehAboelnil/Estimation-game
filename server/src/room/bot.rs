//! Bot decisions: the Expert AI from `game_core::ai` (M2).
use game_core::{ai, Action, Game, Seat};
use rand_chacha::ChaCha20Rng;

/// Chooses a bot action for `seat` from that seat's own view; `None` when it has no legal action.
pub fn bot_action(game: &Game, seat: Seat, rng: &mut ChaCha20Rng) -> Option<Action> {
    ai::decide(&game.view(seat), rng)
}

/// Search budget for his moves (AD53).
const SAMEH_BUDGET: f64 = 0.25;

/// SamehTheBot's action from his own view (D45): `ai::sameh::decide` with that budget, inline.
pub fn sameh_action(game: &Game, seat: Seat) -> Option<Action> {
    let params = ai::sameh::Params::with_budget(SAMEH_BUDGET);
    ai::sameh::decide(&game.view(seat), game.round_actions(), &params).map(|m| m.action)
}
