//! SamehTheBot's online game records (D46, AD53): one JSON line per finished game, appended to
//! the file named by `SAMEH_HISTORY_FILE`. The record holds only his own cards and actions and
//! public results by seat number (see `GameRecord`). Errors are logged; a game never waits on it.
use game_core::ai::sameh_record::GameRecord;
use std::path::PathBuf;
use tokio::io::AsyncWriteExt;
use tokio::sync::mpsc;

/// Spawns the writer task and returns the sender room actors use.
pub fn spawn_history_writer(path: PathBuf) -> mpsc::UnboundedSender<GameRecord> {
    let (tx, mut rx) = mpsc::unbounded_channel::<GameRecord>();
    tokio::spawn(async move {
        while let Some(rec) = rx.recv().await {
            if let Err(e) = append(&path, &rec).await {
                tracing::error!(error = %e, "sameh history write failed");
            }
        }
    });
    tx
}

#[derive(Debug, thiserror::Error)]
enum WriteError {
    #[error("serialize: {0}")]
    Json(#[from] serde_json::Error),
    #[error("io: {0}")]
    Io(#[from] std::io::Error),
}

async fn append(path: &std::path::Path, rec: &GameRecord) -> Result<(), WriteError> {
    let mut line = serde_json::to_string(rec)?;
    line.push('\n');
    if let Some(dir) = path.parent().filter(|d| !d.as_os_str().is_empty()) {
        tokio::fs::create_dir_all(dir).await?;
    }
    let mut f = tokio::fs::OpenOptions::new().create(true).append(true).open(path).await?;
    f.write_all(line.as_bytes()).await?;
    f.flush().await?;
    Ok(())
}
