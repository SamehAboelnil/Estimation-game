//! Account purge job (AD31, D29).
use std::time::Duration;

use chrono::{DateTime, Utc};
use sqlx::PgPool;
use uuid::Uuid;

/// Days a soft-deleted account is kept before it is purged.
pub const PURGE_AFTER_DAYS: i64 = 30;
/// Display name written into `games.seats` for a purged player.
pub const DELETED_PLAYER_NAME: &str = "Deleted player";
/// Delay after boot before the first purge run.
pub const FIRST_RUN_DELAY: Duration = Duration::from_secs(60);
/// Interval between purge runs.
pub const RUN_INTERVAL: Duration = Duration::from_secs(24 * 60 * 60);

/// Anonymises every account soft-deleted more than 30 days before `now` and not yet purged,
/// in one transaction. Removes OAuth links and refresh tokens, renames the player in
/// `games.seats`, and sets `purged_at`. XP, stats and game rows stay. Returns the number
/// of accounts purged; a second run with the same `now` returns 0.
pub async fn purge_deleted_accounts(pool: &PgPool, now: DateTime<Utc>) -> sqlx::Result<u64> {
    let cutoff = now - chrono::Duration::days(PURGE_AFTER_DAYS);
    let mut tx = pool.begin().await?;

    // Requests and declines stop counting after 14 days (FRIENDS1): drop the old rows on every run.
    sqlx::query!("DELETE FROM friend_links WHERE kind IN ('request', 'declined') AND since < $1::timestamptz - interval '14 days'", now)
        .execute(&mut *tx)
        .await?;

    let ids: Vec<Uuid> = sqlx::query_scalar!(
        r#"UPDATE users
           SET username      = 'deleted_' || replace(id::text, '-', ''),
               email         = id::text || '@deleted.invalid',
               password_hash = '!',
               nickname      = NULL,
               avatar_url    = NULL,
               avatar_config = '{}'::jsonb,
               device_token  = NULL,
               purged_at     = $2
           WHERE deleted_at < $1 AND purged_at IS NULL
           RETURNING id"#,
        cutoff,
        now,
    )
    .fetch_all(&mut *tx)
    .await?;

    if ids.is_empty() {
        tx.commit().await?;
        return Ok(0);
    }

    sqlx::query!("DELETE FROM friend_links WHERE owner = ANY($1) OR other = ANY($1)", &ids)
        .execute(&mut *tx)
        .await?;
    sqlx::query!("UPDATE users SET friend_code = NULL WHERE id = ANY($1)", &ids)
        .execute(&mut *tx)
        .await?;
    sqlx::query!("DELETE FROM user_oauth_providers WHERE user_id = ANY($1)", &ids)
        .execute(&mut *tx)
        .await?;
    sqlx::query!("DELETE FROM refresh_tokens WHERE user_id = ANY($1)", &ids)
        .execute(&mut *tx)
        .await?;

    let id_strings: Vec<String> = ids.iter().map(Uuid::to_string).collect();
    sqlx::query!(
        r#"UPDATE games
           SET seats = (
               SELECT COALESCE(jsonb_agg(
                          CASE WHEN t.e->>'user_id' = ANY($2)
                               THEN jsonb_set(t.e, '{username}', to_jsonb($3::text))
                               ELSE t.e END
                          ORDER BY t.ord), '[]'::jsonb)
               FROM jsonb_array_elements(games.seats) WITH ORDINALITY AS t(e, ord))
           WHERE players && $1"#,
        &ids,
        &id_strings,
        DELETED_PLAYER_NAME,
    )
    .execute(&mut *tx)
    .await?;

    tx.commit().await?;
    Ok(ids.len() as u64)
}

/// Spawns the purge task: first run 60 s after boot, then daily. Failures are logged.
pub fn spawn_purge_job(pool: PgPool) -> tokio::task::JoinHandle<()> {
    tokio::spawn(async move {
        tokio::time::sleep(FIRST_RUN_DELAY).await;
        let mut tick = tokio::time::interval(RUN_INTERVAL);
        loop {
            tick.tick().await;
            match purge_deleted_accounts(&pool, Utc::now()).await {
                Ok(n) => tracing::info!(purged = n, "account purge run"),
                Err(e) => tracing::error!(error = %e, "account purge failed"),
            }
        }
    })
}
