//! Bot decision switch point. Placeholder until M3-T5 swaps in `ai::decide`.
use game_core::{Action, Game, Seat};
use rand_chacha::ChaCha20Rng;

/// Chooses a bot action for `seat`. M3-T2/T3: the engine's safe action.
pub fn bot_action(game: &Game, seat: Seat, _rng: &mut ChaCha20Rng) -> Option<Action> {
    game.safe_action(seat)
}
