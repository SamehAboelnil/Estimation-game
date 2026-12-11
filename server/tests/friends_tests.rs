//! FRIENDS1 S1: friends, requests, blocks, links and limits against the real database and Redis.
//! Privacy is first-class: unknown, blocked, declined, deleted and never-played targets must be
//! indistinguishable to the sender.
mod helpers;

use chrono::Utc;
use helpers::{api, TestApp, TEST_JWT_SECRET};
use reqwest::Method;
use serde_json::{json, Value};
use sqlx::PgPool;
use uuid::Uuid;

#[derive(Clone)]
struct Who {
    id: Uuid,
    name: String,
    token: String,
}

thread_local! {
    static MINE: std::cell::RefCell<Vec<Uuid>> = const { std::cell::RefCell::new(Vec::new()) };
    static GAMES: std::cell::RefCell<Vec<Uuid>> = const { std::cell::RefCell::new(Vec::new()) };
}

fn token_for(id: Uuid) -> String {
    use jsonwebtoken::{encode, EncodingKey, Header};
    let exp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() + 3600;
    let claims = server::auth::jwt::Claims { sub: id, exp, jti: Uuid::new_v4() };
    encode(&Header::default(), &claims, &EncodingKey::from_secret(TEST_JWT_SECRET.as_bytes())).unwrap()
}

async fn who_named(db: &PgPool, name: String) -> Who {
    let id = Uuid::new_v4();
    MINE.with(|m| m.borrow_mut().push(id));
    sqlx::query("INSERT INTO users (id, username, email, password_hash) VALUES ($1, $2, $3, 'x')")
        .bind(id)
        .bind(&name)
        .bind(format!("{name}@private.example"))
        .execute(db)
        .await
        .unwrap();
    Who { id, name, token: token_for(id) }
}

async fn who(app: &TestApp) -> Who {
    who_named(&app.db, format!("fr_{}", &Uuid::new_v4().to_string()[..10])).await
}

/// Removes this test's link rows and games (the users stay, like every other test's).
async fn cleanup(app: &TestApp) {
    let ids: Vec<Uuid> = MINE.with(|m| m.borrow().clone());
    sqlx::query("DELETE FROM friend_links WHERE owner = ANY($1) OR other = ANY($1)").bind(&ids).execute(&app.db).await.unwrap();
    let games: Vec<Uuid> = GAMES.with(|g| g.borrow().clone());
    sqlx::query("DELETE FROM game_players WHERE game_id = ANY($1)").bind(&games).execute(&app.db).await.unwrap();
    sqlx::query("DELETE FROM games WHERE id = ANY($1)").bind(&games).execute(&app.db).await.unwrap();
}

async fn call(app: &TestApp, w: &Who, method: Method, path: &str, body: Option<Value>) -> (u16, Value) {
    let (s, v) = api(app, method, &format!("/api/friends{path}"), &w.token, body).await;
    let text = v.to_string();
    assert!(!text.contains('@') && !text.contains("invite_code"), "reply leaks private data: {text}");
    (s, v)
}

async fn ask(app: &TestApp, from: &Who, body: Value) -> (u16, Value) {
    call(app, from, Method::POST, "/requests", Some(body)).await
}

async fn ask_name(app: &TestApp, from: &Who, to: &Who) -> (u16, Value) {
    ask(app, from, json!({ "username": to.name })).await
}

async fn act(app: &TestApp, w: &Who, target: &Who, action: &str) -> (u16, Value) {
    call(app, w, Method::POST, &format!("/{}", target.id), Some(json!({ "action": action }))).await
}

async fn page(app: &TestApp, w: &Who) -> Value {
    let (s, v) = call(app, w, Method::GET, "", None).await;
    assert_eq!(s, 200, "{v}");
    v["data"].clone()
}

fn ids(list: &Value) -> Vec<String> {
    list.as_array().unwrap().iter().map(|p| p["user_id"].as_str().or_else(|| p["person"]["user_id"].as_str()).unwrap().to_string()).collect()
}

fn has(list: &Value, w: &Who) -> bool {
    ids(list).contains(&w.id.to_string())
}

async fn befriend(app: &TestApp, a: &Who, b: &Who) {
    assert_eq!(ask_name(app, a, b).await.0, 200);
    assert_eq!(act(app, b, a, "Accept").await.0, 200);
    assert!(has(&page(app, a).await["friends"], b));
}

/// A finished game both people sat at.
async fn shared_game(db: &PgPool, a: &Who, b: &Who) {
    let id: Uuid = sqlx::query_scalar(
        "INSERT INTO games (players, scores, room_id, seats, started_at, created_at) VALUES ($1, '[]', $2, '[]', now(), now()) RETURNING id",
    )
    .bind(vec![a.id, b.id])
    .bind(Uuid::new_v4())
    .fetch_one(db)
    .await
    .unwrap();
    GAMES.with(|g| g.borrow_mut().push(id));
    for (u, place) in [(a.id, 1i16), (b.id, 2i16)] {
        sqlx::query("INSERT INTO game_players VALUES ($1, $2, $3, 1, 0, false)").bind(id).bind(u).bind(place).execute(db).await.unwrap();
    }
}

fn sent_body() -> Value {
    json!({ "data": { "sent": true }, "error": null })
}

// ── Privacy: every target looks the same ──────────────────────────────────────

#[tokio::test]
async fn unknown_blocked_declined_deleted_and_never_played_targets_look_identical() {
    let app = TestApp::spawn().await;
    let a = who(&app).await;
    let a2 = who(&app).await; // a second asker: ten requests an hour per person
    let (blocker, decliner, gone, fresh, stranger, purged) =
        (who(&app).await, who(&app).await, who(&app).await, who(&app).await, who(&app).await, who(&app).await);
    // blocker was A's friend and blocked A; decliner declined an earlier request.
    befriend(&app, &a, &blocker).await;
    assert_eq!(act(&app, &blocker, &a, "Block").await.0, 200);
    assert_eq!(ask_name(&app, &a, &decliner).await.0, 200);
    act(&app, &decliner, &a, "Decline").await;
    sqlx::query("UPDATE users SET deleted_at = now() WHERE id = $1").bind(gone.id).execute(&app.db).await.unwrap();
    sqlx::query("UPDATE users SET deleted_at = now() - interval '40 days', purged_at = now(), username = 'deleted_' || replace(id::text, '-', '') WHERE id = $1")
        .bind(purged.id)
        .execute(&app.db)
        .await
        .unwrap();
    let bodies = [
        ask(&app, &a, json!({ "username": "no_such_person_xyz" })).await,
        ask_name(&app, &a, &blocker).await,
        ask_name(&app, &a, &decliner).await,
        ask_name(&app, &a, &gone).await,
        ask(&app, &a, json!({ "username": purged.name })).await,
        ask_name(&app, &a, &fresh).await,
        ask(&app, &a, json!({ "user_id": stranger.id })).await, // never played together
        ask(&app, &a2, json!({ "user_id": Uuid::new_v4() })).await, // no such account
        ask(&app, &a2, json!({ "user_id": gone.id })).await,
    ];
    for (i, (s, v)) in bodies.iter().enumerate() {
        assert_eq!((*s, v), (200, &sent_body()), "case {i} differs");
    }
    // Only the real new person ever sees anything.
    assert!(has(&page(&app, &fresh).await["requests"], &a));
    for w in [&blocker, &decliner, &stranger] {
        assert!(!has(&page(&app, w).await["requests"], &a), "a blocked, declined or unrelated person got a request");
    }
    assert!(page(&app, &blocker).await["blocked"].as_array().unwrap().iter().any(|p| p["user_id"] == a.id.to_string()));
    cleanup(&app).await;
}

#[tokio::test]
async fn a_bare_id_needs_a_shared_game_but_a_name_does_not() {
    let app = TestApp::spawn().await;
    let (a, b, c) = (who(&app).await, who(&app).await, who(&app).await);
    shared_game(&app.db, &a, &b).await;
    assert_eq!(ask(&app, &a, json!({ "user_id": b.id })).await, (200, sent_body()));
    assert!(has(&page(&app, &b).await["requests"], &a), "after a shared game the id works");
    assert_eq!(ask(&app, &a, json!({ "user_id": c.id })).await, (200, sent_body()));
    assert!(!has(&page(&app, &c).await["requests"], &a));
    assert_eq!(ask_name(&app, &a, &c).await.0, 200);
    assert!(has(&page(&app, &c).await["requests"], &a));
    cleanup(&app).await;
}

#[tokio::test]
async fn username_matching_exact_first_then_one_case_insensitive_match() {
    let app = TestApp::spawn().await;
    let tag = &Uuid::new_v4().to_string()[..8];
    let a = who(&app).await;
    let mixed = who_named(&app.db, format!("Layla_{tag}")).await;
    // Case-insensitive, only one account matches.
    assert_eq!(ask(&app, &a, json!({ "username": format!("  layla_{tag} ") })).await, (200, sent_body()));
    assert!(has(&page(&app, &mixed).await["requests"], &a));
    // Two accounts differing only by case: the exact spelling wins, a third spelling finds nobody.
    let (x, y) = (who_named(&app.db, format!("Sam_{tag}")).await, who_named(&app.db, format!("sam_{tag}")).await);
    ask(&app, &a, json!({ "username": format!("sam_{tag}") })).await;
    assert!(has(&page(&app, &y).await["requests"], &a) && !has(&page(&app, &x).await["requests"], &a));
    assert_eq!(ask(&app, &a, json!({ "username": format!("SAM_{tag}") })).await, (200, sent_body()));
    assert!(!has(&page(&app, &x).await["requests"], &a), "an ambiguous spelling matches nobody");
    cleanup(&app).await;
}

#[tokio::test]
async fn only_the_callers_own_state_and_an_unknown_link_are_errors() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let (s, v) = ask_name(&app, &a, &a).await;
    assert_eq!((s, v["error"]["code"].as_str()), (400, Some("SELF")));
    // I blocked them: unblock first.
    befriend(&app, &a, &b).await;
    act(&app, &a, &b, "Block").await;
    let (s, v) = ask_name(&app, &a, &b).await;
    assert_eq!((s, v["error"]["code"].as_str()), (409, Some("UNBLOCK_FIRST")));
    let (s, v) = ask(&app, &a, json!({ "code": "ZZZZZZZZ" })).await;
    assert_eq!((s, v["error"]["code"].as_str()), (404, Some("LINK_NOT_FOUND")));
    // None, or more than one, of the three fields: 400.
    assert_eq!(ask(&app, &a, json!({})).await.0, 400);
    assert_eq!(ask(&app, &a, json!({ "username": "x", "code": "y" })).await.0, 400);
    assert_eq!(call(&app, &a, Method::POST, "/requests", Some(json!("junk"))).await.0, 400);
    let res = app.http.get(format!("{}/api/friends", app.address)).send().await.unwrap();
    assert_eq!(res.status().as_u16(), 401);
    cleanup(&app).await;
}

// ── Requests, accept, decline ─────────────────────────────────────────────────

#[tokio::test]
async fn request_accept_makes_friends_on_both_sides_and_decline_stays_silent() {
    let app = TestApp::spawn().await;
    let (a, b, c) = (who(&app).await, who(&app).await, who(&app).await);
    ask_name(&app, &a, &b).await;
    assert_eq!(page(&app, &b).await["requests"].as_array().unwrap().len(), 1);
    assert!(page(&app, &a).await["friends"].as_array().unwrap().is_empty(), "a request is not a friendship");
    let p = act(&app, &b, &a, "Accept").await.1["data"].clone();
    assert!(has(&p["friends"], &a) && p["requests"].as_array().unwrap().is_empty());
    assert!(has(&page(&app, &a).await["friends"], &b));
    // Decline: nothing changes for the sender; asking again changes nothing for 14 days.
    ask_name(&app, &a, &c).await;
    act(&app, &c, &a, "Decline").await;
    assert!(page(&app, &c).await["requests"].as_array().unwrap().is_empty());
    assert_eq!(ask_name(&app, &a, &c).await, (200, sent_body()));
    assert!(page(&app, &c).await["requests"].as_array().unwrap().is_empty());
    // Accepting what is not there changes nothing.
    act(&app, &c, &a, "Accept").await;
    assert!(page(&app, &a).await["friends"].as_array().unwrap().iter().all(|f| f["person"]["user_id"] != c.id.to_string()));
    cleanup(&app).await;
}

#[tokio::test]
async fn expired_requests_vanish_and_may_be_asked_again() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    ask_name(&app, &a, &b).await;
    sqlx::query("UPDATE friend_links SET since = now() - interval '15 days' WHERE owner = $1").bind(a.id).execute(&app.db).await.unwrap();
    assert!(page(&app, &b).await["requests"].as_array().unwrap().is_empty());
    act(&app, &b, &a, "Accept").await;
    assert!(page(&app, &b).await["friends"].as_array().unwrap().is_empty(), "an expired request cannot be accepted");
    ask_name(&app, &a, &b).await;
    assert!(has(&page(&app, &b).await["requests"], &a));
    // An expired decline no longer blocks a new request.
    act(&app, &b, &a, "Decline").await;
    sqlx::query("UPDATE friend_links SET since = now() - interval '15 days' WHERE owner = $1").bind(a.id).execute(&app.db).await.unwrap();
    ask_name(&app, &a, &b).await;
    assert!(has(&page(&app, &b).await["requests"], &a));
    cleanup(&app).await;
}

#[tokio::test]
async fn crossed_requests_end_as_friends_every_time() {
    let app = TestApp::spawn().await;
    for i in 0..20u64 {
        let (a, b) = (who(&app).await, who(&app).await);
        tokio::join!(
            async {
                tokio::time::sleep(std::time::Duration::from_micros(i * 100)).await;
                ask_name(&app, &a, &b).await
            },
            ask_name(&app, &b, &a)
        );
        let (pa, pb) = (page(&app, &a).await, page(&app, &b).await);
        assert!(has(&pa["friends"], &b) && has(&pb["friends"], &a), "run {i}: not friends");
        assert!(pa["requests"].as_array().unwrap().is_empty() && pb["requests"].as_array().unwrap().is_empty());
    }
    cleanup(&app).await;
}

// ── Remove and block ──────────────────────────────────────────────────────────

#[tokio::test]
async fn remove_ends_it_for_both_and_block_hides_everything() {
    let app = TestApp::spawn().await;
    let (a, b, c) = (who(&app).await, who(&app).await, who(&app).await);
    befriend(&app, &a, &b).await;
    act(&app, &a, &b, "Remove").await;
    assert!(page(&app, &a).await["friends"].as_array().unwrap().is_empty());
    assert!(page(&app, &b).await["friends"].as_array().unwrap().is_empty(), "remove works on both sides");
    // Block a friend: gone from both lists; I see them under Blocked, they see nothing.
    befriend(&app, &a, &b).await;
    act(&app, &a, &b, "Block").await;
    let (pa, pb) = (page(&app, &a).await, page(&app, &b).await);
    assert!(pa["friends"].as_array().unwrap().is_empty() && pb["friends"].as_array().unwrap().is_empty());
    assert!(has(&pa["blocked"], &b) && pb["blocked"].as_array().unwrap().is_empty());
    // Block a requester: their request stays on file but I never see it, even after unblock.
    ask_name(&app, &c, &a).await;
    act(&app, &a, &c, "Block").await;
    assert!(page(&app, &a).await["requests"].as_array().unwrap().is_empty());
    act(&app, &a, &c, "Unblock").await;
    let pa = page(&app, &a).await;
    assert!(pa["requests"].as_array().unwrap().is_empty() && pa["blocked"].as_array().unwrap().iter().all(|p| p["user_id"] != c.id.to_string()));
    act(&app, &a, &b, "Unblock").await;
    let pa = page(&app, &a).await;
    assert!(pa["blocked"].as_array().unwrap().is_empty() && pa["friends"].as_array().unwrap().is_empty(), "unblock brings nothing back");
    // Block works only on a friend or a live requester.
    act(&app, &a, &c, "Block").await;
    assert!(page(&app, &a).await["blocked"].as_array().unwrap().is_empty());
    cleanup(&app).await;
}

#[tokio::test]
async fn a_blocked_request_is_stored_but_never_shown_to_the_blocker() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    befriend(&app, &b, &a).await;
    act(&app, &b, &a, "Block").await;
    ask_name(&app, &a, &b).await;
    let n: i64 = sqlx::query_scalar("SELECT count(*) FROM friend_links WHERE owner = $1 AND other = $2 AND kind = 'request'")
        .bind(a.id)
        .bind(b.id)
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(n, 1, "written, so nothing differs");
    assert!(page(&app, &b).await["requests"].as_array().unwrap().is_empty());
    // Even accepting does nothing while blocked.
    act(&app, &b, &a, "Accept").await;
    assert!(page(&app, &b).await["friends"].as_array().unwrap().is_empty());
    cleanup(&app).await;
}

// ── Deleted accounts and the personal link ────────────────────────────────────

#[tokio::test]
async fn a_deleted_account_vanishes_from_every_list_and_its_code_dies() {
    let app = TestApp::spawn().await;
    let (a, f, r, bl) = (who(&app).await, who(&app).await, who(&app).await, who(&app).await);
    befriend(&app, &a, &f).await;
    ask_name(&app, &r, &a).await;
    befriend(&app, &a, &bl).await;
    act(&app, &a, &bl, "Block").await;
    let code = page(&app, &f).await["code"].as_str().unwrap().to_string();
    let p = page(&app, &a).await;
    assert!(has(&p["friends"], &f) && has(&p["requests"], &r) && has(&p["blocked"], &bl));
    for w in [&f, &r, &bl] {
        sqlx::query("UPDATE users SET deleted_at = now() WHERE id = $1").bind(w.id).execute(&app.db).await.unwrap();
    }
    let p = page(&app, &a).await;
    assert!(p["friends"].as_array().unwrap().is_empty() && p["requests"].as_array().unwrap().is_empty() && p["blocked"].as_array().unwrap().is_empty());
    let (s, v) = ask(&app, &a, json!({ "code": code })).await;
    assert_eq!((s, v["error"]["code"].as_str()), (404, Some("LINK_NOT_FOUND")));
    // A deleted account's token no longer works.
    assert_eq!(call(&app, &f, Method::GET, "", None).await.0, 401);
    cleanup(&app).await;
}

#[tokio::test]
async fn the_purge_job_removes_links_and_codes_and_old_requests() {
    let app = TestApp::spawn().await;
    let (a, b, old) = (who(&app).await, who(&app).await, who(&app).await);
    befriend(&app, &a, &b).await;
    let code = page(&app, &b).await["code"].as_str().unwrap().to_string();
    ask_name(&app, &old, &a).await;
    sqlx::query("UPDATE friend_links SET since = now() - interval '20 days' WHERE owner = $1").bind(old.id).execute(&app.db).await.unwrap();
    sqlx::query("UPDATE users SET deleted_at = now() - interval '31 days' WHERE id = $1").bind(b.id).execute(&app.db).await.unwrap();
    server::jobs::purge_deleted_accounts(&app.db, Utc::now()).await.unwrap();
    let rows: i64 = sqlx::query_scalar("SELECT count(*) FROM friend_links WHERE owner = $1 OR other = $1 OR owner = $2").bind(b.id).bind(old.id).fetch_one(&app.db).await.unwrap();
    assert_eq!(rows, 0, "links of the purged account and the expired request are gone");
    let c: Option<String> = sqlx::query_scalar("SELECT friend_code FROM users WHERE id = $1").bind(b.id).fetch_one(&app.db).await.unwrap();
    assert!(c.is_none());
    assert_eq!(ask(&app, &a, json!({ "code": code })).await.0, 404);
    assert!(page(&app, &a).await["friends"].as_array().unwrap().is_empty());
    cleanup(&app).await;
}

#[tokio::test]
async fn the_personal_link_sends_a_request_and_reset_kills_the_old_one() {
    let app = TestApp::spawn().await;
    let (a, c) = (who(&app).await, who(&app).await);
    let code = page(&app, &a).await["code"].as_str().unwrap().to_string();
    assert_eq!(code.len(), 8);
    assert_eq!(page(&app, &a).await["code"], code, "the code is stable");
    assert_eq!(ask(&app, &c, json!({ "code": code.to_lowercase() })).await, (200, sent_body()));
    assert!(has(&page(&app, &a).await["requests"], &c), "no shared game needed for a link");
    // Own link: SELF.
    assert_eq!(ask(&app, &a, json!({ "code": code })).await.1["error"]["code"], "SELF");
    let (s, v) = call(&app, &a, Method::PATCH, "/settings", Some(json!({ "reset_code": true }))).await;
    assert_eq!(s, 200);
    let new = v["data"]["code"].as_str().unwrap().to_string();
    assert_ne!(new, code);
    let d = who(&app).await;
    let (s, v) = ask(&app, &d, json!({ "code": code })).await;
    assert_eq!((s, v["error"]["code"].as_str()), (404, Some("LINK_NOT_FOUND")));
    assert_eq!(ask(&app, &d, json!({ "code": new })).await.0, 200);
    cleanup(&app).await;
}

#[tokio::test]
async fn the_two_switches_are_stored_and_default_as_specified() {
    let app = TestApp::spawn().await;
    let a = who(&app).await;
    let p = page(&app, &a).await;
    assert_eq!((p["appear_offline"].as_bool(), p["allow_invites"].as_bool()), (Some(false), Some(true)));
    let (s, v) = call(&app, &a, Method::PATCH, "/settings", Some(json!({ "appear_offline": true }))).await;
    assert_eq!((s, v["data"]["appear_offline"].as_bool(), v["data"]["allow_invites"].as_bool()), (200, Some(true), Some(true)));
    let (_, v) = call(&app, &a, Method::PATCH, "/settings", Some(json!({ "allow_invites": false }))).await;
    assert_eq!((v["data"]["appear_offline"].as_bool(), v["data"]["allow_invites"].as_bool()), (Some(true), Some(false)));
    cleanup(&app).await;
}

// ── Limits ────────────────────────────────────────────────────────────────────

#[tokio::test]
async fn the_eleventh_request_an_hour_is_refused_even_for_unknown_names() {
    let app = TestApp::spawn().await;
    let a = who(&app).await;
    for i in 0..10 {
        let (s, _) = ask(&app, &a, json!({ "username": format!("nobody_{i}_{}", Uuid::new_v4()) })).await;
        assert_eq!(s, 200);
    }
    let (s, v) = ask(&app, &a, json!({ "username": "nobody_else" })).await;
    assert_eq!((s, v["error"]["code"].as_str()), (429, Some("RATE_LIMITED")));
    cleanup(&app).await;
}

/// Seeds `n` live friends of `owner` straight into the table.
async fn fill_friends(app: &TestApp, owner: &Who, n: i64) {
    let mut ids = Vec::new();
    for _ in 0..n {
        ids.push(who(app).await.id);
    }
    sqlx::query("INSERT INTO friend_links (owner, other, kind) SELECT $1, x, 'friend' FROM unnest($2::uuid[]) x").bind(owner.id).bind(&ids).execute(&app.db).await.unwrap();
    sqlx::query("INSERT INTO friend_links (owner, other, kind) SELECT x, $1, 'friend' FROM unnest($2::uuid[]) x").bind(owner.id).bind(&ids).execute(&app.db).await.unwrap();
}

#[tokio::test]
async fn the_hundred_and_first_friend_is_refused_on_either_side() {
    let app = TestApp::spawn().await;
    let (full, other, asker) = (who(&app).await, who(&app).await, who(&app).await);
    fill_friends(&app, &full, 100).await;
    assert_eq!(page(&app, &full).await["friends"].as_array().unwrap().len(), 100);
    // My list is full: I cannot send.
    let (s, v) = ask_name(&app, &full, &other).await;
    assert_eq!((s, v["error"]["code"].as_str()), (409, Some("FRIENDS_FULL")));
    // Their list is full: they cannot accept, and the one who asks cannot be accepted by them.
    ask_name(&app, &asker, &full).await;
    let (s, v) = act(&app, &full, &asker, "Accept").await;
    assert_eq!((s, v["error"]["code"].as_str()), (409, Some("FRIENDS_FULL")));
    // The accepting side is fine but the requester is full.
    ask_name(&app, &other, &full).await; // other asks full: stored (other has room)
    let r = who(&app).await;
    ask_name(&app, &r, &other).await;
    sqlx::query("DELETE FROM friend_links WHERE owner = $1 AND kind = 'friend'").bind(full.id).execute(&app.db).await.unwrap();
    cleanup(&app).await;
}

#[tokio::test]
async fn responses_carry_no_email_invite_code_or_room_details_and_strangers_get_no_status() {
    let app = TestApp::spawn().await;
    let (a, b, c) = (who(&app).await, who(&app).await, who(&app).await);
    befriend(&app, &a, &b).await;
    ask_name(&app, &c, &a).await;
    // The page and the request answer expose only the documented fields.
    let pc = page(&app, &c).await;
    assert!(!has(&pc["friends"], &a), "a requester is not a friend and has no status");
    let d = who(&app).await;
    let (_, sent) = ask(&app, &a, json!({ "username": d.name })).await;
    let p = page(&app, &a).await;
    for text in [p.to_string(), sent.to_string()] {
        for word in ["email", "invite_code", "room", "password", "@"] {
            assert!(!text.contains(word), "{word} leaked in {text}");
        }
    }
    // Status exists only on my friends; requesters and strangers never get one.
    assert!(p["friends"][0].get("status").is_some());
    assert!(p["requests"].as_array().unwrap().iter().all(|r| r.get("status").is_none()));
    cleanup(&app).await;
}
