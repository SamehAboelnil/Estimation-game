//! W1: weekly tournament API (TOURN1; tournaments.md acceptance 1-9; D51, D53) against the real
//! database, Redis and room actors. The database is shared: board tests give every test its own
//! week far in the future, and the one real game (dated now) is voided at the end.
mod helpers;

use chrono::{DateTime, Duration, TimeZone, Utc};
use helpers::{api, TestApp, TEST_JWT_SECRET};
use reqwest::Method;
use serde_json::{json, Value};
use server::api::weekly::{week_start, weekly_page};
use sqlx::PgPool;
use std::time::Duration as StdDuration;
use uuid::Uuid;

struct Who {
    id: Uuid,
    token: String,
}

fn token_for(id: Uuid) -> String {
    use jsonwebtoken::{encode, EncodingKey, Header};
    let exp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() + 3600;
    let claims = server::auth::jwt::Claims { sub: id, exp, jti: Uuid::new_v4() };
    encode(&Header::default(), &claims, &EncodingKey::from_secret(TEST_JWT_SECRET.as_bytes())).unwrap()
}

async fn seed(db: &PgPool, prefix: &str) -> Uuid {
    let id = Uuid::new_v4();
    let name = format!("{prefix}_{}", &id.to_string()[..8]);
    sqlx::query("INSERT INTO users (id, username, email, password_hash) VALUES ($1, $2, $3, 'x')")
        .bind(id)
        .bind(&name)
        .bind(format!("{name}@private.example"))
        .execute(db)
        .await
        .unwrap();
    id
}

async fn who(app: &TestApp) -> Who {
    let id = seed(&app.db, "wk").await;
    Who { id, token: token_for(id) }
}

/// A Monday 00:00 UTC in the year 2500 or later: a week of its own for one test.
fn own_week() -> DateTime<Utc> {
    Utc.with_ymd_and_hms(2500, 1, 4, 0, 0, 0).unwrap() + Duration::weeks(i64::from(rand::random::<u32>() % 100_000))
}

/// Inserts a finished weekly game directly: (user, place, tied, score) rows.
async fn game(db: &PgPool, event: Option<&str>, started: DateTime<Utc>, created: DateTime<Utc>, rows: &[(Uuid, i16, i16, i32)]) -> Uuid {
    let players: Vec<Uuid> = rows.iter().map(|r| r.0).collect();
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO games (players, scores, room_id, seats, started_at, event, created_at) \
         VALUES ($1, '[]', $2, '[]', $3, $4, $5) RETURNING id",
    )
    .bind(&players)
    .bind(Uuid::new_v4())
    .bind(started)
    .bind(event)
    .bind(created)
    .fetch_one(db)
    .await
    .unwrap();
    for (u, place, tied, score) in rows {
        sqlx::query("INSERT INTO game_players VALUES ($1, $2, $3, $4, $5, false)")
            .bind(id)
            .bind(u)
            .bind(place)
            .bind(tied)
            .bind(score)
            .execute(db)
            .await
            .unwrap();
    }
    id
}

async fn weekly(db: &PgPool, u: Uuid, started: DateTime<Utc>, place: i16, score: i32) -> Uuid {
    game(db, Some("weekly"), started, started + Duration::hours(1), &[(u, place, 1, score)]).await
}

async fn page_at(db: &PgPool, me: Uuid, now: DateTime<Utc>) -> server::api::weekly::WeeklyPage {
    weekly_page(db, me, false, now).await.unwrap()
}

fn pts(page: &server::api::weekly::WeeklyPage, u: Uuid) -> Option<(f64, u32, u32)> {
    page.top.iter().chain(page.me.iter()).find(|r| r.user_id == u).map(|r| (r.points, r.games, r.rank))
}

async fn play(app: &TestApp, w: &Who) -> (u16, Value) {
    api(app, Method::POST, "/api/weekly/play", &w.token, None).await
}

fn room_of(v: &Value) -> String {
    v["data"]["room_id"].as_str().unwrap().to_string()
}

// ── Board (acceptance 1-9) ────────────────────────────────────────────────────

#[tokio::test]
async fn solo_second_place_scores_six_and_best_three_of_five_is_22() {
    let app = TestApp::spawn().await;
    let w = own_week();
    let (a, b) = (seed(&app.db, "wk").await, seed(&app.db, "wk").await);
    weekly(&app.db, a, w + Duration::hours(1), 2, 100).await;
    assert_eq!(pts(&page_at(&app.db, a, w + Duration::days(1)).await, a), Some((6.0, 1, 1)), "acceptance 1");
    // 10, 1, 6, 3, 6: the best three are 10 + 6 + 6.
    for (i, place) in [1, 4, 2, 3, 2].iter().enumerate() {
        weekly(&app.db, b, w + Duration::hours(2 + i as i64), *place, 100).await;
    }
    assert_eq!(pts(&page_at(&app.db, b, w + Duration::days(2)).await, b), Some((22.0, 5, 1)), "acceptance 2");
}

#[tokio::test]
async fn ties_on_points_break_by_score_and_equal_ones_share_a_rank() {
    let app = TestApp::spawn().await;
    let w = own_week();
    let (x, p, q) = (seed(&app.db, "wk").await, seed(&app.db, "wk").await, seed(&app.db, "wk").await);
    let t = w + Duration::hours(3);
    // x: 10 + 10 = 20. p and q: 10 + 6 = 16 each, equal summed scores.
    weekly(&app.db, x, t, 1, 500).await;
    weekly(&app.db, x, t, 1, 500).await;
    for u in [p, q] {
        weekly(&app.db, u, t, 1, 300).await;
        weekly(&app.db, u, t, 2, 200).await;
    }
    let page = page_at(&app.db, p, w + Duration::days(1)).await;
    assert_eq!((pts(&page, x).unwrap().2, pts(&page, p).unwrap().2, pts(&page, q).unwrap().2), (1, 2, 2), "acceptance 3");
    // q plays a third game (4th place, 1 point): 17 points, so q ranks above p.
    weekly(&app.db, q, t, 4, 1_000).await;
    let page = page_at(&app.db, p, w + Duration::days(1)).await;
    assert_eq!(pts(&page, q).unwrap().0, 17.0);
    assert!(pts(&page, q).unwrap().2 < pts(&page, p).unwrap().2);
}

#[tokio::test]
async fn two_sharing_first_place_get_eight_each() {
    let app = TestApp::spawn().await;
    let w = own_week();
    let (a, b) = (seed(&app.db, "wk").await, seed(&app.db, "wk").await);
    game(&app.db, Some("weekly"), w + Duration::hours(1), w + Duration::hours(2), &[(a, 1, 2, 10), (b, 1, 2, 10)]).await;
    let page = page_at(&app.db, a, w + Duration::days(1)).await;
    assert_eq!((pts(&page, a).unwrap().0, pts(&page, b).unwrap().0), (8.0, 8.0), "acceptance 8");
}

#[tokio::test]
async fn a_leaver_scores_one_point() {
    let app = TestApp::spawn().await;
    let w = own_week();
    let a = seed(&app.db, "wk").await;
    weekly(&app.db, a, w + Duration::hours(1), 4, 900).await; // F2 stores an explicit leaver as 4th
    assert_eq!(pts(&page_at(&app.db, a, w + Duration::days(1)).await, a), Some((1.0, 1, 1)), "acceptance 5");
}

#[tokio::test]
async fn a_game_counts_for_the_week_it_started_in_if_recorded_within_the_hour() {
    let app = TestApp::spawn().await;
    let w = own_week();
    let (a, b) = (seed(&app.db, "wk").await, seed(&app.db, "wk").await);
    let sunday_late = w + Duration::weeks(1) - Duration::minutes(10); // 23:50 Sunday
    game(&app.db, Some("weekly"), sunday_late, w + Duration::weeks(1) + Duration::minutes(40), &[(a, 1, 1, 10)]).await;
    game(&app.db, Some("weekly"), sunday_late, w + Duration::weeks(1) + Duration::minutes(70), &[(b, 1, 1, 10)]).await;
    let old = page_at(&app.db, a, w + Duration::days(3)).await;
    assert_eq!((pts(&old, a).map(|r| r.0), pts(&old, b)), (Some(10.0), None), "acceptance 4: 00:40 counts, 01:10 does not");
    // It is not part of the next week.
    let next = page_at(&app.db, a, w + Duration::weeks(1) + Duration::days(1)).await;
    assert_eq!(pts(&next, a), None);
}

#[tokio::test]
async fn ordinary_club_voided_deleted_and_sim_games_never_count() {
    let app = TestApp::spawn().await;
    let w = own_week();
    let t = w + Duration::hours(5);
    let (a, gone, sim) = (seed(&app.db, "wk").await, seed(&app.db, "wk").await, seed(&app.db, "sim").await);
    sqlx::query("UPDATE users SET deleted_at = now() WHERE id = $1").bind(gone).execute(&app.db).await.unwrap();
    game(&app.db, None, t, t, &[(a, 1, 1, 10)]).await; // Quick Join: event NULL
    let club_game = game(&app.db, None, t, t, &[(a, 1, 1, 10)]).await; // club game: tagged by club, not by event
    let _ = club_game;
    let voided = weekly(&app.db, a, t, 1, 10).await;
    sqlx::query("UPDATE games SET void_reason = 'cheat' WHERE id = $1").bind(voided).execute(&app.db).await.unwrap();
    weekly(&app.db, gone, t, 1, 10).await;
    weekly(&app.db, sim, t, 1, 10).await;
    let now = w + Duration::days(1);
    let page = page_at(&app.db, a, now).await;
    assert!(page.top.is_empty() && page.me.is_none(), "acceptance 6, 7, 9: {page:?}");
    for u in [gone, sim] {
        assert!(page_at(&app.db, u, now).await.me.is_none());
    }
}

#[tokio::test]
async fn me_is_shown_below_the_top_twenty() {
    let app = TestApp::spawn().await;
    let w = own_week();
    let mut users = Vec::new();
    for i in 0..26 {
        let u = seed(&app.db, "wk").await;
        // All first places (10 points); the summed score orders them.
        weekly(&app.db, u, w + Duration::hours(1), 1, 10_000 - i * 100).await;
        users.push(u);
    }
    let page = page_at(&app.db, users[24], w + Duration::days(1)).await;
    assert_eq!(page.top.len(), 20);
    assert!(!page.top.iter().any(|r| r.user_id == users[24]));
    assert_eq!(page.me.as_ref().map(|r| r.rank), Some(25));
    assert_eq!(page.top[0].user_id, users[0]);
}

#[tokio::test]
async fn last_weeks_champion_appears_one_hour_after_the_week_ends() {
    let app = TestApp::spawn().await;
    let w = own_week();
    let (a, b, c) = (seed(&app.db, "wk").await, seed(&app.db, "wk").await, seed(&app.db, "wk").await);
    weekly(&app.db, a, w + Duration::hours(1), 1, 500).await;
    weekly(&app.db, b, w + Duration::hours(1), 2, 100).await;
    let next = w + Duration::weeks(1);
    assert!(page_at(&app.db, c, next + Duration::minutes(30)).await.champions.is_empty(), "still counting at 00:30");
    let name: String = sqlx::query_scalar("SELECT username FROM users WHERE id = $1").bind(a).fetch_one(&app.db).await.unwrap();
    assert_eq!(page_at(&app.db, c, next + Duration::hours(1)).await.champions, vec![name.clone()], "present at 01:00");
    assert_eq!(page_at(&app.db, c, next + Duration::days(5)).await.champions, vec![name]);
    // Shared first place: both names. No games: nobody.
    let w2 = own_week();
    let (d, e) = (seed(&app.db, "wk").await, seed(&app.db, "wk").await);
    game(&app.db, Some("weekly"), w2 + Duration::hours(1), w2 + Duration::hours(2), &[(d, 1, 2, 5), (e, 1, 2, 5)]).await;
    assert_eq!(page_at(&app.db, c, w2 + Duration::weeks(1) + Duration::hours(2)).await.champions.len(), 2);
    assert!(page_at(&app.db, c, own_week() + Duration::weeks(1) + Duration::hours(2)).await.champions.is_empty());
    assert_eq!(week_start(w2 + Duration::days(3)), w2);
}

// ── Play ──────────────────────────────────────────────────────────────────────

#[tokio::test]
async fn the_endpoints_need_a_live_account() {
    let app = TestApp::spawn().await;
    let g = who(&app).await;
    sqlx::query("UPDATE users SET deleted_at = now() WHERE id = $1").bind(g.id).execute(&app.db).await.unwrap();
    assert_eq!(play(&app, &g).await.0, 401);
    assert_eq!(api(&app, Method::GET, "/api/weekly", &g.token, None).await.0, 401);
    for (m, p) in [(Method::GET, "/api/weekly"), (Method::POST, "/api/weekly/play")] {
        let res = app.http.request(m, format!("{}{p}", app.address)).send().await.unwrap();
        assert_eq!(res.status().as_u16(), 401);
    }
}

#[tokio::test]
async fn parallel_plays_make_one_game_and_play_during_a_game_continues_it() {
    let app = TestApp::spawn_slow().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let results = futures_util::future::join_all((0..5).map(|_| play(&app, &a))).await;
    let rooms: std::collections::HashSet<String> = results.iter().map(|(s, v)| { assert_eq!(*s, 200, "{v}"); room_of(v) }).collect();
    assert_eq!(rooms.len(), 1, "{results:?}");
    let room = rooms.into_iter().next().unwrap();
    // Continue: the same room, and the page says so.
    assert_eq!(room_of(&play(&app, &a).await.1), room);
    let (s, p) = api(&app, Method::GET, "/api/weekly", &a.token, None).await;
    assert_eq!((s, p["data"]["running"].as_bool()), (200, Some(true)), "{p}");
    assert!(chrono::DateTime::parse_from_rfc3339(p["data"]["ends_at"].as_str().unwrap()).is_ok());
    let (_, pb) = api(&app, Method::GET, "/api/weekly", &b.token, None).await;
    assert_eq!(pb["data"]["running"].as_bool(), Some(false));
    // Another person gets their own game.
    let rb = room_of(&play(&app, &b).await.1);
    assert_ne!(rb, room);
    // Nobody else can sit at a weekly table: joining by id is refused with no seat.
    let (s, v) = api(&app, Method::POST, &format!("/api/rooms/{room}/join"), &b.token, Some(json!({}))).await;
    assert_eq!(s, 409, "{v}");
    let (_, pa) = api(&app, Method::GET, "/api/weekly", &a.token, None).await;
    assert_eq!(pa["data"]["running"].as_bool(), Some(true));
}

#[tokio::test]
async fn after_leaving_a_new_game_opens_and_new_games_are_limited_to_twenty_an_hour() {
    let app = TestApp::spawn_slow().await;
    let a = who(&app).await;
    let mut last = String::new();
    for _ in 0..20 {
        let (s, v) = play(&app, &a).await;
        assert_eq!(s, 200, "{v}");
        let room = room_of(&v);
        assert_ne!(room, last, "after Leave a new table opens");
        let (s, _) = api(&app, Method::DELETE, &format!("/api/rooms/{room}/leave"), &a.token, None).await;
        assert_eq!(s, 200);
        last = room;
    }
    let (s, v) = play(&app, &a).await;
    assert_eq!((s, v["error"]["code"].as_str()), (429, Some("RATE_LIMITED")));
}

#[tokio::test]
async fn a_server_restart_forgets_unfinished_games_so_the_player_may_start_again() {
    let first = TestApp::spawn_slow().await;
    let a = who(&first).await;
    let r1 = room_of(&play(&first, &a).await.1);
    let second = TestApp::spawn_slow().await; // a fresh registry, as after a restart
    let (s, v) = play(&second, &a).await;
    assert_eq!(s, 200, "{v}");
    assert_ne!(room_of(&v), r1);
}

/// One real game through `play`: exactly one `games` row, tagged weekly, one human with one
/// SamehTheBot and two Bots, and it is voided afterwards because it is dated now.
#[tokio::test]
async fn one_real_game_through_play_adds_exactly_one_row() {
    let app = TestApp::spawn().await;
    let a = who(&app).await;
    let room: Uuid = room_of(&play(&app, &a).await.1).parse().unwrap();
    let mut row: Option<(Uuid, Option<String>, Value)> = None;
    for _ in 0..300 {
        row = sqlx::query_as("SELECT id, event, seats FROM games WHERE room_id = $1").bind(room).fetch_optional(&app.db).await.unwrap();
        if row.is_some() {
            break;
        }
        tokio::time::sleep(StdDuration::from_millis(100)).await;
    }
    let (id, event, seats) = row.expect("the weekly game was never recorded");
    // Never leave a weekly game dated now on the real board.
    sqlx::query("UPDATE games SET void_reason = 'test data' WHERE id = $1").bind(id).execute(&app.db).await.unwrap();
    assert_eq!(event.as_deref(), Some("weekly"));
    let names: Vec<&str> = seats.as_array().unwrap().iter().map(|s| s["username"].as_str().unwrap()).collect();
    assert_eq!(names.iter().filter(|n| **n == "SamehTheBot").count(), 1);
    assert_eq!(names.iter().filter(|n| **n == "Bot").count(), 2);
    assert_eq!(seats.as_array().unwrap().iter().filter(|s| !s["user_id"].is_null()).count(), 1);
    let n: i64 = sqlx::query_scalar("SELECT count(*) FROM game_players WHERE game_id = $1").bind(id).fetch_one(&app.db).await.unwrap();
    assert_eq!(n, 1);
    // It finished, so the player is no longer "running" (no second game is started: it would be dated now too).
    let (_, p) = api(&app, Method::GET, "/api/weekly", &a.token, None).await;
    assert_eq!(p["data"]["running"].as_bool(), Some(false));
}
