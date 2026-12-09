//! Receives finished games from room actors and persists them (AD23).
use super::FinishedGame;
use crate::db::games::record_finished_game;
use sqlx::PgPool;
use tokio::sync::mpsc;

/// Spawns the recorder task and returns the sender room actors use.
/// Errors are logged; the task never panics.
pub fn spawn_recorder(pool: PgPool) -> mpsc::UnboundedSender<FinishedGame> {
    let (tx, mut rx) = mpsc::unbounded_channel::<FinishedGame>();
    tokio::spawn(async move {
        while let Some(game) = rx.recv().await {
            match record_finished_game(&pool, &game).await {
                Ok(inserted) => {
                    tracing::info!(room_id = %game.room_id, inserted, "game recorded")
                }
                Err(e) => tracing::error!(room_id = %game.room_id, error = %e, "recording game failed"),
            }
        }
    });
    tx
}
