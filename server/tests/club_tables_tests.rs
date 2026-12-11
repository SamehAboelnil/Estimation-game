//! C2: club tables (CLUBS1; clubs.md acceptance 2, 4, 5, 7) against the real database, Redis and room actors.
mod helpers;

use chrono::Utc;
use game_core::{FinalResult, Seat};
use helpers::{api, register_beta_user, TestApp, TEST_JWT_SECRET};
use reqwest::Method;
use serde_json::{json, Value};
use server::db::games::record_finished_game;
use server::results::GameTag;
use server::room::{FinishedGame, SeatRecord};
use sqlx::PgPool;
use std::time::Duration;
use uuid::Uuid;

struct Who {
    id: Uuid,
    token: String,
}

thread_local! {
    /// Users this test created (each test runs on its own thread).
    static MINE: std::cell::RefCell<Vec<Uuid>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// Deletes the clubs this test touched, so a crowded shared database cannot hide test clubs.
async fn cleanup(app: &TestApp) {
    let ids: Vec<Uuid> = MINE.with(|m| m.borrow().clone());
    sqlx::query("DELETE FROM clubs WHERE id IN (SELECT club_id FROM club_members WHERE user_id = ANY($1))")
        .bind(ids)
        .execute(&app.db)
        .await
        .unwrap();
}

fn token_for(id: Uuid) -> String {
    use jsonwebtoken::{encode, EncodingKey, Header};
    let exp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() + 3600;
    let claims = server::auth::jwt::Claims { sub: id, exp, jti: Uuid::new_v4() };
    encode(&Header::default(), &claims, &EncodingKey::from_secret(TEST_JWT_SECRET.as_bytes())).unwrap()
}

async fn seed_user(db: &PgPool, prefix: &str) -> Uuid {
    let id = Uuid::new_v4();
    MINE.with(|m| m.borrow_mut().push(id));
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
    let id = seed_user(&app.db, "ct").await;
    Who { id, token: token_for(id) }
}

async fn req(app: &TestApp, w: &Who, method: Method, path: impl AsRef<str>, body: Option<Value>) -> (u16, Value) {
    let (s, v) = api(app, method, path.as_ref(), &w.token, body).await;
    assert!(!v.to_string().contains('@'), "reply leaks an address: {v}");
    (s, v)
}

fn code_of(v: &Value) -> String {
    v["error"]["code"].as_str().unwrap_or("").to_string()
}

/// Creates a public club owned by `owner` through the API.
async fn new_club(app: &TestApp, owner: &Who) -> Uuid {
    let body = json!({ "name_a": 1, "name_b": 2, "number": 0, "emblem": 3, "join_mode": "Public" });
    let (s, v) = req(app, owner, Method::POST, "/api/clubs", Some(body)).await;
    assert_eq!(s, 200, "{v}");
    v["data"]["id"].as_str().unwrap().parse().unwrap()
}

async fn join_club(app: &TestApp, w: &Who, club: Uuid) {
    let (s, v) = req(app, w, Method::POST, format!("/api/clubs/{club}/join"), None).await;
    assert_eq!(s, 200, "{v}");
}

/// Inserts a club with owner and members directly (no creation limits).
async fn seed_club(db: &PgPool, owner: Uuid, members: &[Uuid]) -> Uuid {
    let id = Uuid::new_v4();
    sqlx::query("INSERT INTO clubs (id, name_a, name_b, emblem, join_mode, code) VALUES ($1, 1, 1, 1, 'public', $2)")
        .bind(id)
        .bind(id.simple().to_string()[..8].to_uppercase())
        .execute(db)
        .await
        .unwrap();
    sqlx::query("INSERT INTO club_members (club_id, user_id, status) VALUES ($1, $2, 'owner')")
        .bind(id)
        .bind(owner)
        .execute(db)
        .await
        .unwrap();
    for m in members {
        sqlx::query("INSERT INTO club_members (club_id, user_id, status) VALUES ($1, $2, 'member')")
            .bind(id)
            .bind(m)
            .execute(db)
            .await
            .unwrap();
    }
    id
}

async fn table(app: &TestApp, w: &Who, club: Uuid) -> (u16, Value) {
    req(app, w, Method::POST, format!("/api/clubs/{club}/tables"), None).await
}

async fn room_of(app: &TestApp, w: &Who, club: Uuid) -> Uuid {
    let (s, v) = table(app, w, club).await;
    assert_eq!(s, 200, "{v}");
    v["data"]["room_id"].as_str().unwrap().parse().unwrap()
}

async fn tables_of(app: &TestApp, w: &Who, club: Uuid) -> Vec<Value> {
    let (s, v) = req(app, w, Method::GET, format!("/api/clubs/{club}"), None).await;
    assert_eq!(s, 200, "{v}");
    v["data"]["tables"].as_array().unwrap().clone()
}

async fn join_room(app: &TestApp, w: &Who, room: Uuid) -> (u16, Value) {
    req(app, w, Method::POST, format!("/api/rooms/{room}/join"), Some(json!({}))).await
}

fn names(table: &Value) -> Vec<String> {
    table["players"].as_array().unwrap().iter().map(|p| p.as_str().unwrap().to_string()).collect()
}

#[tokio::test]
async fn a_club_table_is_private_has_no_code_and_quick_join_cannot_reach_it() {
    let app = TestApp::spawn().await;
    let a = who(&app).await;
    let club = new_club(&app, &a).await;
    let room = room_of(&app, &a, club).await;
    let (s, v) = req(&app, &a, Method::GET, format!("/api/rooms/{room}"), None).await;
    assert_eq!(s, 200);
    assert_eq!((v["data"]["private"].as_bool(), v["data"]["invite_code"].is_null()), (Some(true), true));
    assert_eq!(v["data"]["turn_seconds"], 15, "default turn length");
    // Not in the public list, and Quick Join opens a different room.
    let (_, list) = req(&app, &a, Method::GET, "/api/rooms", None).await;
    assert!(!list["data"].as_array().unwrap().iter().any(|r| r["id"] == room.to_string()));
    let (_, beta) = register_beta_user(&app, "ct_beta").await;
    let (s, q) = helpers::quick_join(&app, &beta).await;
    assert_eq!(s, 200, "{q}");
    assert_ne!(q["data"]["room_id"], room.to_string());
    // A code cannot name it.
    let (s, _) = req(&app, &a, Method::POST, format!("/api/rooms/{room}/join-by-code"), Some(json!({ "invite_code": "ABC-123" }))).await;
    assert_eq!(s, 400);
    cleanup(&app).await;
}

#[tokio::test]
async fn only_members_start_or_join_tables_and_settings_are_checked() {
    let app = TestApp::spawn().await;
    let (a, out) = (who(&app).await, who(&app).await);
    let club = new_club(&app, &a).await;
    let room = room_of(&app, &a, club).await;
    // Non-member and unknown club: the same 403; joining by id: 403.
    let (s, v) = table(&app, &out, club).await;
    assert_eq!((s, code_of(&v).as_str()), (403, "NOT_IN_CLUB"));
    let (s, v) = table(&app, &out, Uuid::new_v4()).await;
    assert_eq!((s, code_of(&v).as_str()), (403, "NOT_IN_CLUB"));
    let (s, v) = join_room(&app, &out, room).await;
    assert_eq!((s, code_of(&v).as_str()), (403, "NOT_IN_CLUB"));
    assert_eq!(tables_of(&app, &a, club).await[0]["players"].as_array().unwrap().len(), 1);
    // Bad turn length: 400. No token: 401.
    let b = who(&app).await;
    let c = new_club(&app, &b).await;
    for bad in [json!({ "turn_seconds": 7 }), json!({ "turn_seconds": 0 })] {
        let (s, _) = req(&app, &b, Method::POST, format!("/api/clubs/{c}/tables"), Some(bad)).await;
        assert_eq!(s, 400);
    }
    let (s, v) = req(&app, &b, Method::POST, format!("/api/clubs/{c}/tables"), Some(json!({ "turn_seconds": 30 }))).await;
    assert_eq!(s, 200, "{v}");
    let res = app.http.post(format!("{}/api/clubs/{c}/tables", app.address)).send().await.unwrap();
    assert_eq!(res.status().as_u16(), 401);
    // Join by id once a member.
    join_club(&app, &out, club).await;
    let (s, _) = join_room(&app, &out, room).await;
    assert_eq!(s, 200);
    cleanup(&app).await;
}

#[tokio::test]
async fn double_tap_and_parallel_starts_make_one_table() {
    let app = TestApp::spawn().await;
    let a = who(&app).await;
    let club = new_club(&app, &a).await;
    let results = futures_util::future::join_all((0..5).map(|_| table(&app, &a, club))).await;
    let rooms: std::collections::HashSet<String> =
        results.iter().map(|(s, v)| { assert_eq!(*s, 200, "{v}"); v["data"]["room_id"].as_str().unwrap().to_string() }).collect();
    assert_eq!(rooms.len(), 1, "{results:?}");
    assert_eq!(tables_of(&app, &a, club).await.len(), 1);
    // Another member gets their own table.
    let b = who(&app).await;
    join_club(&app, &b, club).await;
    let rb = room_of(&app, &b, club).await;
    assert!(!rooms.contains(&rb.to_string()));
    assert_eq!(tables_of(&app, &a, club).await.len(), 2);
    cleanup(&app).await;
}

#[tokio::test]
async fn at_most_twenty_new_tables_an_hour_but_the_table_you_sit_at_is_always_returned() {
    let app = TestApp::spawn().await;
    let a = who(&app).await;
    let club = new_club(&app, &a).await;
    for _ in 0..20 {
        let room = room_of(&app, &a, club).await;
        // Asking again while sitting never counts against the limit.
        assert_eq!(room_of(&app, &a, club).await, room);
        let (s, _) = req(&app, &a, Method::DELETE, format!("/api/rooms/{room}/leave"), None).await;
        assert_eq!(s, 200);
    }
    let (s, v) = table(&app, &a, club).await;
    assert_eq!((s, code_of(&v).as_str()), (429, "RATE_LIMITED"));
    cleanup(&app).await;
}

#[tokio::test]
async fn the_page_lists_tables_with_names_seats_and_ownership() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let club = new_club(&app, &a).await;
    join_club(&app, &b, club).await;
    let room = room_of(&app, &a, club).await;
    let t = tables_of(&app, &b, club).await;
    assert_eq!(t.len(), 1);
    assert_eq!((t[0]["room_id"].as_str(), t[0]["status"].as_str()), (Some(room.to_string().as_str()), Some("Waiting")));
    assert_eq!((t[0]["open_seats"].as_u64(), t[0]["mine"].as_bool(), names(&t[0]).len()), (Some(3), Some(false), 1));
    assert!(names(&t[0])[0].starts_with("ct_"));
    let (s, _) = join_room(&app, &b, room).await;
    assert_eq!(s, 200);
    let t = tables_of(&app, &b, club).await;
    assert_eq!((t[0]["open_seats"].as_u64(), t[0]["mine"].as_bool(), names(&t[0]).len()), (Some(2), Some(true), 2));
    cleanup(&app).await;
}

#[tokio::test]
async fn a_member_removed_while_waiting_loses_the_seat_and_cannot_return() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let club = new_club(&app, &a).await;
    join_club(&app, &b, club).await;
    let room = room_of(&app, &a, club).await;
    join_room(&app, &b, room).await;
    assert_eq!(tables_of(&app, &a, club).await[0]["players"].as_array().unwrap().len(), 2);
    let (s, _) = req(&app, &a, Method::POST, format!("/api/clubs/{club}/members/{}", b.id), Some(json!({ "action": "remove" }))).await;
    assert_eq!(s, 200);
    let t = tables_of(&app, &a, club).await;
    assert_eq!(t[0]["players"].as_array().unwrap().len(), 1, "seat given up");
    let (s, v) = join_room(&app, &b, room).await;
    assert_eq!((s, code_of(&v).as_str()), (403, "NOT_IN_CLUB"));
    let (s, v) = table(&app, &b, club).await;
    assert_eq!((s, code_of(&v).as_str()), (403, "NOT_IN_CLUB"));
    cleanup(&app).await;
}

#[tokio::test]
async fn leaving_the_club_frees_the_seat_too() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let club = new_club(&app, &a).await;
    join_club(&app, &b, club).await;
    let room = room_of(&app, &a, club).await;
    join_room(&app, &b, room).await;
    let (s, _) = req(&app, &b, Method::POST, format!("/api/clubs/{club}/leave"), None).await;
    assert_eq!(s, 200);
    assert_eq!(tables_of(&app, &a, club).await[0]["players"].as_array().unwrap().len(), 1);
    cleanup(&app).await;
}

#[tokio::test]
async fn deleting_the_club_empties_its_waiting_tables() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let club = new_club(&app, &a).await;
    join_club(&app, &b, club).await;
    let room = room_of(&app, &a, club).await;
    join_room(&app, &b, room).await;
    let (s, _) = req(&app, &a, Method::DELETE, format!("/api/clubs/{club}"), None).await;
    assert_eq!(s, 200);
    // Everyone was removed, so the room ends and leaves the registry.
    let mut gone = false;
    for _ in 0..40 {
        let (s, _) = req(&app, &a, Method::GET, format!("/api/rooms/{room}"), None).await;
        if s == 404 {
            gone = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(gone, "the table of a deleted club lingers");
    // The last member leaving deletes the club the same way.
    let c = who(&app).await;
    let club2 = new_club(&app, &c).await;
    let r2 = room_of(&app, &c, club2).await;
    let (s, v) = req(&app, &c, Method::POST, format!("/api/clubs/{club2}/leave"), None).await;
    assert_eq!((s, v["data"]["deleted"].as_bool()), (200, Some(true)));
    let mut gone = false;
    for _ in 0..40 {
        if req(&app, &c, Method::GET, format!("/api/rooms/{r2}"), None).await.0 == 404 {
            gone = true;
            break;
        }
        tokio::time::sleep(Duration::from_millis(50)).await;
    }
    assert!(gone);
    cleanup(&app).await;
}

#[tokio::test]
async fn a_join_racing_a_removal_never_leaves_the_removed_member_seated() {
    let app = TestApp::spawn().await;
    let (mut seated, mut refused) = (0, 0);
    for i in 0..16u64 {
        let (o, b) = (who(&app).await, who(&app).await);
        let club = seed_club(&app.db, o.id, &[b.id]).await;
        let room = room_of(&app, &o, club).await;
        let (join, remove) = tokio::join!(
            async {
                tokio::time::sleep(Duration::from_micros(i * 200)).await;
                join_room(&app, &b, room).await
            },
            req(&app, &o, Method::POST, format!("/api/clubs/{club}/members/{}", b.id), Some(json!({ "action": "remove" })))
        );
        assert_eq!(remove.0, 200);
        assert!(matches!(join.0, 200 | 403), "{join:?}");
        let t = tables_of(&app, &o, club).await;
        assert_eq!(t[0]["players"].as_array().unwrap().len(), 1, "removed member still sits: {join:?}");
        if join.0 == 200 { seated += 1 } else { refused += 1 }
    }
    eprintln!("join won then was evicted {seated}x, join refused {refused}x");
    cleanup(&app).await;
}

#[tokio::test]
async fn when_the_creator_leaves_the_host_passes_to_the_next_member() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let club = new_club(&app, &a).await;
    join_club(&app, &b, club).await;
    let room = room_of(&app, &a, club).await;
    join_room(&app, &b, room).await;
    let (s, _) = req(&app, &a, Method::DELETE, format!("/api/rooms/{room}/leave"), None).await;
    assert_eq!(s, 200);
    // The ex-host may not start (D57); the next member is the host now, and a club table starts at once.
    let (s, v) = req(&app, &a, Method::POST, format!("/api/rooms/{room}/start"), None).await;
    assert_eq!((s, code_of(&v).as_str()), (403, "NOT_HOST"));
    let t = tables_of(&app, &b, club).await;
    assert_eq!((t.len(), names(&t[0]).len(), t[0]["mine"].as_bool()), (1, 1, Some(true)));
    // The creator may come back (still a member), takes the lowest free seat and is host again.
    let (s, _) = join_room(&app, &a, room).await;
    assert_eq!(s, 200);
    let (s, v) = req(&app, &b, Method::POST, format!("/api/rooms/{room}/start"), None).await;
    assert_eq!((s, code_of(&v).as_str()), (403, "NOT_HOST"));
    cleanup(&app).await;
}

/// Acceptance 2: a lone member plays a full game with bots (instant timings). It is in History as
/// "vs bots" (`ranked: false`) and Rank still shows 0 games. The game is tagged with the club.
#[tokio::test]
async fn a_solo_game_with_bots_is_history_but_gives_no_rank() {
    let app = TestApp::spawn().await;
    let a = who(&app).await;
    let club = new_club(&app, &a).await;
    let room = room_of(&app, &a, club).await;
    let (s, v) = req(&app, &a, Method::POST, format!("/api/rooms/{room}/start"), None).await;
    assert_eq!((s, v["data"]["started"].as_bool()), (200, Some(true)));
    let mut game: Option<(Uuid, Option<Uuid>)> = None;
    for _ in 0..200 {
        game = sqlx::query_as("SELECT id, club_id FROM games WHERE room_id = $1").bind(room).fetch_optional(&app.db).await.unwrap();
        if game.is_some() {
            break;
        }
        tokio::time::sleep(Duration::from_millis(100)).await;
    }
    let (_, club_id) = game.expect("the game was never recorded");
    assert_eq!(club_id, Some(club));
    let (s, p) = req(&app, &a, Method::GET, format!("/api/clubs/{club}"), None).await;
    assert_eq!(s, 200);
    assert_eq!(p["data"]["history"].as_array().unwrap().len(), 1);
    assert_eq!(p["data"]["history"][0]["ranked"], false);
    assert_eq!(p["data"]["rank"][0]["games"], 0);
    let sameh = p["data"]["history"][0]["seats"].as_array().unwrap().iter().filter(|s| s["name"] == "SamehTheBot").count();
    assert_eq!(sameh, 1, "start now seats exactly one SamehTheBot");
    cleanup(&app).await;
}

fn finished(club: Uuid, humans: [(Uuid, bool); 2], scores: Vec<i32>) -> FinishedGame {
    let seat = |i: u8| Seat::new(i).unwrap();
    let rec = |i: u8, u: Option<(Uuid, bool)>| SeatRecord {
        seat: seat(i),
        user_id: u.map(|x| x.0),
        username: "x".into(),
        left_early: u.is_some_and(|x| x.1),
        taken_over: false,
    };
    FinishedGame {
        room_id: Uuid::new_v4(),
        seats: vec![rec(0, Some(humans[0])), rec(1, Some(humans[1])), rec(2, None), rec(3, None)],
        result: FinalResult { scores, winners: vec![seat(0)] },
        started_at: Utc::now(),
        finished_at: Utc::now(),
        tag: GameTag::Club(club),
    }
}

/// Acceptance 4: two members, 1st and 2nd give 3 and 2 points; a tie gives 2.5 each.
/// Acceptance 5: an explicit leaver scores 0 points (4th) for that game.
#[tokio::test]
async fn two_members_rank_by_place_ties_share_and_a_leaver_scores_nothing() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let club = new_club(&app, &a).await;
    join_club(&app, &b, club).await;
    record_finished_game(&app.db, &finished(club, [(a.id, false), (b.id, false)], vec![300, 200, 50, 0])).await.unwrap();
    let rank = |p: &Value, who: Uuid| {
        p["data"]["rank"].as_array().unwrap().iter().find(|r| r["user_id"] == who.to_string()).unwrap().clone()
    };
    let (_, p) = req(&app, &a, Method::GET, format!("/api/clubs/{club}"), None).await;
    assert_eq!((rank(&p, a.id)["points"].as_f64(), rank(&p, b.id)["points"].as_f64()), (Some(3.0), Some(2.0)));
    assert_eq!(p["data"]["history"][0]["ranked"], true);
    record_finished_game(&app.db, &finished(club, [(a.id, false), (b.id, false)], vec![100, 100, 50, 0])).await.unwrap();
    let (_, p) = req(&app, &a, Method::GET, format!("/api/clubs/{club}"), None).await;
    assert_eq!((rank(&p, a.id)["points"].as_f64(), rank(&p, b.id)["points"].as_f64()), (Some(5.5), Some(4.5)));
    // B leaves in round 9 with a middling score: 4th, 0 points. A wins: 3 more points.
    record_finished_game(&app.db, &finished(club, [(a.id, false), (b.id, true)], vec![900, 800, 700, 10])).await.unwrap();
    let (_, p) = req(&app, &a, Method::GET, format!("/api/clubs/{club}"), None).await;
    assert_eq!(rank(&p, a.id)["points"].as_f64(), Some(8.5));
    assert_eq!((rank(&p, b.id)["points"].as_f64(), rank(&p, b.id)["games"].as_u64()), (Some(4.5), Some(3)));
    cleanup(&app).await;
}

/// A removal (or a club delete) racing a table creation never leaves the removed person seated.
#[tokio::test]
async fn a_create_racing_a_removal_or_delete_never_leaves_a_seat_behind() {
    let app = TestApp::spawn().await;
    for i in 0..20u64 {
        let (o, b) = (who(&app).await, who(&app).await);
        let club = seed_club(&app.db, o.id, &[b.id]).await;
        let delete = i % 2 == 1;
        let (create, act) = tokio::join!(
            async {
                tokio::time::sleep(Duration::from_micros(i * 150)).await;
                table(&app, &b, club).await
            },
            async {
                if delete {
                    req(&app, &o, Method::DELETE, format!("/api/clubs/{club}"), None).await
                } else {
                    req(&app, &o, Method::POST, format!("/api/clubs/{club}/members/{}", b.id), Some(json!({ "action": "remove" }))).await
                }
            }
        );
        assert_eq!(act.0, 200);
        assert!(matches!(create.0, 200 | 403), "{create:?}");
        // Whatever the order, the removed member must not stay seated: the table is gone (nobody left).
        if create.0 == 200 {
            let room = create.1["data"]["room_id"].as_str().unwrap().to_string();
            let mut empty = false;
            for _ in 0..60 {
                let (s, v) = req(&app, &o, Method::GET, format!("/api/rooms/{room}"), None).await;
                if s == 404 || v["data"]["player_count"] == 0 {
                    empty = true;
                    break;
                }
                tokio::time::sleep(Duration::from_millis(50)).await;
            }
            assert!(empty, "the removed member still sits at a table (delete={delete}, i={i})");
        }
    }
    cleanup(&app).await;
}
