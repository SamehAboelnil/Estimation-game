//! Club queries (CLUBS1 C1 and C1b). Live members come from the `live_club_members` view
//! (migration 0013), so every query here is static and compile-time checked.
//!
//! The "14 days" in the SQL below is [`REQUEST_DAYS`]; macros need a literal, so keep them in step.
use chrono::{DateTime, Utc};
use sqlx::PgConnection;
use uuid::Uuid;

/// Pending asks and declines older than this many days no longer count (the SQL says `14 days`).
pub const REQUEST_DAYS: i32 = 14;

/// One club as the list and page cards see it.
#[derive(Debug, Clone)]
pub struct CardRow {
    /// Club id.
    pub id: Uuid,
    /// First name word id.
    pub name_a: i16,
    /// Second name word id.
    pub name_b: i16,
    /// Optional number, 0 = none.
    pub number: i16,
    /// Emblem id.
    pub emblem: i16,
    /// `public`, `request` or `private`.
    pub join_mode: String,
    /// Live members.
    pub members: i64,
    /// Computed owner.
    pub owner_id: Uuid,
    /// Computed owner's username.
    pub owner_name: String,
    /// The caller's stored status, with expired and withdrawn asks removed.
    pub my_status: Option<String>,
}

/// Which clubs [`cards`] returns.
pub enum Filter {
    /// These ids.
    Ids(Vec<Uuid>),
    /// Clubs the caller is a live member of.
    Mine,
    /// Public and request clubs with room (or where the caller has a pending ask, so they can
    /// withdraw it), the caller not in and not blocked from: most members
    /// first, newest first among equals, at most 50.
    Public,
    /// The club with this code.
    Code(String),
}

/// Reads club cards (clubs with at least one live member) for `me`.
pub async fn cards(conn: &mut PgConnection, me: Uuid, filter: Filter) -> sqlx::Result<Vec<CardRow>> {
    let (ids, code, mine, public): (Option<Vec<Uuid>>, Option<String>, bool, bool) = match filter {
        Filter::Ids(ids) => (Some(ids), None, false, false),
        Filter::Mine => (None, None, true, false),
        Filter::Public => (None, None, false, true),
        Filter::Code(c) => (None, Some(c), false, false),
    };
    sqlx::query_as!(
        CardRow,
        r#"WITH cnt AS (SELECT club_id, count(*) AS n FROM live_club_members GROUP BY club_id),
                own AS (SELECT DISTINCT ON (club_id) club_id, user_id, username FROM live_club_members
                        ORDER BY club_id, (status = 'owner') DESC, since, user_id)
           SELECT c.id AS "id!", c.name_a AS "name_a!", c.name_b AS "name_b!", c.number AS "number!",
                  c.emblem AS "emblem!", c.join_mode AS "join_mode!", cnt.n AS "members!",
                  own.user_id AS "owner_id!", own.username AS "owner_name!",
                  CASE WHEN me.status = 'withdrawn' THEN NULL
                       WHEN me.status IN ('asked', 'declined') AND me.since <= now() - interval '14 days' THEN NULL
                       ELSE me.status END AS my_status
           FROM clubs c
           JOIN cnt ON cnt.club_id = c.id
           JOIN own ON own.club_id = c.id
           LEFT JOIN club_members me ON me.club_id = c.id AND me.user_id = $1
           WHERE ($2::uuid[] IS NULL OR c.id = ANY($2))
             AND ($3::text IS NULL OR c.code = $3)
             AND (NOT $4::bool OR me.status IN ('owner', 'member'))
             AND (NOT $5::bool OR (c.join_mode IN ('public', 'request') AND (cnt.n < 30 OR (me.status IN ('asked', 'declined') AND me.since > now() - interval '14 days'))
                                   AND (me.status IS NULL OR me.status IN ('asked', 'declined', 'withdrawn'))))
           ORDER BY (CASE WHEN $5::bool THEN cnt.n ELSE 0 END) DESC,
                    (CASE WHEN $5::bool THEN 1 ELSE -1 END) * extract(epoch FROM c.created_at) DESC
           LIMIT (CASE WHEN $5::bool THEN 50 ELSE 1000 END)::bigint"#,
        me,
        ids.as_deref(),
        code,
        mine,
        public,
    )
    .fetch_all(&mut *conn)
    .await
}

/// Locks a user row `FOR NO KEY UPDATE` (first lock of every mutation that adds a person).
pub async fn lock_user(conn: &mut PgConnection, user: Uuid) -> sqlx::Result<bool> {
    Ok(sqlx::query_scalar!("SELECT id FROM users WHERE id = $1 FOR NO KEY UPDATE", user)
        .fetch_optional(&mut *conn)
        .await?
        .is_some())
}

/// Locks a club row `FOR NO KEY UPDATE`; `false` when the club does not exist (any more).
pub async fn lock_club(conn: &mut PgConnection, club: Uuid) -> sqlx::Result<bool> {
    Ok(sqlx::query_scalar!("SELECT id FROM clubs WHERE id = $1 FOR NO KEY UPDATE", club)
        .fetch_optional(&mut *conn)
        .await?
        .is_some())
}

/// Locks a club by id **and** code, so a reset code cannot be used after it changed.
pub async fn lock_club_with_code(conn: &mut PgConnection, club: Uuid, code: &str) -> sqlx::Result<bool> {
    Ok(sqlx::query_scalar!("SELECT id FROM clubs WHERE id = $1 AND code = $2 FOR NO KEY UPDATE", club, code)
        .fetch_optional(&mut *conn)
        .await?
        .is_some())
}

/// The id of the club with this code, if any.
pub async fn club_by_code(conn: &mut PgConnection, code: &str) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar!("SELECT id FROM clubs WHERE code = $1", code).fetch_optional(&mut *conn).await
}

/// A person's stored status in a club. Expired asks, declines and withdrawals read as absent.
pub async fn member_row(conn: &mut PgConnection, club: Uuid, user: Uuid) -> sqlx::Result<Option<String>> {
    sqlx::query_scalar!(
        "SELECT status FROM club_members WHERE club_id = $1 AND user_id = $2
         AND NOT (status IN ('asked', 'declined', 'withdrawn') AND since <= now() - interval '14 days')",
        club,
        user
    )
    .fetch_optional(&mut *conn)
    .await
}

/// Number of live members of a club.
pub async fn live_count(conn: &mut PgConnection, club: Uuid) -> sqlx::Result<i64> {
    sqlx::query_scalar!(r#"SELECT count(*) AS "n!" FROM live_club_members WHERE club_id = $1"#, club)
        .fetch_one(&mut *conn)
        .await
}

/// The computed owner: first live member by stored owner, join time, user id.
pub async fn owner_of(conn: &mut PgConnection, club: Uuid) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar!(
        r#"SELECT user_id AS "user_id!" FROM live_club_members WHERE club_id = $1
           ORDER BY (status = 'owner') DESC, since, user_id LIMIT 1"#,
        club
    )
    .fetch_optional(&mut *conn)
    .await
}

/// Clubs the person is a stored owner or member of.
pub async fn joined_count(conn: &mut PgConnection, user: Uuid) -> sqlx::Result<i64> {
    sqlx::query_scalar!(
        r#"SELECT count(*) AS "n!" FROM club_members WHERE user_id = $1 AND status IN ('owner', 'member')"#,
        user
    )
    .fetch_one(&mut *conn)
    .await
}

/// Clubs the person is the stored owner of.
pub async fn owned_count(conn: &mut PgConnection, user: Uuid) -> sqlx::Result<i64> {
    sqlx::query_scalar!(r#"SELECT count(*) AS "n!" FROM club_members WHERE user_id = $1 AND status = 'owner'"#, user)
        .fetch_one(&mut *conn)
        .await
}

/// A person's unexpired asks and declines (a declined person still counts, as they see "asked").
/// Withdrawn rows do not count.
pub async fn pending_of_user(conn: &mut PgConnection, user: Uuid) -> sqlx::Result<i64> {
    sqlx::query_scalar!(
        r#"SELECT count(*) AS "n!" FROM club_members WHERE user_id = $1 AND status IN ('asked', 'declined')
           AND since > now() - interval '14 days'"#,
        user
    )
    .fetch_one(&mut *conn)
    .await
}

/// A club's unexpired open asks from live accounts (the ones the owner can see).
pub async fn asked_count(conn: &mut PgConnection, club: Uuid) -> sqlx::Result<i64> {
    sqlx::query_scalar!(
        r#"SELECT count(*) AS "n!" FROM club_members cm
           JOIN users u ON u.id = cm.user_id AND u.deleted_at IS NULL AND u.purged_at IS NULL
           WHERE cm.club_id = $1 AND cm.status = 'asked' AND cm.since > now() - interval '14 days'"#,
        club
    )
    .fetch_one(&mut *conn)
    .await
}

/// Inserts or overwrites a person's row with `status`, resetting `since`.
pub async fn upsert_status(conn: &mut PgConnection, club: Uuid, user: Uuid, status: &str) -> sqlx::Result<()> {
    sqlx::query!(
        "INSERT INTO club_members (club_id, user_id, status) VALUES ($1, $2, $3)
         ON CONFLICT (club_id, user_id) DO UPDATE SET status = EXCLUDED.status, since = now()",
        club,
        user,
        status
    )
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Changes the status of an existing row, keeping `since`.
pub async fn set_status(conn: &mut PgConnection, club: Uuid, user: Uuid, status: &str) -> sqlx::Result<()> {
    sqlx::query!("UPDATE club_members SET status = $3 WHERE club_id = $1 AND user_id = $2", club, user, status)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Withdraws a person's own request: an open ask is deleted; a decline becomes `withdrawn`
/// (same `since`), so asking again cannot undo the quiet decline.
pub async fn withdraw(conn: &mut PgConnection, club: Uuid, user: Uuid) -> sqlx::Result<()> {
    sqlx::query!("DELETE FROM club_members WHERE club_id = $1 AND user_id = $2 AND status = 'asked'", club, user)
        .execute(&mut *conn)
        .await?;
    sqlx::query!(
        "UPDATE club_members SET status = 'withdrawn' WHERE club_id = $1 AND user_id = $2 AND status = 'declined'",
        club,
        user
    )
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Puts a withdrawn row back to `declined` (same `since`).
pub async fn restore_declined(conn: &mut PgConnection, club: Uuid, user: Uuid) -> sqlx::Result<()> {
    set_status(conn, club, user, "declined").await
}

/// Removes one person's row.
pub async fn delete_member(conn: &mut PgConnection, club: Uuid, user: Uuid) -> sqlx::Result<()> {
    sqlx::query!("DELETE FROM club_members WHERE club_id = $1 AND user_id = $2", club, user)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Demotes every stored owner of the club to member.
pub async fn demote_owners(conn: &mut PgConnection, club: Uuid) -> sqlx::Result<()> {
    sqlx::query!("UPDATE club_members SET status = 'member' WHERE club_id = $1 AND status = 'owner'", club)
        .execute(&mut *conn)
        .await?;
    Ok(())
}

/// Deletes the club; its members go with it and its games keep a NULL club.
pub async fn delete_club(conn: &mut PgConnection, club: Uuid) -> sqlx::Result<()> {
    sqlx::query!("DELETE FROM clubs WHERE id = $1", club).execute(&mut *conn).await?;
    Ok(())
}

/// Inserts a club; `None` when the code is already taken.
pub async fn insert_club(
    conn: &mut PgConnection,
    (name_a, name_b, number, emblem): (i16, i16, i16, i16),
    join_mode: &str,
    code: &str,
) -> sqlx::Result<Option<Uuid>> {
    sqlx::query_scalar!(
        "INSERT INTO clubs (name_a, name_b, number, emblem, join_mode, code) VALUES ($1, $2, $3, $4, $5, $6)
         ON CONFLICT (code) DO NOTHING RETURNING id",
        name_a,
        name_b,
        number,
        emblem,
        join_mode,
        code
    )
    .fetch_optional(&mut *conn)
    .await
}

/// Updates the editable settings.
pub async fn update_settings(
    conn: &mut PgConnection,
    club: Uuid,
    (name_a, name_b, number, emblem): (i16, i16, i16, i16),
    join_mode: &str,
) -> sqlx::Result<()> {
    sqlx::query!(
        "UPDATE clubs SET name_a = $2, name_b = $3, number = $4, emblem = $5, join_mode = $6 WHERE id = $1",
        club,
        name_a,
        name_b,
        number,
        emblem,
        join_mode
    )
    .execute(&mut *conn)
    .await?;
    Ok(())
}

/// Replaces the invite code; `false` when the new code is taken.
pub async fn set_code(conn: &mut PgConnection, club: Uuid, code: &str) -> sqlx::Result<bool> {
    let res = sqlx::query!(
        "UPDATE clubs SET code = $2 WHERE id = $1 AND NOT EXISTS (SELECT 1 FROM clubs WHERE code = $2)",
        club,
        code
    )
    .execute(&mut *conn)
    .await?;
    Ok(res.rows_affected() == 1)
}

/// Settings and code of one club: (name_a, name_b, number, emblem, join_mode, code).
pub async fn settings(
    conn: &mut PgConnection,
    club: Uuid,
) -> sqlx::Result<Option<(i16, i16, i16, i16, String, String)>> {
    let row = sqlx::query!(
        "SELECT name_a, name_b, number, emblem, join_mode, code FROM clubs WHERE id = $1",
        club
    )
    .fetch_optional(&mut *conn)
    .await?;
    Ok(row.map(|r| (r.name_a, r.name_b, r.number, r.emblem, r.join_mode, r.code)))
}

/// Live members, computed owner first: (user id, username). At most 30 by the member limit.
pub async fn people(conn: &mut PgConnection, club: Uuid) -> sqlx::Result<Vec<(Uuid, String)>> {
    let rows = sqlx::query!(
        r#"SELECT user_id AS "user_id!", username AS "username!" FROM live_club_members WHERE club_id = $1
           ORDER BY (status = 'owner') DESC, since, user_id LIMIT 30"#,
        club
    )
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows.into_iter().map(|r| (r.user_id, r.username)).collect())
}

/// Open asks of live accounts, oldest first, at most 20.
pub async fn requests(conn: &mut PgConnection, club: Uuid) -> sqlx::Result<Vec<(Uuid, String)>> {
    let rows = sqlx::query!(
        r#"SELECT cm.user_id, u.username FROM club_members cm
           JOIN users u ON u.id = cm.user_id AND u.deleted_at IS NULL AND u.purged_at IS NULL
           WHERE cm.club_id = $1 AND cm.status = 'asked' AND cm.since > now() - interval '14 days'
           ORDER BY cm.since, cm.user_id LIMIT 20"#,
        club
    )
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows.into_iter().map(|r| (r.user_id, r.username)).collect())
}

/// Live members that may appear in a ranking (no `sim_*`): (user id, username).
pub async fn rankable_members(conn: &mut PgConnection, club: Uuid) -> sqlx::Result<Vec<(Uuid, String)>> {
    let rows = sqlx::query!(
        r#"SELECT l.user_id AS "user_id!", l.username AS "username!" FROM live_club_members l
           JOIN ranked_users r ON r.id = l.user_id WHERE l.club_id = $1"#,
        club
    )
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows.into_iter().map(|r| (r.user_id, r.username)).collect())
}

/// The club's last `limit` non-voided games: (id, finished, seats JSON, scores JSON).
pub async fn history(
    conn: &mut PgConnection,
    club: Uuid,
    limit: i64,
) -> sqlx::Result<Vec<(Uuid, DateTime<Utc>, serde_json::Value, serde_json::Value)>> {
    let rows = sqlx::query!(
        "SELECT id, created_at, seats, scores FROM games WHERE club_id = $1 AND void_reason IS NULL
         ORDER BY created_at DESC, id LIMIT $2",
        club,
        limit
    )
    .fetch_all(&mut *conn)
    .await?;
    Ok(rows.into_iter().map(|r| (r.id, r.created_at, r.seats, r.scores)).collect())
}

/// Whether the person is a live member (owner or member, account not deleted) of the club.
pub async fn is_live_member(conn: &mut PgConnection, club: Uuid, user: Uuid) -> sqlx::Result<bool> {
    sqlx::query_scalar!(
        r#"SELECT EXISTS (SELECT 1 FROM live_club_members WHERE club_id = $1 AND user_id = $2) AS "e!""#,
        club,
        user
    )
    .fetch_one(&mut *conn)
    .await
}

/// Usernames of these accounts: (user id, username).
pub async fn usernames(conn: &mut PgConnection, ids: &[Uuid]) -> sqlx::Result<Vec<(Uuid, String)>> {
    let rows = sqlx::query!("SELECT id, username FROM users WHERE id = ANY($1) AND deleted_at IS NULL AND purged_at IS NULL", ids)
        .fetch_all(&mut *conn)
        .await?;
    Ok(rows.into_iter().map(|r| (r.id, r.username)).collect())
}
