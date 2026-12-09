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
    };
    FinishedGame {
        room_id,
        seats: vec![rec(0, Some(humans[0])), rec(1, Some(humans[1])), rec(2, None), rec(3, None)],
        result: FinalResult { scores, winners },
        started_at: now,
        finished_at: now,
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
