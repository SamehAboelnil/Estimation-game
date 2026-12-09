//! Receives finished games from room actors. Persistence arrives in M3-T5.
use super::FinishedGame;
use sqlx::PgPool;
use tokio::sync::mpsc;

/// Spawns the recorder task and returns the sender room actors use.
/// Placeholder until M3-T5: it only logs each finished game.
pub fn spawn_recorder(_pool: PgPool) -> mpsc::UnboundedSender<FinishedGame> {
    let (tx, mut rx) = mpsc::unbounded_channel::<FinishedGame>();
    tokio::spawn(async move {
        while let Some(game) = rx.recv().await {
            tracing::info!(room_id = %game.room_id, "game finished (recorder stub)");
        }
    });
    tx
}
