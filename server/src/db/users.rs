use sqlx::PgPool;
use uuid::Uuid;

/// Full user row from DB.
#[derive(Debug, sqlx::FromRow)]
pub struct UserRow {
    pub id: Uuid,
    pub username: String,
    pub email: String,
    pub password_hash: String,
    pub xp: i32,
    pub level: i32,
    pub coins: i32,
    pub avatar_config: serde_json::Value,
}

/// Compute level from XP: 1 level per 1 000 XP, capped at 100.
pub fn level_for_xp(xp: i32) -> i32 {
    (1 + xp / 1_000).min(100)
}

/// Fetches a user by ID. Returns `None` if not found, soft-deleted or purged (D29).
pub async fn get_by_id(pool: &PgPool, id: Uuid) -> sqlx::Result<Option<UserRow>> {
    sqlx::query_as!(
        UserRow,
        r#"SELECT id, username, email, password_hash, xp, level, coins,
                  avatar_config as "avatar_config: serde_json::Value"
           FROM users WHERE id = $1 AND deleted_at IS NULL AND purged_at IS NULL"#,
        id
    )
    .fetch_optional(pool)
    .await
}

/// Fetches a user by email.
pub async fn get_by_email(pool: &PgPool, email: &str) -> sqlx::Result<Option<UserRow>> {
    sqlx::query_as!(
        UserRow,
        r#"SELECT id, username, email, password_hash, xp, level, coins,
                  avatar_config as "avatar_config: serde_json::Value"
           FROM users WHERE email = $1"#,
        email
    )
    .fetch_optional(pool)
    .await
}

/// Update a user's username and/or avatar_config. Fields are only changed if `Some`.
/// Returns the updated row.
pub async fn update_user(
    pool: &PgPool,
    id: Uuid,
    username: Option<&str>,
    avatar_config: Option<&serde_json::Value>,
) -> sqlx::Result<Option<UserRow>> {
    sqlx::query_as!(
        UserRow,
        r#"UPDATE users
           SET username      = COALESCE($2, username),
               avatar_config = COALESCE($3, avatar_config)
           WHERE id = $1
           RETURNING id, username, email, password_hash, xp, level, coins,
                     avatar_config as "avatar_config: serde_json::Value""#,
        id,
        username as Option<&str>,
        avatar_config as Option<&serde_json::Value>,
    )
    .fetch_optional(pool)
    .await
}

/// Award XP to a player at game end, recalculate level.
/// Returns the new (xp, level) or None if user not found.
pub async fn award_xp(pool: &PgPool, id: Uuid, xp_delta: i32) -> sqlx::Result<Option<(i32, i32)>> {
    let row = sqlx::query!(
        r#"UPDATE users
           SET xp    = xp + $2,
               level = LEAST(1 + (xp + $2) / 1000, 100)
           WHERE id = $1
           RETURNING xp, level"#,
        id,
        xp_delta,
    )
    .fetch_optional(pool)
    .await?;
    Ok(row.map(|r| (r.xp, r.level)))
}

/// Fetch top `limit` users ordered by XP descending for the leaderboard.
pub async fn get_leaderboard(pool: &PgPool, limit: i64) -> sqlx::Result<Vec<LeaderboardRow>> {
    // sim_* accounts are test bots and never appear on a board (D44).
    sqlx::query_as!(
        LeaderboardRow,
        r#"SELECT id, username, xp, level, coins,
                  avatar_config as "avatar_config: serde_json::Value"
           FROM users
           WHERE deleted_at IS NULL AND purged_at IS NULL AND username NOT ILIKE 'sim\_%'
           ORDER BY xp DESC
           LIMIT $1"#,
        limit,
    )
    .fetch_all(pool)
    .await
}

/// Lightweight row for leaderboard responses.
#[derive(Debug, sqlx::FromRow, serde::Serialize)]
pub struct LeaderboardRow {
    pub id: Uuid,
    pub username: String,
    pub xp: i32,
    pub level: i32,
    pub coins: i32,
    pub avatar_config: serde_json::Value,
}

/// Whether the user has closed-beta access (AD22). Unknown users have none.
pub async fn has_beta_access(pool: &PgPool, id: Uuid) -> sqlx::Result<bool> {
    let row = sqlx::query!("SELECT beta_access FROM users WHERE id = $1", id)
        .fetch_optional(pool)
        .await?;
    Ok(row.is_some_and(|r| r.beta_access))
}

/// Grants or revokes closed-beta access.
pub async fn set_beta_access(pool: &PgPool, id: Uuid, beta: bool) -> sqlx::Result<()> {
    sqlx::query!("UPDATE users SET beta_access = $2 WHERE id = $1", id, beta)
        .execute(pool)
        .await?;
    Ok(())
}
