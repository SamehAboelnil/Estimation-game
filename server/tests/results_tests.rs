//! F1: results recording and ranking inputs, against the real database and Redis.
mod helpers;

use chrono::{DateTime, Duration, TimeZone, Utc};
use helpers::{test_pool, test_redis_url};
use server::error::AppError;
use server::ratelimit;
use server::results::{self, GameTag, Placing};
use sqlx::PgPool;
use uuid::Uuid;

async fn user(db: &PgPool, prefix: &str) -> Uuid {
    let id = Uuid::new_v4();
    let name = format!("{prefix}_{}", &id.to_string()[..8]);
    sqlx::query("INSERT INTO users (id, username, email, password_hash) VALUES ($1, $2, $3, 'x')")
        .bind(id)
        .bind(&name)
        .bind(format!("{name}@test.example"))
        .execute(db)
        .await
        .unwrap();
    id
}

thread_local! {
    /// Clubs this test created (each test runs on its own thread).
    static CLUBS: std::cell::RefCell<Vec<Uuid>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// Deletes the clubs this test created, and only those.
async fn drop_clubs(db: &PgPool) {
    let ids: Vec<Uuid> = CLUBS.with(|c| c.borrow().clone());
    sqlx::query("DELETE FROM clubs WHERE id = ANY($1)").bind(ids).execute(db).await.unwrap();
}

async fn club(db: &PgPool, members: &[Uuid]) -> Uuid {
    let id = Uuid::new_v4();
    CLUBS.with(|c| c.borrow_mut().push(id));
    sqlx::query("INSERT INTO clubs (id, name_a, name_b, emblem, join_mode, code) VALUES ($1, 1, 1, 1, 'private', $2)")
        .bind(id)
        .bind(id.to_string())
        .execute(db)
        .await
        .unwrap();
    for u in members {
        sqlx::query("INSERT INTO club_members (club_id, user_id, status) VALUES ($1, $2, 'member')")
            .bind(id)
            .bind(u)
            .execute(db)
            .await
            .unwrap();
    }
    id
}

fn placing(user_id: Uuid, place: i16) -> Placing {
    Placing { user_id, place, tied: 1, score: 100 - i32::from(place), left_early: false }
}

/// Inserts a games row like `record_finished_game` does, then records it in the same transaction.
async fn finish(
    db: &PgPool,
    tag: GameTag,
    started_at: DateTime<Utc>,
    created_at: DateTime<Utc>,
    placings: &[Placing],
) -> Uuid {
    let players: Vec<Uuid> = placings.iter().map(|p| p.user_id).collect();
    let mut tx = db.begin().await.unwrap();
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO games (players, scores, room_id, seats, created_at) VALUES ($1, '[]', $2, '[]', $3) RETURNING id",
    )
    .bind(&players)
    .bind(Uuid::new_v4())
    .bind(created_at)
    .fetch_one(&mut *tx)
    .await
    .unwrap();
    results::record(&mut tx, id, tag, started_at, placings).await.unwrap();
    tx.commit().await.unwrap();
    id
}

fn far_week() -> DateTime<Utc> {
    // Own week per test, so tests that share the database never meet.
    Utc.with_ymd_and_hms(2300, 1, 1, 0, 0, 0).unwrap() + Duration::weeks(i64::from(rand::random::<u16>()))
}

#[tokio::test]
async fn untagged_game_has_no_event_or_club() {
    let db = test_pool().await;
    let a = user(&db, "rt").await;
    let id = finish(&db, GameTag::None, Utc::now(), Utc::now(), &[placing(a, 1)]).await;
    let (event, club_id): (Option<String>, Option<Uuid>) =
        sqlx::query_as("SELECT event, club_id FROM games WHERE id = $1").bind(id).fetch_one(&db).await.unwrap();
    assert!(event.is_none() && club_id.is_none());
}

#[tokio::test]
async fn record_is_idempotent_per_player() {
    let db = test_pool().await;
    let a = user(&db, "rt").await;
    let week = far_week();
    let id = finish(&db, GameTag::Weekly, week, week, &[placing(a, 2)]).await;
    let mut tx = db.begin().await.unwrap();
    results::record(&mut tx, id, GameTag::Weekly, week, &[placing(a, 2)]).await.unwrap();
    tx.commit().await.unwrap();
    let n: i64 = sqlx::query_scalar("SELECT count(*) FROM game_players WHERE game_id = $1").bind(id).fetch_one(&db).await.unwrap();
    assert_eq!(n, 1);
}

#[tokio::test]
async fn deleted_club_keeps_the_game_before_and_during_recording() {
    let db = test_pool().await;
    let (a, b) = (user(&db, "rt").await, user(&db, "rt").await);
    // Deleted before the game ends.
    let gone = club(&db, &[a, b]).await;
    sqlx::query("DELETE FROM clubs WHERE id = $1").bind(gone).execute(&db).await.unwrap();
    let id = finish(&db, GameTag::Club(gone), Utc::now(), Utc::now(), &[placing(a, 1), placing(b, 2)]).await;
    let (club_id, n): (Option<Uuid>, i64) = sqlx::query_as(
        "SELECT g.club_id, (SELECT count(*) FROM game_players WHERE game_id = g.id) FROM games g WHERE g.id = $1",
    )
    .bind(id)
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!((club_id, n), (None, 2));

    // Deleted while the recording transaction is open: the delete waits, then the FK sets NULL.
    let live = club(&db, &[a, b]).await;
    let mut tx = db.begin().await.unwrap();
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO games (players, scores, room_id, seats) VALUES ($1, '[]', $2, '[]') RETURNING id",
    )
    .bind(vec![a, b])
    .bind(Uuid::new_v4())
    .fetch_one(&mut *tx)
    .await
    .unwrap();
    results::record(&mut tx, id, GameTag::Club(live), Utc::now(), &[placing(a, 1), placing(b, 2)]).await.unwrap();
    let db2 = db.clone();
    let del = tokio::spawn(async move { sqlx::query("DELETE FROM clubs WHERE id = $1").bind(live).execute(&db2).await });
    tokio::time::sleep(std::time::Duration::from_millis(200)).await;
    assert!(!del.is_finished(), "the delete must wait for the recording transaction");
    tx.commit().await.unwrap();
    del.await.unwrap().unwrap();
    let (club_id, n): (Option<Uuid>, i64) = sqlx::query_as(
        "SELECT g.club_id, (SELECT count(*) FROM game_players WHERE game_id = g.id) FROM games g WHERE g.id = $1",
    )
    .bind(id)
    .fetch_one(&db)
    .await
    .unwrap();
    assert_eq!((club_id, n), (None, 2));
    drop_clubs(&db).await;
}

#[tokio::test]
async fn club_rows_filter_everything_that_must_not_rank() {
    let db = test_pool().await;
    let (a, b, c) = (user(&db, "rt").await, user(&db, "rt").await, user(&db, "rt").await);
    let sim = user(&db, "sim").await;
    let gone = user(&db, "rt").await;
    let outsider = user(&db, "rt").await;
    let cl = club(&db, &[a, b, c, sim, gone]).await;
    sqlx::query("UPDATE club_members SET status = 'asked' WHERE club_id = $1 AND user_id = $2").bind(cl).bind(c).execute(&db).await.unwrap();
    sqlx::query("UPDATE users SET deleted_at = now() WHERE id = $1").bind(gone).execute(&db).await.unwrap();
    let now = Utc::now();
    // Counted game: a, b, sim, gone, outsider, c(asked, not live).
    finish(&db, GameTag::Club(cl), now, now, &[placing(a, 1), placing(b, 2), placing(sim, 3), placing(gone, 4)]).await;
    finish(&db, GameTag::Club(cl), now, now, &[placing(a, 1), placing(c, 2), placing(outsider, 3)]).await;
    // One human only: excluded.
    finish(&db, GameTag::Club(cl), now, now, &[placing(b, 1)]).await;
    // Voided: excluded.
    let v = finish(&db, GameTag::Club(cl), now, now, &[placing(a, 1), placing(b, 2)]).await;
    sqlx::query("UPDATE games SET void_reason = 'test' WHERE id = $1").bind(v).execute(&db).await.unwrap();
    // Another club's game: excluded.
    let other = club(&db, &[a, b]).await;
    finish(&db, GameTag::Club(other), now, now, &[placing(a, 1), placing(b, 2)]).await;

    let rows = results::club_rows(&db, cl).await.unwrap();
    let mut seen: Vec<(Uuid, i16)> = rows.iter().map(|r| (r.user_id, r.place)).collect();
    seen.sort();
    let mut want = vec![(a, 1), (b, 2), (a, 1)];
    want.sort();
    assert_eq!(seen, want);
    let board = results::rank(&rows, &results::CLUB_RULE);
    assert_eq!(board[0].user_id, a);
    assert_eq!((board[0].games, board[0].points), (2, 6.0));
    drop_clubs(&db).await;
}

#[tokio::test]
async fn weekly_rows_respect_window_finish_time_event_and_void() {
    let db = test_pool().await;
    let (a, b) = (user(&db, "rt").await, user(&db, "rt").await);
    let sim = user(&db, "sim").await;
    let gone = user(&db, "rt").await;
    sqlx::query("UPDATE users SET purged_at = now() WHERE id = $1").bind(gone).execute(&db).await.unwrap();
    let from = far_week();
    let to = from + Duration::weeks(1);
    let by = to + Duration::hours(1);
    let ps = |u: Uuid| vec![placing(u, 1), placing(sim, 2), placing(gone, 3)];
    // In: started in the week, finished before the cut-off (even after Monday 00:00).
    finish(&db, GameTag::Weekly, from, by - Duration::minutes(1), &ps(a)).await;
    finish(&db, GameTag::Weekly, to - Duration::seconds(1), by, &ps(a)).await;
    // Out: finished too late; started at `to`; started before `from`; ordinary; club; voided.
    finish(&db, GameTag::Weekly, from, by + Duration::seconds(1), &ps(b)).await;
    finish(&db, GameTag::Weekly, to, to, &ps(b)).await;
    finish(&db, GameTag::Weekly, from - Duration::seconds(1), from, &ps(b)).await;
    finish(&db, GameTag::None, from, from, &ps(b)).await;
    let v = finish(&db, GameTag::Weekly, from, from, &ps(b)).await;
    sqlx::query("UPDATE games SET void_reason = 'cheat' WHERE id = $1").bind(v).execute(&db).await.unwrap();

    let rows = results::weekly_rows(&db, from, to, by).await.unwrap();
    assert_eq!(rows.len(), 2, "only a's two games, with sim and purged accounts absent");
    assert!(rows.iter().all(|r| r.user_id == a));
}

#[tokio::test]
async fn rate_limit_answers_429_after_max_and_then_resets_by_key() {
    let client = redis::Client::open(test_redis_url().as_str()).unwrap();
    let key = format!("test:{}", Uuid::new_v4());
    for _ in 0..3 {
        ratelimit::check(&client, &key, 3, 60).await.unwrap();
    }
    assert!(matches!(ratelimit::check(&client, &key, 3, 60).await, Err(AppError::TooMany)));
    ratelimit::check(&client, &format!("{key}:other"), 3, 60).await.unwrap();
    // The counter expires: a 1 s window frees the key again.
    let short = format!("test:{}", Uuid::new_v4());
    ratelimit::check(&client, &short, 1, 1).await.unwrap();
    assert!(ratelimit::check(&client, &short, 1, 1).await.is_err());
    tokio::time::sleep(std::time::Duration::from_millis(2100)).await;
    ratelimit::check(&client, &short, 1, 1).await.unwrap();
}

#[tokio::test]
async fn rate_limit_allows_when_redis_is_down() {
    let client = redis::Client::open("redis://127.0.0.1:1").unwrap();
    ratelimit::check(&client, "x", 0, 60).await.unwrap();
}

#[test]
fn too_many_maps_to_429_rate_limited() {
    use axum::response::IntoResponse;
    let res = AppError::TooMany.into_response();
    assert_eq!(res.status().as_u16(), 429);
}
