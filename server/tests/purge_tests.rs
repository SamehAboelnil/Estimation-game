//! Account purge job (AD31, D29). One test: the job is global, so parallel tests would interfere.
mod helpers;

use chrono::{Duration, Utc};
use helpers::{test_pool, TestApp};
use serde_json::{json, Value};
use sqlx::{PgPool, Row};
use uuid::Uuid;

async fn insert_user(pool: &PgPool, tag: &str, deleted_days_ago: Option<i64>, now: chrono::DateTime<Utc>) -> (Uuid, String) {
    let id = Uuid::new_v4();
    let email = format!("{tag}_{}@test.example", &id.to_string()[..8]);
    let deleted = deleted_days_ago.map(|d| now - Duration::days(d));
    // bcrypt hash is irrelevant: purged/deleted accounts must be rejected before verification.
    sqlx::query(
        "INSERT INTO users (id, username, email, password_hash, xp, level, games_played, nickname,
                            avatar_url, avatar_config, device_token, deleted_at)
         VALUES ($1, $2, $3, 'hash', 5000, 6, 7, 'Nick', 'http://a/x.png', '{\"hat\":1}', 'dev', $4)",
    )
    .bind(id)
    .bind(format!("{tag}_{}", &id.to_string()[..8]))
    .bind(&email)
    .bind(deleted)
    .execute(pool)
    .await
    .expect("insert user");
    (id, email)
}

async fn insert_game(pool: &PgPool, ids: &[Uuid]) -> Uuid {
    let seats: Vec<Value> = ids
        .iter()
        .enumerate()
        .map(|(i, u)| json!({"seat": i, "user_id": u, "username": format!("name{i}"), "left_early": false}))
        .collect();
    let row = sqlx::query(
        "INSERT INTO games (players, scores, seats) VALUES ($1, '[0,0,0,0]', $2) RETURNING id",
    )
    .bind(ids)
    .bind(Value::Array(seats))
    .fetch_one(pool)
    .await
    .expect("insert game");
    row.get("id")
}

async fn count(pool: &PgPool, sql: &str, id: Uuid) -> i64 {
    sqlx::query_scalar(sql).bind(id).fetch_one(pool).await.expect("count")
}

#[tokio::test]
async fn purge_anonymises_only_accounts_past_30_days() {
    let pool = test_pool().await;
    let now = Utc::now();
    let (a, a_email) = insert_user(&pool, "purge_a", Some(31), now).await;
    let (b, _) = insert_user(&pool, "purge_b", Some(29), now).await;
    let (c, _) = insert_user(&pool, "purge_c", None, now).await;
    for u in [a, b] {
        sqlx::query("INSERT INTO user_oauth_providers (user_id, provider, provider_id) VALUES ($1, 'google', $2)")
            .bind(u).bind(Uuid::new_v4().to_string()).execute(&pool).await.expect("oauth");
        sqlx::query("INSERT INTO refresh_tokens (user_id, token_hash, expires_at) VALUES ($1, $2, now() + interval '1 day')")
            .bind(u).bind(Uuid::new_v4().to_string()).execute(&pool).await.expect("token");
    }
    let game = insert_game(&pool, &[a, b, c]).await;

    let purged = server::jobs::purge_deleted_accounts(&pool, now).await.expect("purge");
    assert!(purged >= 1);

    // A: anonymised, stats kept.
    let row = sqlx::query(
        "SELECT username, email, password_hash, nickname, avatar_url, avatar_config, device_token,
                xp, games_played, purged_at FROM users WHERE id = $1",
    ).bind(a).fetch_one(&pool).await.expect("a");
    let hex = a.simple().to_string();
    assert_eq!(row.get::<String, _>("username"), format!("deleted_{hex}"));
    assert_eq!(row.get::<String, _>("email"), format!("{a}@deleted.invalid"));
    assert_eq!(row.get::<String, _>("password_hash"), "!");
    assert!(row.get::<Option<String>, _>("nickname").is_none());
    assert!(row.get::<Option<String>, _>("avatar_url").is_none());
    assert_eq!(row.get::<Value, _>("avatar_config"), json!({}));
    assert!(row.get::<Option<String>, _>("device_token").is_none());
    assert_eq!(row.get::<i32, _>("xp"), 5000);
    assert_eq!(row.get::<i32, _>("games_played"), 7);
    assert!(row.get::<Option<chrono::DateTime<Utc>>, _>("purged_at").is_some());
    assert_eq!(count(&pool, "SELECT count(*) FROM user_oauth_providers WHERE user_id = $1", a).await, 0);
    assert_eq!(count(&pool, "SELECT count(*) FROM refresh_tokens WHERE user_id = $1", a).await, 0);

    // B (29 days) and C (not deleted): untouched.
    for u in [b, c] {
        let r = sqlx::query("SELECT username, nickname, purged_at FROM users WHERE id = $1")
            .bind(u).fetch_one(&pool).await.expect("row");
        assert!(r.get::<String, _>("username").starts_with("purge_"));
        assert_eq!(r.get::<Option<String>, _>("nickname").as_deref(), Some("Nick"));
        assert!(r.get::<Option<chrono::DateTime<Utc>>, _>("purged_at").is_none());
    }
    assert_eq!(count(&pool, "SELECT count(*) FROM user_oauth_providers WHERE user_id = $1", b).await, 1);
    assert_eq!(count(&pool, "SELECT count(*) FROM refresh_tokens WHERE user_id = $1", b).await, 1);

    // games.seats: only A renamed, order and other fields kept; game row stays.
    let seats: Value = sqlx::query_scalar("SELECT seats FROM games WHERE id = $1")
        .bind(game).fetch_one(&pool).await.expect("seats");
    let names: Vec<&str> = seats.as_array().expect("array").iter()
        .map(|s| s["username"].as_str().unwrap_or("")).collect();
    assert_eq!(names, vec!["Deleted player", "name1", "name2"]);
    assert_eq!(seats[0]["user_id"], json!(a));
    assert_eq!(seats[0]["seat"], json!(0));

    // Leaderboard and public profile exclude purged (and soft-deleted) users.
    let board = server::db::users::get_leaderboard(&pool, 100_000).await.expect("board");
    assert!(!board.iter().any(|r| r.id == a || r.id == b));
    assert!(board.iter().any(|r| r.id == c));
    assert!(server::db::users::get_by_id(&pool, a).await.expect("get").is_none());
    assert!(server::db::users::get_by_id(&pool, b).await.expect("get").is_none());
    assert!(server::db::users::get_by_id(&pool, c).await.expect("get").is_some());

    // Second run changes nothing.
    let snapshot = |u: Uuid| sqlx::query("SELECT purged_at FROM users WHERE id = $1").bind(u).fetch_one(&pool);
    let before: Option<chrono::DateTime<Utc>> = snapshot(a).await.expect("s").get("purged_at");
    assert_eq!(server::jobs::purge_deleted_accounts(&pool, now).await.expect("purge2"), 0);
    let after: Option<chrono::DateTime<Utc>> = snapshot(a).await.expect("s").get("purged_at");
    assert_eq!(before, after);

    // The purged account can no longer log in by its old email, nor see its public profile.
    let app = TestApp::spawn().await;
    let res = app.http.post(format!("{}/auth/login", app.address))
        .json(&json!({"email": a_email, "password": "Password123!"}))
        .send().await.expect("login");
    assert_eq!(res.status().as_u16(), 401);
    let res = app.http.get(format!("{}/api/users/{a}", app.address)).send().await.expect("profile");
    assert_eq!(res.status().as_u16(), 404);

    // Cleanup.
    sqlx::query("DELETE FROM games WHERE id = $1").bind(game).execute(&pool).await.expect("cleanup");
    sqlx::query("DELETE FROM refresh_tokens WHERE user_id = ANY($1)").bind(vec![a, b, c]).execute(&pool).await.expect("cleanup");
    sqlx::query("DELETE FROM users WHERE id = ANY($1)").bind(vec![a, b, c]).execute(&pool).await.expect("cleanup");
}
