//! Game persistence and XP (AD23, D24, D27).
mod helpers;

use chrono::Utc;
use game_core::{FinalResult, Seat};
use helpers::{connect_ws, create_room, register_user, TestApp};
use serde_json::json;
use server::db::games::{record_finished_game, xp_for};
use server::room::{FinishedGame, RoomTimings, SeatRecord};
use sqlx::{PgPool, Row};
use std::time::Duration;
use uuid::Uuid;

async fn stats(db: &PgPool, id: Uuid) -> (i32, i32, i32) {
    let r = sqlx::query("SELECT xp, games_played, games_won FROM users WHERE id = $1")
        .bind(id)
        .fetch_one(db)
        .await
        .expect("user row");
    (r.get("xp"), r.get("games_played"), r.get("games_won"))
}

fn seat(i: u8) -> Seat {
    Seat::new(i).expect("seat")
}

fn game(room_id: Uuid, humans: [(Uuid, bool); 2], scores: Vec<i32>, winners: Vec<Seat>) -> FinishedGame {
    let now = Utc::now();
    let rec = |i: u8, u: Option<(Uuid, bool)>| SeatRecord {
        seat: seat(i),
        user_id: u.map(|x| x.0),
        username: "x".into(),
        left_early: u.is_some_and(|x| x.1),
        taken_over: false,
    };
    FinishedGame {
        room_id,
        seats: vec![rec(0, Some(humans[0])), rec(1, Some(humans[1])), rec(2, None), rec(3, None)],
        result: FinalResult { scores, winners },
        started_at: now,
        finished_at: now,
        tag: server::results::GameTag::None,
    }
}

async fn two_users(app: &TestApp) -> (Uuid, Uuid) {
    let (a, _) = register_user(app, "rg_a").await;
    let (b, _) = register_user(app, "rg_b").await;
    (a.parse().expect("uuid"), b.parse().expect("uuid"))
}

#[tokio::test]
async fn recording_twice_changes_xp_once() {
    let app = TestApp::spawn().await;
    let (a, b) = two_users(&app).await;
    let (xa, pa, wa) = stats(&app.db, a).await;
    let (xb, pb, wb) = stats(&app.db, b).await;
    let room = Uuid::new_v4();
    let g = game(room, [(a, false), (b, false)], vec![200, -300, 50, 0], vec![seat(0)]);
    assert!(record_finished_game(&app.db, &g).await.expect("first"));
    assert!(!record_finished_game(&app.db, &g).await.expect("second"));
    assert_eq!(stats(&app.db, a).await, (xa + xp_for(200), pa + 1, wa + 1));
    assert_eq!(stats(&app.db, b).await, (xb + xp_for(-300), pb + 1, wb));
    let row = sqlx::query("SELECT winner_id, players FROM games WHERE room_id = $1")
        .bind(room)
        .fetch_one(&app.db)
        .await
        .expect("game row");
    assert_eq!(row.get::<Option<Uuid>, _>("winner_id"), Some(a));
    assert_eq!(row.get::<Vec<Uuid>, _>("players"), vec![a, b]);
}

/// D27 case 1: an explicit leaver before round 18 gets the floor even with a high score.
/// D27 case 2: a dropped human (not `left_early`) keeps the score-based XP.
#[tokio::test]
async fn d27_leaver_gets_floor_dropped_keeps_score_xp() {
    let app = TestApp::spawn().await;
    let (leaver, dropped) = two_users(&app).await;
    let (xl, ..) = stats(&app.db, leaver).await;
    let (xd, ..) = stats(&app.db, dropped).await;
    let g = game(
        Uuid::new_v4(),
        [(leaver, true), (dropped, false)],
        vec![400, 300, 0, 0],
        vec![seat(0)],
    );
    assert!(record_finished_game(&app.db, &g).await.expect("record"));
    let (xl2, _, wl) = stats(&app.db, leaver).await;
    let (xd2, ..) = stats(&app.db, dropped).await;
    assert_eq!(xl2 - xl, 10);
    assert!(wl >= 1, "the leaver keeps the result");
    assert_eq!(xd2 - xd, xp_for(300));
}

#[tokio::test]
async fn tie_winner_is_first_human_winner_or_null() {
    let app = TestApp::spawn().await;
    let (a, b) = two_users(&app).await;
    let r1 = Uuid::new_v4();
    // Bot seat 2 and human seat 1 tie: first human winner is b.
    let g = game(r1, [(a, false), (b, false)], vec![0, 80, 80, 0], vec![seat(1), seat(2)]);
    record_finished_game(&app.db, &g).await.expect("record");
    let w: Option<Uuid> = sqlx::query_scalar("SELECT winner_id FROM games WHERE room_id = $1")
        .bind(r1)
        .fetch_one(&app.db)
        .await
        .expect("row");
    assert_eq!(w, Some(b));
    // Only a bot wins: NULL.
    let r2 = Uuid::new_v4();
    let g = game(r2, [(a, false), (b, false)], vec![0, 0, 90, 0], vec![seat(2)]);
    record_finished_game(&app.db, &g).await.expect("record");
    let w: Option<Uuid> = sqlx::query_scalar("SELECT winner_id FROM games WHERE room_id = $1")
        .bind(r2)
        .fetch_one(&app.db)
        .await
        .expect("row");
    assert_eq!(w, None);
}

#[tokio::test]
async fn bot_finishes_and_saves_game() {
    let timings = RoomTimings { bot_fill: Duration::from_millis(50), ..RoomTimings::instant() };
    let app = TestApp::spawn_with(timings).await;
    let (uid, tok) = register_user(&app, "rg_e2e").await;
    let uid: Uuid = uid.parse().expect("uuid");
    let (xp0, played0, _) = stats(&app.db, uid).await;
    let (_, created) = create_room(&app, &tok, json!({})).await;
    let room_id: Uuid = created["data"]["room_id"].as_str().expect("room_id").parse().expect("uuid");
    let ws = connect_ws(&app.ws_address, &tok, room_id).await;
    drop(ws);
    let deadline = tokio::time::Instant::now() + Duration::from_secs(20);
    let scores = loop {
        let row = sqlx::query("SELECT scores FROM games WHERE room_id = $1")
            .bind(room_id)
            .fetch_optional(&app.db)
            .await
            .expect("query");
        if let Some(r) = row {
            break r.get::<serde_json::Value, _>("scores");
        }
        assert!(tokio::time::Instant::now() < deadline, "game was not saved within 20 s");
        tokio::time::sleep(Duration::from_millis(100)).await;
    };
    let score = scores[0].as_i64().expect("score") as i32;
    // The recorder commits XP in the same transaction as the row.
    let (xp1, played1, _) = stats(&app.db, uid).await;
    assert_eq!(xp1 - xp0, xp_for(score));
    assert_eq!(played1, played0 + 1);
}

// ---- F2: results recording and D53 ----

use chrono::{Duration as Days, TimeZone};
use server::results::{self, GameTag};

fn far_week() -> chrono::DateTime<Utc> {
    Utc.with_ymd_and_hms(2400, 1, 1, 0, 0, 0).unwrap() + Days::weeks(i64::from(rand::random::<u16>()))
}

/// One human at seat 0 with `score`, three bots.
fn solo(user: Uuid, score: i32, tag: GameTag, started_at: chrono::DateTime<Utc>, taken_over: bool, left_early: bool) -> FinishedGame {
    let rec = |i: u8, u: Option<Uuid>| SeatRecord {
        seat: seat(i),
        user_id: u,
        username: "x".into(),
        left_early: u.is_some() && left_early,
        taken_over: u.is_some() && taken_over,
    };
    FinishedGame {
        room_id: Uuid::new_v4(),
        seats: vec![rec(0, Some(user)), rec(1, None), rec(2, None), rec(3, None)],
        result: FinalResult { scores: vec![score, 100, 50, 0], winners: vec![seat(0)] },
        started_at,
        finished_at: started_at,
        tag,
    }
}

async fn weekly_points(db: &PgPool, user: Uuid, week: chrono::DateTime<Utc>) -> Vec<(i16, i32)> {
    let rows = results::weekly_rows(db, week, week + Days::weeks(1), Utc::now() + Days::hours(1)).await.unwrap();
    rows.into_iter().filter(|r| r.user_id == user).map(|r| (r.place, r.score)).collect()
}

#[tokio::test]
async fn recording_writes_one_game_players_row_per_human_exactly_once() {
    let app = TestApp::spawn().await;
    let (a, b) = two_users(&app).await;
    let room = Uuid::new_v4();
    let mut g = game(room, [(a, false), (b, true)], vec![200, -300, 50, 0], vec![seat(0)]);
    g.tag = GameTag::None;
    assert!(record_finished_game(&app.db, &g).await.unwrap());
    assert!(!record_finished_game(&app.db, &g).await.unwrap());
    let rows: Vec<(Uuid, i16, i16, i32, bool)> = sqlx::query_as(
        "SELECT user_id, place, tied, score, left_early FROM game_players gp JOIN games g ON g.id = gp.game_id \
         WHERE g.room_id = $1 ORDER BY place",
    )
    .bind(room)
    .fetch_all(&app.db)
    .await
    .unwrap();
    // a: 200 is 1st; b left early: always 4th.
    assert_eq!(rows, vec![(a, 1, 1, 200, false), (b, 4, 1, -300, true)]);
    let (event, club): (Option<String>, Option<Uuid>) =
        sqlx::query_as("SELECT event, club_id FROM games WHERE room_id = $1").bind(room).fetch_one(&app.db).await.unwrap();
    assert!(event.is_none() && club.is_none(), "an untagged game counts toward nothing");
}

#[tokio::test]
async fn a_game_of_bots_only_adds_no_players() {
    let app = TestApp::spawn().await;
    let room = Uuid::new_v4();
    let rec = |i: u8| SeatRecord { seat: seat(i), user_id: None, username: "Bot".into(), left_early: false, taken_over: false };
    let g = FinishedGame {
        room_id: room,
        seats: (0..4).map(rec).collect(),
        result: FinalResult { scores: vec![1, 2, 3, 4], winners: vec![seat(3)] },
        started_at: Utc::now(),
        finished_at: Utc::now(),
        tag: GameTag::None,
    };
    assert!(record_finished_game(&app.db, &g).await.unwrap());
    let n: i64 = sqlx::query_scalar("SELECT count(*) FROM game_players gp JOIN games g ON g.id = gp.game_id WHERE g.room_id = $1")
        .bind(room)
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(n, 0);
}

/// D53 acceptance: away 70 s then finishing 1st gives no weekly row; away 30 s then 1st scores 10.
#[tokio::test]
async fn d53_taken_over_weekly_game_never_counts_but_keeps_xp_and_the_result() {
    let app = TestApp::spawn().await;
    let (a, b) = two_users(&app).await;
    let week = far_week();
    let (xa, pa, _) = stats(&app.db, a).await;
    // 70 s away: the Expert took over, the player came back and finished 1st.
    let taken = solo(a, 500, GameTag::Weekly, week, true, false);
    assert!(record_finished_game(&app.db, &taken).await.unwrap());
    assert!(weekly_points(&app.db, a, week).await.is_empty(), "no weekly row");
    let (void, event, players): (Option<String>, Option<String>, i64) = sqlx::query_as(
        "SELECT g.void_reason, g.event, (SELECT count(*) FROM game_players WHERE game_id = g.id) FROM games g WHERE g.room_id = $1",
    )
    .bind(taken.room_id)
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert_eq!((void.as_deref(), event.as_deref(), players), (Some("taken over"), Some("weekly"), 1), "result stored, never ranked");
    assert_eq!(stats(&app.db, a).await.0, xa + xp_for(500), "XP kept (D24)");
    assert_eq!(stats(&app.db, a).await.1, pa + 1);
    // 30 s away: the player kept the seat and finished 1st: 10 points.
    let short = solo(b, 500, GameTag::Weekly, week, false, false);
    assert!(record_finished_game(&app.db, &short).await.unwrap());
    let rows = results::weekly_rows(&app.db, week, week + Days::weeks(1), Utc::now() + Days::hours(1)).await.unwrap();
    let board = results::rank(&rows.into_iter().filter(|r| r.user_id == b).collect::<Vec<_>>(), &results::WEEKLY_RULE);
    assert_eq!((board[0].points, board[0].games), (10.0, 1));
    // A taken-over game never voids a club or an ordinary game.
    let club_game = solo(a, 500, GameTag::None, week, true, false);
    record_finished_game(&app.db, &club_game).await.unwrap();
    let v: Option<String> = sqlx::query_scalar("SELECT void_reason FROM games WHERE room_id = $1").bind(club_game.room_id).fetch_one(&app.db).await.unwrap();
    assert!(v.is_none());
}

#[tokio::test]
async fn d53_an_explicit_leaver_still_scores_one_point_even_after_a_takeover() {
    let app = TestApp::spawn().await;
    let (a, _) = two_users(&app).await;
    let week = far_week();
    let g = solo(a, 500, GameTag::Weekly, week, true, true);
    record_finished_game(&app.db, &g).await.unwrap();
    assert_eq!(weekly_points(&app.db, a, week).await, vec![(4, 500)], "D51c: leaving is 4th, 1 point");
}

#[tokio::test]
async fn a_club_deleted_mid_game_still_records_the_game_and_the_xp() {
    let app = TestApp::spawn().await;
    let (a, b) = two_users(&app).await;
    let club = Uuid::new_v4();
    sqlx::query("INSERT INTO clubs (id, name_a, name_b, emblem, join_mode, code) VALUES ($1, 1, 1, 1, 'private', $2)")
        .bind(club)
        .bind(club.to_string())
        .execute(&app.db)
        .await
        .unwrap();
    let (xa, ..) = stats(&app.db, a).await;
    let mut g = game(Uuid::new_v4(), [(a, false), (b, false)], vec![200, 100, 50, 0], vec![seat(0)]);
    g.tag = GameTag::Club(club);
    sqlx::query("DELETE FROM clubs WHERE id = $1").bind(club).execute(&app.db).await.unwrap();
    assert!(record_finished_game(&app.db, &g).await.unwrap());
    assert_eq!(stats(&app.db, a).await.0, xa + xp_for(200));
    let (club_id, n): (Option<Uuid>, i64) = sqlx::query_as(
        "SELECT g.club_id, (SELECT count(*) FROM game_players WHERE game_id = g.id) FROM games g WHERE g.room_id = $1",
    )
    .bind(g.room_id)
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert_eq!((club_id, n), (None, 2));
}
