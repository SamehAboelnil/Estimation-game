//! Bot decisions: the Expert AI from `game_core::ai` (M2).
use game_core::{ai, Action, Game, Seat};
use rand_chacha::ChaCha20Rng;

/// Chooses a bot action for `seat` from that seat's own view; `None` when it has no legal action.
pub fn bot_action(game: &Game, seat: Seat, rng: &mut ChaCha20Rng) -> Option<Action> {
    ai::decide(&game.view(seat), rng)
}
