//! Friend queries (FRIENDS1 S1; AD59). Every read of another person joins live users
//! (`deleted_at` and `purged_at` null), so a deleted account vanishes at once (D29). Every
//! mutation first calls [`lock_pair`]. Nothing here logs names or codes.
use chrono::{DateTime, Utc};
use sqlx::{PgConnection, Row};
use std::collections::HashMap;
use uuid::Uuid;

/// Friends a person may have.
pub const MAX_FRIENDS: i64 = 100;

/// One `friend_links` row as the owner sees it.
#[derive(Clone, Debug)]
pub struct Link {
    /// `friend`, `request`, `declined` or `block`.
    pub kind: String,
    /// When it was written.
    pub since: DateTime<Utc>,
    /// Younger than 14 days (requests and declines stop counting after that).
    pub fresh: bool,
}

/// A live person for lists.
#[derive(Clone, Debug)]
pub struct Person {
    /// Account id.
    pub id: Uuid,
    /// Display name.
    pub username: String,
}

/// Locks both live user rows in id order, `FOR NO KEY UPDATE`; `false` if either is gone.
pub async fn lock_pair(conn: &mut PgConnection, a: Uuid, b: Uuid) -> sqlx::Result<bool> {
    let ids = [a, b];
    let rows = sqlx::query_scalar!(
        "SELECT id FROM users WHERE id = ANY($1) AND deleted_at IS NULL AND purged_at IS NULL ORDER BY id FOR NO KEY UPDATE",
        &ids[..]
    )
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows.len() == 2)
}

/// What `owner` did about `other`, if anything.
pub async fn link(conn: &mut PgConnection, owner: Uuid, other: Uuid) -> sqlx::Result<Option<Link>> {
    let r = sqlx::query!(
        r#"SELECT kind, since, since > now() - interval '14 days' AS "fresh!"
           FROM friend_links WHERE owner = $1 AND other = $2"#,
        owner,
        other
    )
    .fetch_optional(&mut *conn)
    .await?;
    Ok(r.map(|r| Link { kind: r.kind, since: r.since, fresh: r.fresh }))
}

/// Writes (or replaces) `owner`'s row about `other`, with `since = now()`.
pub async fn set_link(conn: &mut PgConnection, owner: Uuid, other: Uuid, kind: &str) -> sqlx::Result<()> {
    sqlx::query!(
        "INSERT INTO friend_links (owner, other, kind) VALUES ($1, $2, $3)
         ON CONFLICT (owner, other) DO UPDATE SET kind = EXCLUDED.kind, since = now()",
        owner,
        other,
        kind
    )
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Turns `owner`'s `request` row into `declined`, keeping its date.
pub async fn decline(conn: &mut PgConnection, owner: Uuid, other: Uuid) -> sqlx::Result<()> {
    sqlx::query!("UPDATE friend_links SET kind = 'declined' WHERE owner = $1 AND other = $2 AND kind = 'request'", owner, other)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Deletes `owner`'s row about `other`.
pub async fn delete_link(conn: &mut PgConnection, owner: Uuid, other: Uuid) -> sqlx::Result<()> {
    sqlx::query!("DELETE FROM friend_links WHERE owner = $1 AND other = $2", owner, other).execute(&mut *conn).await?;
    Ok(())
}

/// Deletes `owner`'s row about `other` only if it is a `request` or `declined` row.
pub async fn delete_pending(conn: &mut PgConnection, owner: Uuid, other: Uuid) -> sqlx::Result<()> {
    sqlx::query!(
        "DELETE FROM friend_links WHERE owner = $1 AND other = $2 AND kind IN ('request', 'declined')",
        owner,
        other
    )
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Makes two people friends: one `friend` row each way, replacing any request rows.
pub async fn make_friends(conn: &mut PgConnection, a: Uuid, b: Uuid) -> sqlx::Result<()> {
    set_link(conn, a, b, "friend").await?;
    set_link(conn, b, a, "friend").await
}

/// Ends a friendship on both sides.
pub async fn unfriend(conn: &mut PgConnection, a: Uuid, b: Uuid) -> sqlx::Result<()> {
    sqlx::query!(
        "DELETE FROM friend_links WHERE kind = 'friend' AND ((owner = $1 AND other = $2) OR (owner = $2 AND other = $1))",
        a,
        b
    )
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Live friends of `user`.
pub async fn friend_count(conn: &mut PgConnection, user: Uuid) -> sqlx::Result<i64> {
    sqlx::query_scalar!(
        r#"SELECT count(*) AS "n!" FROM friend_links fl
           JOIN users u ON u.id = fl.other AND u.deleted_at IS NULL AND u.purged_at IS NULL
           WHERE fl.owner = $1 AND fl.kind = 'friend'"#,
        user
    )
    .fetch_one(&mut *conn)
    .await
}

/// Whether the two people sat at one finished game.
pub async fn shared_game(conn: &mut PgConnection, a: Uuid, b: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT 1 FROM game_players x JOIN game_players y ON y.game_id = x.game_id
                          WHERE x.user_id = $1 AND y.user_id = $2) AS "e!""#,
        a,
        b
    )
    .fetch_one(&mut *conn)
    .await
}

/// Live account by username: the exact spelling first, else the one case-insensitive match
/// (several such matches find nobody).
pub async fn find_by_username(conn: &mut PgConnection, name: &str) -> sqlx::Result<Option<Uuid>> {
    let exact = sqlx::query_scalar!(
        "SELECT id FROM users WHERE username = $1 AND deleted_at IS NULL AND purged_at IS NULL",
        name
    )
    .fetch_optional(&mut *conn)
    .await?;
    if exact.is_some() {
        return Ok(exact);
    }
    let all = sqlx::query_scalar!(
        "SELECT id FROM users WHERE lower(username) = lower($1) AND deleted_at IS NULL AND purged_at IS NULL LIMIT 2",
        name
    )
    .fetch_all(&mut *conn)
    .await?;
    Ok(if all.len() == 1 { all.first().copied() } else { None })
}

/// Live account that owns this personal-link code.
pub async fn find_by_code(conn: &mut PgConnection, code: &str) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar!(
        "SELECT id FROM users WHERE friend_code = $1 AND deleted_at IS NULL AND purged_at IS NULL",
        code
    )
    .fetch_optional(&mut *conn)
    .await
}

/// Live account by id.
pub async fn is_live(conn: &mut PgConnection, user: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT 1 FROM users WHERE id = $1 AND deleted_at IS NULL AND purged_at IS NULL) AS "e!""#,
        user
    )
    .fetch_one(&mut *conn)
    .await
}

/// The person's code and two switches.
pub async fn settings(conn: &mut PgConnection, user: Uuid) -> sqlx::Result<(Option<String>, bool, bool)> {
    let r = sqlx::query!("SELECT friend_code, appear_offline, allow_invites FROM users WHERE id = $1", user)
        .fetch_one(&mut *conn)
        .await?;
    Ok((r.friend_code, r.appear_offline, r.allow_invites))
}

/// Stores `code` if the person has none (or `force`); `false` if it was taken by someone else.
pub async fn store_code(conn: &mut PgConnection, user: Uuid, code: &str, force: bool) -> sqlx::Result<bool> {
    let r = sqlx::query!(
        "UPDATE users SET friend_code = $2 WHERE id = $1 AND ($3 OR friend_code IS NULL)",
        user,
        code,
        force
    )
    .execute(&mut *conn)
    .await;
    match r {
        Ok(_) => Ok(true),
        Err(sqlx::Error::Database(e)) if e.is_unique_violation() => Ok(false),
        Err(e) => Err(e),
    }
}

/// Changes the switches that are given.
pub async fn update_switches(
    conn: &mut PgConnection,
    user: Uuid,
    appear_offline: Option<bool>,
    allow_invites: Option<bool>,
) -> sqlx::Result<()> {
    sqlx::query!(
        "UPDATE users SET appear_offline = COALESCE($2, appear_offline), allow_invites = COALESCE($3, allow_invites) WHERE id = $1",
        user,
        appear_offline,
        allow_invites
    )
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// The person's live friends, by name.
pub async fn friends(conn: &mut PgConnection, me: Uuid) -> sqlx::Result<Vec<Person>> {
    let rows = sqlx::query!(
        r#"SELECT u.id, u.username FROM friend_links fl
           JOIN users u ON u.id = fl.other AND u.deleted_at IS NULL AND u.purged_at IS NULL
           WHERE fl.owner = $1 AND fl.kind = 'friend' ORDER BY lower(u.username), u.id"#,
        me
    )
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows.into_iter().map(|r| Person { id: r.id, username: r.username }).collect())
}

/// Fresh requests sent to the person by live accounts the person has not blocked.
pub async fn requests(conn: &mut PgConnection, me: Uuid) -> sqlx::Result<Vec<Person>> {
    let rows = sqlx::query!(
        r#"SELECT u.id, u.username FROM friend_links fl
           JOIN users u ON u.id = fl.owner AND u.deleted_at IS NULL AND u.purged_at IS NULL
           WHERE fl.other = $1 AND fl.kind = 'request' AND fl.since > now() - interval '14 days'
             AND NOT EXISTS (SELECT 1 FROM friend_links b WHERE b.owner = $1 AND b.other = fl.owner AND b.kind = 'block')
           ORDER BY fl.since, u.id"#,
        me
    )
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows.into_iter().map(|r| Person { id: r.id, username: r.username }).collect())
}

/// People the person has blocked (live accounts only).
pub async fn blocked(conn: &mut PgConnection, me: Uuid) -> sqlx::Result<Vec<Person>> {
    let rows = sqlx::query!(
        r#"SELECT u.id, u.username FROM friend_links fl
           JOIN users u ON u.id = fl.other AND u.deleted_at IS NULL AND u.purged_at IS NULL
           WHERE fl.owner = $1 AND fl.kind = 'block' ORDER BY lower(u.username), u.id"#,
        me
    )
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows.into_iter().map(|r| Person { id: r.id, username: r.username }).collect())
}

/// Whether `a` and `b` are friends (a `friend` row from `a`; both directions are always written together).
pub async fn are_friends(conn: &mut PgConnection, a: Uuid, b: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT 1 FROM friend_links x JOIN friend_links y ON y.owner = x.other AND y.other = x.owner
              JOIN users u ON u.id = x.other AND u.deleted_at IS NULL AND u.purged_at IS NULL
              WHERE x.owner = $1 AND x.other = $2 AND x.kind = 'friend' AND y.kind = 'friend') AS "e!""#,
        a,
        b
    )
    .fetch_one(&mut *conn)
    .await
}

/// `(appear_offline, allow_invites)` of each live account in `ids`. A runtime query: no `.sqlx` entry.
pub async fn switches_of(conn: &mut PgConnection, ids: &[Uuid]) -> sqlx::Result<HashMap<Uuid, (bool, bool)>> {
    let rows = sqlx::query("SELECT id, appear_offline, allow_invites FROM users WHERE id = ANY($1) AND deleted_at IS NULL AND purged_at IS NULL")
        .bind(ids)
        .fetch_all(&mut *conn)
        .await?;
    let mut out = HashMap::new();
    for r in rows {
        out.insert(r.try_get::<Uuid, _>("id")?, (r.try_get::<bool, _>("appear_offline")?, r.try_get::<bool, _>("allow_invites")?));
    }
    Ok(out)
}
