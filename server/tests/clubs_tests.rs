//! C1: club API against the real database and Redis (CLUBS1, clubs.md acceptance 1, 3, 6, 8, 9, 10).
mod helpers;

use helpers::{api, TestApp, TEST_JWT_SECRET};
use reqwest::Method;
use serde_json::{json, Value};
use sqlx::PgPool;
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

thread_local! {
    /// Users this test created (each test runs on its own thread).
    static MINE: std::cell::RefCell<Vec<Uuid>> = const { std::cell::RefCell::new(Vec::new()) };
}

/// Deletes the clubs this test touched, so a crowded shared database cannot push test clubs off the public list.
async fn cleanup(app: &TestApp) {
    let ids: Vec<Uuid> = MINE.with(|m| m.borrow().clone());
    sqlx::query("DELETE FROM clubs WHERE id IN (SELECT club_id FROM club_members WHERE user_id = ANY($1))")
        .bind(ids)
        .execute(&app.db)
        .await
        .unwrap();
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
    let id = seed_user(&app.db, "cl").await;
    Who { id, token: token_for(id) }
}

/// Calls the API and checks no reply ever contains an e-mail address.
async fn call(app: &TestApp, w: &Who, method: Method, path: impl AsRef<str>, body: Option<Value>) -> (u16, Value) {
    let (s, v) = api(app, method, &format!("/api/clubs{}", path.as_ref()), &w.token, body).await;
    assert!(!v.to_string().contains('@'), "reply leaks an address: {v}");
    (s, v)
}

fn code_of(v: &Value) -> String {
    v["error"]["code"].as_str().unwrap_or("").to_string()
}

fn settings(mode: &str) -> Value {
    json!({ "name_a": 3, "name_b": 5, "number": 7, "emblem": 2, "join_mode": mode })
}

/// Creates a club through the API; returns (id, code).
async fn create(app: &TestApp, w: &Who, mode: &str) -> (String, String) {
    let (s, v) = call(app, w, Method::POST, "", Some(settings(mode))).await;
    assert_eq!(s, 200, "{v}");
    let id = v["data"]["id"].as_str().unwrap().to_string();
    let (s, p) = call(app, w, Method::GET, &format!("/{id}"), None).await;
    assert_eq!(s, 200, "{p}");
    (id, p["data"]["code"].as_str().unwrap().to_string())
}

/// Inserts a club directly (does not use the owner's creation limits).
async fn seed_club(db: &PgPool, owner: Uuid, mode: &str) -> (Uuid, String) {
    let id = Uuid::new_v4();
    let code = id.simple().to_string()[..8].to_uppercase();
    sqlx::query("INSERT INTO clubs (id, name_a, name_b, emblem, join_mode, code) VALUES ($1, 1, 1, 1, $2, $3)")
        .bind(id)
        .bind(mode)
        .bind(&code)
        .execute(db)
        .await
        .unwrap();
    add_row(db, id, owner, "owner").await;
    (id, code)
}

async fn add_row(db: &PgPool, club: Uuid, user: Uuid, status: &str) {
    sqlx::query("INSERT INTO club_members (club_id, user_id, status) VALUES ($1, $2, $3)")
        .bind(club)
        .bind(user)
        .bind(status)
        .execute(db)
        .await
        .unwrap();
}

async fn fill(db: &PgPool, club: Uuid, n: usize) {
    for _ in 0..n {
        let u = seed_user(db, "fill").await;
        add_row(db, club, u, "member").await;
    }
}

fn post() -> Method {
    Method::POST
}

fn in_public(l: &Value, id: &str) -> Option<Value> {
    l["data"]["public"].as_array().unwrap().iter().find(|c| c["id"] == id).cloned()
}

#[tokio::test]
async fn create_gives_a_club_page_with_a_zero_game_rank_row() {
    let app = TestApp::spawn().await;
    let a = who(&app).await;
    let (id, code) = create(&app, &a, "Private").await;
    assert_eq!(code.len(), 8);
    assert!(code.bytes().all(|b| b"23456789ABCDEFGHJKMNPQRSTUVWXYZ".contains(&b)));
    let (_, p) = call(&app, &a, Method::GET, &format!("/{id}"), None).await;
    let d = &p["data"];
    assert_eq!(d["card"]["mine"], "Owner");
    assert_eq!(d["card"]["members"], 1);
    assert_eq!(d["members"].as_array().unwrap().len(), 1);
    assert_eq!(d["rank"].as_array().unwrap().len(), 1);
    assert_eq!(d["rank"][0]["games"], 0);
    assert_eq!(d["rank"][0]["user_id"], a.id.to_string());
    assert_eq!(d["tables"].as_array().unwrap().len(), 0);
    assert_eq!(d["history"].as_array().unwrap().len(), 0);
    cleanup(&app).await;
}

#[tokio::test]
async fn create_validates_and_limits() {
    let app = TestApp::spawn().await;
    let a = who(&app).await;
    for bad in [
        json!({ "name_a": 16, "name_b": 0, "number": 0, "emblem": 0, "join_mode": "Public" }),
        json!({ "name_a": 0, "name_b": 16, "number": 0, "emblem": 0, "join_mode": "Public" }),
        json!({ "name_a": 0, "name_b": 0, "number": 100, "emblem": 0, "join_mode": "Public" }),
        json!({ "name_a": 0, "name_b": 0, "number": 0, "emblem": 12, "join_mode": "Public" }),
        json!({ "name_a": 300, "name_b": 0, "number": 0, "emblem": 0, "join_mode": "Public" }),
        json!({ "name_a": 0 }),
    ] {
        let (s, v) = call(&app, &a, post(), "", Some(bad)).await;
        assert_eq!((s, code_of(&v).as_str()), (400, "BAD_CLUB"), "{v}");
    }
    // Two owned clubs at most; the third is refused, the fourth attempt of the day is rate limited.
    create(&app, &a, "Public").await;
    create(&app, &a, "Private").await;
    let (s, v) = call(&app, &a, post(), "", Some(settings("Public"))).await;
    assert_eq!((s, code_of(&v).as_str()), (409, "TOO_MANY_OWNED"));
    let (s, v) = call(&app, &a, post(), "", Some(settings("Public"))).await;
    assert_eq!((s, code_of(&v).as_str()), (429, "RATE_LIMITED"));
    cleanup(&app).await;
}

#[tokio::test]
async fn five_clubs_is_the_limit_for_joining() {
    let app = TestApp::spawn().await;
    let j = who(&app).await;
    for _ in 0..5 {
        let o = who(&app).await;
        let (c, _) = seed_club(&app.db, o.id, "public").await;
        let (s, _) = call(&app, &j, post(), &format!("/{c}/join"), None).await;
        assert_eq!(s, 200);
    }
    let o = who(&app).await;
    let (c, code) = seed_club(&app.db, o.id, "public").await;
    let (s, v) = call(&app, &j, post(), &format!("/{c}/join"), None).await;
    assert_eq!((s, code_of(&v).as_str()), (409, "TOO_MANY_CLUBS"));
    let (s, v) = call(&app, &j, post(), &format!("/code/{code}"), None).await;
    assert_eq!((s, code_of(&v).as_str()), (409, "TOO_MANY_CLUBS"));
    let (s, v) = call(&app, &j, post(), "", Some(settings("Public"))).await;
    assert_eq!((s, code_of(&v).as_str()), (409, "TOO_MANY_CLUBS"));
    cleanup(&app).await;
}

#[tokio::test]
async fn public_club_joins_at_once_and_appears_in_lists_correctly() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let (id, _) = create(&app, &a, "Public").await;
    let (private, _) = create(&app, &a, "Private").await;
    // B sees the public club (not the private one) in the public list, with no relation yet.
    let (_, l) = call(&app, &b, Method::GET, "", None).await;
    assert!(in_public(&l, &id).is_some() && in_public(&l, &private).is_none());
    assert!(l["data"]["mine"].as_array().unwrap().is_empty());
    let (s, v) = call(&app, &b, post(), &format!("/{id}/join"), None).await;
    assert_eq!((s, v["data"]["status"].as_str()), (200, Some("Joined")));
    // Joining again gives the same reply.
    let (s, v) = call(&app, &b, post(), &format!("/{id}/join"), None).await;
    assert_eq!((s, v["data"]["status"].as_str()), (200, Some("Joined")));
    let (_, l) = call(&app, &b, Method::GET, "", None).await;
    assert_eq!(l["data"]["mine"][0]["mine"], "Member");
    assert_eq!(l["data"]["mine"][0]["members"], 2);
    assert!(l["data"]["mine"][0]["owner_name"].as_str().unwrap().starts_with("cl_"));
    assert!(in_public(&l, &id).is_none());
    let (s, p) = call(&app, &b, Method::GET, &format!("/{id}"), None).await;
    assert_eq!(s, 200);
    assert_eq!(p["data"]["requests"].as_array().unwrap().len(), 0);
    cleanup(&app).await;
}

#[tokio::test]
async fn request_club_ask_approve_and_quiet_decline() {
    let app = TestApp::spawn().await;
    let (a, b, c) = (who(&app).await, who(&app).await, who(&app).await);
    let (id, code) = create(&app, &a, "Request").await;
    // B asks; the page stays closed to B; B sees "Asked" in the public list.
    let (s, v) = call(&app, &b, post(), &format!("/{id}/join"), None).await;
    assert_eq!((s, v["data"]["status"].as_str()), (200, Some("Asked")));
    let (s, v) = call(&app, &b, Method::GET, &format!("/{id}"), None).await;
    assert_eq!((s, code_of(&v).as_str()), (403, "NOT_IN_CLUB"));
    let (_, l) = call(&app, &b, Method::GET, "", None).await;
    assert_eq!(in_public(&l, &id).unwrap()["mine"], "Asked");
    // The owner sees the request.
    let (_, p) = call(&app, &a, Method::GET, &format!("/{id}"), None).await;
    assert_eq!(p["data"]["requests"][0]["user_id"], b.id.to_string());
    // Approve.
    let (s, p) = call(&app, &a, post(), &format!("/{id}/members/{}", b.id), Some(json!({"action": "approve"}))).await;
    assert_eq!(s, 200, "{p}");
    assert_eq!(p["data"]["members"].as_array().unwrap().len(), 2);
    assert_eq!(p["data"]["requests"].as_array().unwrap().len(), 0);
    let (s, p) = call(&app, &b, Method::GET, &format!("/{id}"), None).await;
    assert_eq!(s, 200);
    assert!(p["data"]["requests"].as_array().unwrap().is_empty());
    // C asks and is declined: C still sees Asked, asking again changes nothing, the owner sees nothing.
    call(&app, &c, post(), &format!("/{id}/join"), None).await;
    let (s, _) = call(&app, &a, post(), &format!("/{id}/members/{}", c.id), Some(json!({"action": "decline"}))).await;
    assert_eq!(s, 200);
    let (_, l) = call(&app, &c, Method::GET, "", None).await;
    assert_eq!(in_public(&l, &id).unwrap()["mine"], "Asked");
    let (s, v) = call(&app, &c, post(), &format!("/{id}/join"), None).await;
    assert_eq!((s, v["data"]["status"].as_str()), (200, Some("Asked")));
    let (_, p) = call(&app, &a, Method::GET, &format!("/{id}"), None).await;
    assert!(p["data"]["requests"].as_array().unwrap().is_empty(), "declined asks stay hidden");
    let (s, _) = call(&app, &a, post(), &format!("/{id}/members/{}", c.id), Some(json!({"action": "approve"}))).await;
    assert_eq!(s, 404);
    // A code is an invitation: C gets in.
    let (s, _) = call(&app, &c, post(), &format!("/code/{code}"), None).await;
    assert_eq!(s, 200);
    cleanup(&app).await;
}

#[tokio::test]
async fn private_club_is_invisible_by_id_and_open_by_code() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let (id, code) = create(&app, &a, "Private").await;
    let (s, v) = call(&app, &b, post(), &format!("/{id}/join"), None).await;
    assert_eq!((s, code_of(&v).as_str()), (404, "NOT_FOUND"));
    let (s, _) = call(&app, &b, post(), &format!("/{}/join", Uuid::new_v4()), None).await;
    assert_eq!(s, 404, "unknown id looks the same");
    let (s, v) = call(&app, &b, Method::GET, &format!("/code/{}", code.to_lowercase()), None).await;
    assert_eq!(s, 200);
    assert_eq!(v["data"]["id"], id.as_str());
    assert_eq!(v["data"]["mine"], Value::Null);
    assert!(v["data"].get("code").is_none(), "a card carries no code");
    let (s, v) = call(&app, &b, post(), &format!("/code/{code}"), None).await;
    assert_eq!((s, v["data"]["id"].as_str()), (200, Some(id.as_str())));
    let (s, v) = call(&app, &b, post(), &format!("/code/{code}"), None).await;
    assert_eq!((s, v["data"]["id"].as_str()), (200, Some(id.as_str())), "already in: same reply");
    let (s, _) = call(&app, &b, Method::GET, "/code/ZZZZZZZZ", None).await;
    assert_eq!(s, 404);
    let (s, _) = call(&app, &b, post(), "/code/short", None).await;
    assert_eq!(s, 404);
    cleanup(&app).await;
}

#[tokio::test]
async fn reset_code_invalidates_the_old_one() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let (id, old) = create(&app, &a, "Private").await;
    let (s, p) = call(&app, &a, Method::PATCH, &format!("/{id}"), Some(json!({ "reset_code": true }))).await;
    assert_eq!(s, 200, "{p}");
    let new = p["data"]["code"].as_str().unwrap().to_string();
    assert_ne!(new, old);
    let (s, _) = call(&app, &b, post(), &format!("/code/{old}"), None).await;
    assert_eq!(s, 404);
    let (s, _) = call(&app, &b, post(), &format!("/code/{new}"), None).await;
    assert_eq!(s, 200);
    cleanup(&app).await;
}

#[tokio::test]
async fn patch_changes_only_what_is_sent_and_validates() {
    let app = TestApp::spawn().await;
    let a = who(&app).await;
    let (id, code) = create(&app, &a, "Private").await;
    let (s, p) = call(&app, &a, Method::PATCH, &format!("/{id}"), Some(json!({ "emblem": 9, "join_mode": "Public" }))).await;
    assert_eq!(s, 200, "{p}");
    let card = &p["data"]["card"];
    assert_eq!((card["emblem"].as_u64(), card["name_a"].as_u64(), card["join_mode"].as_str()), (Some(9), Some(3), Some("Public")));
    assert_eq!(p["data"]["code"], code.as_str(), "code kept unless reset");
    let (s, v) = call(&app, &a, Method::PATCH, &format!("/{id}"), Some(json!({ "emblem": 12 }))).await;
    assert_eq!((s, code_of(&v).as_str()), (400, "BAD_CLUB"));
    let (s, v) = call(&app, &a, Method::PATCH, &format!("/{id}"), Some(json!({ "number": 500 }))).await;
    assert_eq!((s, code_of(&v).as_str()), (400, "BAD_CLUB"));
    cleanup(&app).await;
}

#[tokio::test]
async fn every_endpoint_checks_the_role() {
    let app = TestApp::spawn().await;
    let (owner, member, outsider) = (who(&app).await, who(&app).await, who(&app).await);
    let (id, code) = create(&app, &owner, "Public").await;
    call(&app, &member, post(), &format!("/{id}/join"), None).await;
    let unknown = Uuid::new_v4();
    let act = json!({ "action": "remove" });

    // Outsider and unknown club get the same 403.
    for club in [id.clone(), unknown.to_string()] {
        let tgt = format!("/{club}/members/{}", member.id);
        for (m, path, body) in [
            (Method::GET, format!("/{club}"), None),
            (Method::PATCH, format!("/{club}"), Some(json!({ "emblem": 1 }))),
            (Method::DELETE, format!("/{club}"), None),
            (Method::POST, format!("/{club}/leave"), None),
            (Method::POST, tgt, Some(act.clone())),
        ] {
            let (s, v) = call(&app, &outsider, m.clone(), &path, body).await;
            assert_eq!((s, code_of(&v).as_str()), (403, "NOT_IN_CLUB"), "{m} {path}");
        }
    }
    // A member may read, nothing else of the owner's.
    let (s, _) = call(&app, &member, Method::GET, &format!("/{id}"), None).await;
    assert_eq!(s, 200);
    for (m, path, body) in [
        (Method::PATCH, format!("/{id}"), Some(json!({ "emblem": 1 }))),
        (Method::DELETE, format!("/{id}"), None),
        (Method::POST, format!("/{id}/members/{}", owner.id), Some(act.clone())),
    ] {
        let (s, v) = call(&app, &member, m.clone(), &path, body).await;
        assert_eq!((s, code_of(&v).as_str()), (403, "NOT_OWNER"), "{m} {path}");
    }
    // The owner cannot act on himself; targets not in the state give 404.
    let (s, v) = call(&app, &owner, post(), &format!("/{id}/members/{}", owner.id), Some(act.clone())).await;
    assert_eq!((s, code_of(&v).as_str()), (400, "NOT_YOURSELF"));
    let (s, _) = call(&app, &owner, post(), &format!("/{id}/members/{}", outsider.id), Some(act.clone())).await;
    assert_eq!(s, 404);
    let (s, _) = call(&app, &owner, post(), &format!("/{id}/members/{}", member.id), Some(json!({"action": "approve"}))).await;
    assert_eq!(s, 404);
    let (s, _) = call(&app, &owner, post(), &format!("/{id}/members/{unknown}"), Some(act.clone())).await;
    assert_eq!(s, 404);
    // Unauthenticated: 401.
    for (m, path) in [(Method::GET, String::new()), (Method::GET, format!("/{id}")), (Method::POST, format!("/code/{code}"))] {
        let res = app.http.request(m, format!("{}/api/clubs{path}", app.address)).send().await.unwrap();
        assert_eq!(res.status().as_u16(), 401);
    }
    // Remove blocks.
    let (s, p) = call(&app, &owner, post(), &format!("/{id}/members/{}", member.id), Some(act)).await;
    assert_eq!(s, 200);
    assert_eq!(p["data"]["members"].as_array().unwrap().len(), 1);
    cleanup(&app).await;
}

#[tokio::test]
async fn deleted_account_token_is_rejected_everywhere() {
    let app = TestApp::spawn().await;
    let (a, ghost) = (who(&app).await, who(&app).await);
    let (id, code) = create(&app, &a, "Public").await;
    call(&app, &ghost, post(), &format!("/{id}/join"), None).await;
    sqlx::query("UPDATE users SET deleted_at = now() WHERE id = $1").bind(ghost.id).execute(&app.db).await.unwrap();
    let calls: Vec<(Method, String, Option<Value>)> = vec![
        (Method::GET, String::new(), None),
        (Method::POST, String::new(), Some(settings("Public"))),
        (Method::GET, format!("/code/{code}"), None),
        (Method::POST, format!("/code/{code}"), None),
        (Method::POST, format!("/{id}/join"), None),
        (Method::DELETE, format!("/{id}/join"), None),
        (Method::GET, format!("/{id}"), None),
        (Method::PATCH, format!("/{id}"), Some(json!({"emblem": 1}))),
        (Method::DELETE, format!("/{id}"), None),
        (Method::POST, format!("/{id}/leave"), None),
        (Method::POST, format!("/{id}/members/{}", a.id), Some(json!({"action": "remove"}))),
    ];
    for (m, path, b) in calls {
        let (s, _) = call(&app, &ghost, m.clone(), &path, b).await;
        assert_eq!(s, 401, "{m} {path}");
    }
    cleanup(&app).await;
}

#[tokio::test]
async fn blocked_person_cannot_return_by_id_code_or_ask() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let (open, open_code) = create(&app, &a, "Public").await;
    call(&app, &b, post(), &format!("/{open}/join"), None).await;
    let (s, _) = call(&app, &a, post(), &format!("/{open}/members/{}", b.id), Some(json!({"action": "remove"}))).await;
    assert_eq!(s, 200);
    for path in [format!("/{open}/join"), format!("/code/{open_code}")] {
        let (s, _) = call(&app, &b, post(), &path, None).await;
        assert_eq!(s, 404, "{path}");
    }
    let (s, _) = call(&app, &b, Method::GET, &format!("/code/{open_code}"), None).await;
    assert_eq!(s, 404);
    let (s, v) = call(&app, &b, Method::GET, &format!("/{open}"), None).await;
    assert_eq!((s, code_of(&v).as_str()), (403, "NOT_IN_CLUB"));
    let (_, l) = call(&app, &b, Method::GET, "", None).await;
    assert!(in_public(&l, &open).is_none());
    assert!(l["data"]["mine"].as_array().unwrap().is_empty());
    // A request club: the blocked person cannot ask either.
    let (req, _) = create(&app, &a, "Request").await;
    call(&app, &b, post(), &format!("/{req}/join"), None).await;
    call(&app, &a, post(), &format!("/{req}/members/{}", b.id), Some(json!({"action": "approve"}))).await;
    call(&app, &a, post(), &format!("/{req}/members/{}", b.id), Some(json!({"action": "remove"}))).await;
    let (s, _) = call(&app, &b, post(), &format!("/{req}/join"), None).await;
    assert_eq!(s, 404);
    let (_, l) = call(&app, &b, Method::GET, "", None).await;
    assert!(in_public(&l, &req).is_none());
    cleanup(&app).await;
}

#[tokio::test]
async fn five_parallel_joins_for_the_last_place_give_one_winner() {
    let app = TestApp::spawn().await;
    let o = who(&app).await;
    let (club, _) = seed_club(&app.db, o.id, "public").await;
    fill(&app.db, club, 28).await; // 29 live members
    let mut joiners = Vec::new();
    for _ in 0..5 {
        joiners.push(who(&app).await);
    }
    let results =
        futures_util::future::join_all(joiners.iter().map(|j| call(&app, j, post(), format!("/{club}/join"), None))).await;
    let won = results.iter().filter(|(s, _)| *s == 200).count();
    let full = results.iter().filter(|(s, v)| *s == 409 && code_of(v) == "CLUB_FULL").count();
    assert_eq!((won, full), (1, 4), "{results:?}");
    let n: i64 = sqlx::query_scalar("SELECT count(*) FROM club_members WHERE club_id = $1 AND status IN ('owner','member')")
        .bind(club)
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(n, 30);
    cleanup(&app).await;
}

#[tokio::test]
async fn parallel_joins_to_two_clubs_cannot_pass_the_limit_of_five() {
    let app = TestApp::spawn().await;
    let j = who(&app).await;
    for _ in 0..4 {
        let o = who(&app).await;
        let (c, _) = seed_club(&app.db, o.id, "public").await;
        add_row(&app.db, c, j.id, "member").await;
    }
    let (o1, o2) = (who(&app).await, who(&app).await);
    let (c1, _) = seed_club(&app.db, o1.id, "public").await;
    let (c2, _) = seed_club(&app.db, o2.id, "public").await;
    let (r1, r2) = tokio::join!(
        call(&app, &j, post(), format!("/{c1}/join"), None),
        call(&app, &j, post(), format!("/{c2}/join"), None)
    );
    let mut codes = vec![r1.0, r2.0];
    codes.sort();
    assert_eq!(codes, vec![200, 409], "{r1:?} {r2:?}");
    let n: i64 = sqlx::query_scalar("SELECT count(*) FROM club_members WHERE user_id = $1 AND status = 'member'")
        .bind(j.id)
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(n, 5);
    cleanup(&app).await;
}

#[tokio::test]
async fn owner_leaving_while_someone_joins_never_leaves_a_club_without_an_owner() {
    let app = TestApp::spawn().await;
    let (o, j) = (who(&app).await, who(&app).await);
    let (mut deleted, mut kept) = (0, 0);
    for i in 0..20u64 {
        let (club, _) = seed_club(&app.db, o.id, "public").await;
        let (leave, join) = tokio::join!(
            async { tokio::time::sleep(std::time::Duration::from_micros(i * 150)).await; call(&app, &o, post(), format!("/{club}/leave"), None).await },
            call(&app, &j, post(), format!("/{club}/join"), None)
        );
        match (leave.0, join.0) {
            (200, 404) => deleted += 1, // the club went first: gone for the joiner
            (409, 200) => kept += 1,    // the joiner got in first: the owner must hand over
            other => panic!("impossible pair {other:?}: {leave:?} {join:?}"),
        }
        let owners: i64 = sqlx::query_scalar("SELECT count(*) FROM club_members WHERE club_id = $1 AND status = 'owner'")
            .bind(club)
            .fetch_one(&app.db)
            .await
            .unwrap();
        let exists: bool = sqlx::query_scalar("SELECT EXISTS (SELECT 1 FROM clubs WHERE id = $1)")
            .bind(club)
            .fetch_one(&app.db)
            .await
            .unwrap();
        assert_eq!(exists, owners == 1, "a club exists exactly when it has its owner");
        sqlx::query("DELETE FROM clubs WHERE id = $1").bind(club).execute(&app.db).await.unwrap();
    }
    eprintln!("club deleted first {deleted}x, joiner first {kept}x");
    cleanup(&app).await;
}

#[tokio::test]
async fn leave_rules_and_handing_over() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let (id, code) = create(&app, &a, "Public").await;
    call(&app, &b, post(), &format!("/{id}/join"), None).await;
    let (s, v) = call(&app, &a, post(), &format!("/{id}/leave"), None).await;
    assert_eq!((s, code_of(&v).as_str()), (409, "OWNER_MUST_HAND_OVER"));
    let (s, p) = call(&app, &a, post(), &format!("/{id}/members/{}", b.id), Some(json!({"action": "make_owner"}))).await;
    assert_eq!(s, 200, "{p}");
    assert_eq!(p["data"]["card"]["mine"], "Member");
    assert_eq!(p["data"]["members"][0]["user_id"], b.id.to_string());
    let (s, v) = call(&app, &a, post(), &format!("/{id}/leave"), None).await;
    assert_eq!((s, v["data"]["deleted"].as_bool()), (200, Some(false)));
    let (s, v) = call(&app, &b, post(), &format!("/{id}/leave"), None).await;
    assert_eq!((s, v["data"]["deleted"].as_bool()), (200, Some(true)), "last member leaving deletes the club");
    let (s, _) = call(&app, &a, post(), &format!("/code/{code}"), None).await;
    assert_eq!(s, 404);
    let n: i64 = sqlx::query_scalar("SELECT count(*) FROM club_members WHERE club_id = $1")
        .bind(Uuid::parse_str(&id).unwrap())
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(n, 0);
    cleanup(&app).await;
}

#[tokio::test]
async fn delete_club_keeps_its_games() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let (id, code) = create(&app, &a, "Public").await;
    call(&app, &b, post(), &format!("/{id}/join"), None).await;
    let club = Uuid::parse_str(&id).unwrap();
    let game: Uuid = sqlx::query_scalar(
        "INSERT INTO games (players, scores, room_id, seats, club_id) VALUES ('{}', '[]', $1, '[]', $2) RETURNING id",
    )
    .bind(Uuid::new_v4())
    .bind(club)
    .fetch_one(&app.db)
    .await
    .unwrap();
    let (s, v) = call(&app, &a, Method::DELETE, &format!("/{id}"), None).await;
    assert_eq!((s, v["data"]["deleted"].as_bool()), (200, Some(true)));
    let kept: Option<Uuid> = sqlx::query_scalar("SELECT club_id FROM games WHERE id = $1").bind(game).fetch_one(&app.db).await.unwrap();
    assert_eq!(kept, None);
    let (s, _) = call(&app, &b, post(), &format!("/code/{code}"), None).await;
    assert_eq!(s, 404);
    cleanup(&app).await;
}

#[tokio::test]
async fn deleted_owner_hands_the_club_to_the_earliest_member() {
    let app = TestApp::spawn().await;
    let (a, b, c) = (who(&app).await, who(&app).await, who(&app).await);
    let (id, code) = create(&app, &a, "Public").await;
    call(&app, &b, post(), &format!("/{id}/join"), None).await;
    tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    call(&app, &c, post(), &format!("/{id}/join"), None).await;
    sqlx::query("UPDATE users SET deleted_at = now() WHERE id = $1").bind(a.id).execute(&app.db).await.unwrap();
    // B (earliest) is owner at once, with no job.
    let (s, p) = call(&app, &b, Method::GET, &format!("/{id}"), None).await;
    assert_eq!(s, 200);
    assert_eq!(p["data"]["card"]["mine"], "Owner");
    assert_eq!(p["data"]["members"].as_array().unwrap().len(), 2);
    assert_eq!(p["data"]["members"][0]["user_id"], b.id.to_string());
    assert_eq!(p["data"]["card"]["members"], 2);
    let (_, pc) = call(&app, &c, Method::GET, &format!("/{id}"), None).await;
    assert_eq!(pc["data"]["card"]["mine"], "Member");
    let (s, _) = call(&app, &c, Method::PATCH, &format!("/{id}"), Some(json!({"emblem": 1}))).await;
    assert_eq!(s, 403);
    let (s, _) = call(&app, &b, Method::PATCH, &format!("/{id}"), Some(json!({"emblem": 1}))).await;
    assert_eq!(s, 200);
    // B leaving needs a hand-over; make_owner demotes the stored (deleted) owner first.
    let (s, v) = call(&app, &b, post(), &format!("/{id}/leave"), None).await;
    assert_eq!((s, code_of(&v).as_str()), (409, "OWNER_MUST_HAND_OVER"));
    let (s, _) = call(&app, &b, post(), &format!("/{id}/members/{}", c.id), Some(json!({"action": "make_owner"}))).await;
    assert_eq!(s, 200);
    let owners: Vec<Uuid> = sqlx::query_scalar("SELECT user_id FROM club_members WHERE club_id = $1 AND status = 'owner'")
        .bind(Uuid::parse_str(&id).unwrap())
        .fetch_all(&app.db)
        .await
        .unwrap();
    assert_eq!(owners, vec![c.id]);
    // Everyone gone but deleted accounts: the club does not exist for anyone.
    sqlx::query("UPDATE users SET deleted_at = now() WHERE id = ANY($1)").bind(vec![b.id, c.id]).execute(&app.db).await.unwrap();
    let d = who(&app).await;
    let (s, _) = call(&app, &d, Method::GET, &format!("/code/{code}"), None).await;
    assert_eq!(s, 404);
    let (s, _) = call(&app, &d, post(), &format!("/{id}/join"), None).await;
    assert_eq!(s, 404);
    let (_, l) = call(&app, &d, Method::GET, "", None).await;
    assert!(in_public(&l, &id).is_none());
    cleanup(&app).await;
}

#[tokio::test]
async fn asks_expire_after_fourteen_days_and_a_new_ask_overwrites() {
    let app = TestApp::spawn().await;
    let (a, b, c) = (who(&app).await, who(&app).await, who(&app).await);
    let (id, _) = create(&app, &a, "Request").await;
    let club = Uuid::parse_str(&id).unwrap();
    call(&app, &b, post(), &format!("/{id}/join"), None).await;
    call(&app, &c, post(), &format!("/{id}/join"), None).await;
    call(&app, &a, post(), &format!("/{id}/members/{}", c.id), Some(json!({"action": "decline"}))).await;
    sqlx::query("UPDATE club_members SET since = now() - interval '15 days' WHERE club_id = $1 AND status IN ('asked','declined')")
        .bind(club)
        .execute(&app.db)
        .await
        .unwrap();
    let (_, p) = call(&app, &a, Method::GET, &format!("/{id}"), None).await;
    assert!(p["data"]["requests"].as_array().unwrap().is_empty(), "expired asks are gone");
    let (s, _) = call(&app, &a, post(), &format!("/{id}/members/{}", b.id), Some(json!({"action": "approve"}))).await;
    assert_eq!(s, 404);
    // The declined person is free to ask again once it expired: a fresh, visible ask.
    let (_, l) = call(&app, &c, Method::GET, "", None).await;
    assert_eq!(in_public(&l, &id).unwrap()["mine"], Value::Null);
    let (s, v) = call(&app, &c, post(), &format!("/{id}/join"), None).await;
    assert_eq!((s, v["data"]["status"].as_str()), (200, Some("Asked")));
    let (_, p) = call(&app, &a, Method::GET, &format!("/{id}"), None).await;
    assert_eq!(p["data"]["requests"][0]["user_id"], c.id.to_string());
    let st: String = sqlx::query_scalar("SELECT status FROM club_members WHERE club_id = $1 AND user_id = $2")
        .bind(club)
        .bind(c.id)
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(st, "asked");
    cleanup(&app).await;
}

#[tokio::test]
async fn ask_limits_per_person_and_per_club() {
    let app = TestApp::spawn().await;
    let p = who(&app).await;
    for _ in 0..5 {
        let o = who(&app).await;
        let (c, _) = seed_club(&app.db, o.id, "request").await;
        let (s, _) = call(&app, &p, post(), &format!("/{c}/join"), None).await;
        assert_eq!(s, 200);
    }
    let o = who(&app).await;
    let (c, _) = seed_club(&app.db, o.id, "request").await;
    let (s, v) = call(&app, &p, post(), &format!("/{c}/join"), None).await;
    assert_eq!((s, code_of(&v).as_str()), (409, "TOO_MANY_REQUESTS"));
    // 20 open asks fill a club.
    let o2 = who(&app).await;
    let (c2, _) = seed_club(&app.db, o2.id, "request").await;
    for _ in 0..20 {
        let u = seed_user(&app.db, "ask").await;
        add_row(&app.db, c2, u, "asked").await;
    }
    let q = who(&app).await;
    let (s, v) = call(&app, &q, post(), &format!("/{c2}/join"), None).await;
    assert_eq!((s, code_of(&v).as_str()), (409, "TOO_MANY_REQUESTS"));
    cleanup(&app).await;
}

#[tokio::test]
async fn join_calls_are_rate_limited_at_thirty_an_hour() {
    let app = TestApp::spawn().await;
    let (o, j) = (who(&app).await, who(&app).await);
    let (c, _) = seed_club(&app.db, o.id, "private").await;
    for _ in 0..30 {
        let (s, _) = call(&app, &j, post(), &format!("/{c}/join"), None).await;
        assert_eq!(s, 404);
    }
    let (s, v) = call(&app, &j, post(), &format!("/{c}/join"), None).await;
    assert_eq!((s, code_of(&v).as_str()), (429, "RATE_LIMITED"));
    // Code lookups share the same counter.
    let (s, _) = call(&app, &j, Method::GET, "/code/ABCDEFGH", None).await;
    assert_eq!(s, 429);
    cleanup(&app).await;
}

#[tokio::test]
async fn page_shows_rank_history_and_leaves_out_what_must_not_count() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let (id, _) = create(&app, &a, "Public").await;
    call(&app, &b, post(), &format!("/{id}/join"), None).await;
    let club = Uuid::parse_str(&id).unwrap();
    let sim = seed_user(&app.db, "sim").await;
    add_row(&app.db, club, sim, "member").await;

    let record = |scores: [i32; 4], humans: [Option<Uuid>; 4], at: &'static str, void: bool| {
        let db = app.db.clone();
        async move {
            let names = ["A", "B", "Bot", "Bot2"];
            let seats: Vec<Value> = (0..4)
                .map(|i| json!({"seat": i, "user_id": humans[i], "username": names[i], "left_early": false}))
                .collect();
            let players: Vec<Uuid> = humans.iter().flatten().copied().collect();
            let gid: Uuid = sqlx::query_scalar(
                "INSERT INTO games (players, scores, room_id, seats, club_id, created_at, void_reason) \
                 VALUES ($1, $2, $3, $4, $5, $6::timestamptz, $7) RETURNING id",
            )
            .bind(&players)
            .bind(json!(scores))
            .bind(Uuid::new_v4())
            .bind(Value::Array(seats))
            .bind(club)
            .bind(at)
            .bind(void.then_some("test"))
            .fetch_one(&db)
            .await
            .unwrap();
            for (i, u) in humans.iter().enumerate() {
                if let Some(u) = u {
                    let place = 1 + scores.iter().filter(|s| **s > scores[i]).count() as i16;
                    sqlx::query("INSERT INTO game_players VALUES ($1, $2, $3, 1, $4, false)")
                        .bind(gid)
                        .bind(u)
                        .bind(place)
                        .bind(scores[i])
                        .execute(&db)
                        .await
                        .unwrap();
                }
            }
        }
    };
    record([100, 50, 20, 10], [Some(a.id), Some(b.id), None, None], "2030-01-01T10:00:00Z", false).await;
    record([10, 90, 5, 5], [Some(a.id), Some(b.id), None, None], "2030-01-02T10:00:00Z", false).await;
    record([60, 10, 20, 10], [Some(a.id), None, None, None], "2030-01-03T10:00:00Z", false).await; // vs bots
    record([60, 10, 20, 10], [Some(a.id), Some(b.id), None, None], "2030-01-04T10:00:00Z", true).await; // voided

    let (s, p) = call(&app, &b, Method::GET, &format!("/{id}"), None).await;
    assert_eq!(s, 200, "{p}");
    let d = &p["data"];
    let hist = d["history"].as_array().unwrap();
    assert_eq!(hist.len(), 3, "voided game absent");
    assert_eq!(hist[0]["ranked"], false);
    assert_eq!(hist[1]["ranked"], true);
    assert!(hist[1]["finished_at"].as_str().unwrap() > hist[2]["finished_at"].as_str().unwrap());
    assert_eq!(hist[2]["seats"][0]["place"], 1);
    assert_eq!(hist[2]["seats"][1]["place"], 2);
    let rank = d["rank"].as_array().unwrap();
    assert_eq!(rank.len(), 2, "sim account is never ranked, a solo game gives nothing");
    // a: 3 + 2 = 5, b: 2 + 3 = 5; one win each, same games: shared rank 1.
    assert_eq!((rank[0]["points"].as_f64(), rank[0]["games"].as_u64(), rank[0]["rank"].as_u64()), (Some(5.0), Some(2), Some(1)));
    assert_eq!(rank[1]["rank"], 1);
    assert_eq!(d["members"].as_array().unwrap().len(), 3);
    cleanup(&app).await;
}

#[tokio::test]
async fn public_list_is_ordered_by_members_and_hides_private_clubs() {
    let app = TestApp::spawn().await;
    let v = who(&app).await;
    let big_owner = seed_user(&app.db, "big").await;
    let (big, _) = seed_club(&app.db, big_owner, "public").await;
    fill(&app.db, big, 6).await;
    let small_owner = seed_user(&app.db, "small").await;
    let (small, _) = seed_club(&app.db, small_owner, "request").await;
    let priv_owner = seed_user(&app.db, "priv").await;
    let (private, _) = seed_club(&app.db, priv_owner, "private").await;
    let (_, l) = call(&app, &v, Method::GET, "", None).await;
    let list: Vec<String> = l["data"]["public"].as_array().unwrap().iter().map(|c| c["id"].as_str().unwrap().to_string()).collect();
    assert!(list.len() <= 50);
    let pos = |id: Uuid| list.iter().position(|x| *x == id.to_string());
    // The list is capped at 50 and other tests add clubs, so only check relative order when both show.
    if let (Some(b), Some(s)) = (pos(big), pos(small)) {
        assert!(b < s, "most members first");
    }
    assert!(pos(private).is_none());
    cleanup(&app).await;
}

#[tokio::test]
async fn public_list_hides_full_clubs_and_puts_newer_clubs_first_among_equals() {
    let app = TestApp::spawn().await;
    let v = who(&app).await;
    let mut made = Vec::new();
    for age_days in [3, 2, 1] {
        let o = seed_user(&app.db, "ord").await;
        let (c, _) = seed_club(&app.db, o, "public").await;
        fill(&app.db, c, 1).await;
        sqlx::query("UPDATE clubs SET created_at = now() - make_interval(days => $2) WHERE id = $1")
            .bind(c)
            .bind(age_days)
            .execute(&app.db)
            .await
            .unwrap();
        made.push(c); // oldest first
    }
    let fo = seed_user(&app.db, "full").await;
    let (full, _) = seed_club(&app.db, fo, "public").await;
    fill(&app.db, full, 29).await;
    let (_, l) = call(&app, &v, Method::GET, "", None).await;
    let list: Vec<String> = l["data"]["public"].as_array().unwrap().iter().map(|c| c["id"].as_str().unwrap().to_string()).collect();
    assert!(!list.contains(&full.to_string()), "a full club cannot be joined, so it is not listed");
    let pos: Vec<usize> = made.iter().filter_map(|c| list.iter().position(|x| *x == c.to_string())).collect();
    assert_eq!(pos.len(), 3);
    assert!(pos[2] < pos[1] && pos[1] < pos[0], "newest first among equal member counts: {pos:?}");
    cleanup(&app).await;
}

#[tokio::test]
async fn idle_members_rank_after_everyone_who_played() {
    let app = TestApp::spawn().await;
    let (a, b, c) = (who(&app).await, who(&app).await, who(&app).await);
    let (id, _) = create(&app, &a, "Public").await;
    call(&app, &b, post(), &format!("/{id}/join"), None).await;
    call(&app, &c, post(), &format!("/{id}/join"), None).await;
    let club = Uuid::parse_str(&id).unwrap();
    // a 1st, b 4th (0 points, but played); c never played.
    let seats: Vec<Value> = [(Some(a.id), "A"), (None, "x"), (None, "y"), (Some(b.id), "B")]
        .iter()
        .enumerate()
        .map(|(i, (u, n))| json!({"seat": i, "user_id": u, "username": n, "left_early": false}))
        .collect();
    let gid: Uuid = sqlx::query_scalar(
        "INSERT INTO games (players, scores, room_id, seats, club_id) VALUES ($1, '[90,50,40,10]', $2, $3, $4) RETURNING id",
    )
    .bind(vec![a.id, b.id])
    .bind(Uuid::new_v4())
    .bind(Value::Array(seats))
    .bind(club)
    .fetch_one(&app.db)
    .await
    .unwrap();
    for (u, place, score) in [(a.id, 1i16, 90), (b.id, 4i16, 10)] {
        sqlx::query("INSERT INTO game_players VALUES ($1, $2, $3, 1, $4, false)")
            .bind(gid)
            .bind(u)
            .bind(place)
            .bind(score)
            .execute(&app.db)
            .await
            .unwrap();
    }
    let (_, p) = call(&app, &a, Method::GET, &format!("/{id}"), None).await;
    let order: Vec<String> = p["data"]["rank"].as_array().unwrap().iter().map(|r| r["user_id"].as_str().unwrap().to_string()).collect();
    assert_eq!(order, vec![a.id.to_string(), b.id.to_string(), c.id.to_string()]);
    assert_eq!(p["data"]["rank"][2]["rank"], 3);
    cleanup(&app).await;
}

#[tokio::test]
async fn asks_from_deleted_accounts_do_not_fill_the_places() {
    let app = TestApp::spawn().await;
    let o = who(&app).await;
    let (c, _) = seed_club(&app.db, o.id, "request").await;
    let mut ghosts = Vec::new();
    for _ in 0..20 {
        let u = seed_user(&app.db, "ask").await;
        add_row(&app.db, c, u, "asked").await;
        ghosts.push(u);
    }
    sqlx::query("UPDATE users SET deleted_at = now() WHERE id = ANY($1)").bind(&ghosts).execute(&app.db).await.unwrap();
    let q = who(&app).await;
    let (s, v) = call(&app, &q, post(), format!("/{c}/join"), None).await;
    assert_eq!((s, v["data"]["status"].as_str()), (200, Some("Asked")));
    cleanup(&app).await;
}

#[tokio::test]
async fn withdrawing_an_ask_frees_the_place_and_a_decline_stays_quiet() {
    let app = TestApp::spawn().await;
    let (a, p) = (who(&app).await, who(&app).await);
    // Five open asks fill the person's places; withdrawing one frees a place.
    let mut clubs = Vec::new();
    for _ in 0..5 {
        let o = who(&app).await;
        let (c, _) = seed_club(&app.db, o.id, "request").await;
        call(&app, &p, post(), format!("/{c}/join"), None).await;
        clubs.push(c);
    }
    let (extra_owner, _) = (who(&app).await, ());
    let (extra, _) = seed_club(&app.db, extra_owner.id, "request").await;
    let (s, v) = call(&app, &p, post(), format!("/{extra}/join"), None).await;
    assert_eq!((s, code_of(&v).as_str()), (409, "TOO_MANY_REQUESTS"));
    let (s, v) = call(&app, &p, Method::DELETE, format!("/{}/join", clubs[0]), None).await;
    assert_eq!((s, v["data"]["withdrawn"].as_bool()), (200, Some(true)));
    let (s, v) = call(&app, &p, Method::DELETE, format!("/{}/join", clubs[0]), None).await;
    assert_eq!((s, v["data"]["withdrawn"].as_bool()), (200, Some(true)), "idempotent");
    let (s, v) = call(&app, &p, post(), format!("/{extra}/join"), None).await;
    assert_eq!((s, v["data"]["status"].as_str()), (200, Some("Asked")));
    // Unknown club, malformed id and a club never asked: the same reply.
    for id in [Uuid::new_v4().to_string(), "nope".to_string(), extra_owner.id.to_string()] {
        let (s, v) = call(&app, &a, Method::DELETE, format!("/{id}/join"), None).await;
        assert_eq!((s, v["data"]["withdrawn"].as_bool()), (200, Some(true)), "{id}");
    }

    // A decline stays quiet: withdraw + ask again never reaches the owner.
    let (id, _) = create(&app, &a, "Request").await;
    let club = Uuid::parse_str(&id).unwrap();
    let d = who(&app).await;
    call(&app, &d, post(), format!("/{id}/join"), None).await;
    call(&app, &a, post(), format!("/{id}/members/{}", d.id), Some(json!({"action": "decline"}))).await;
    let since = |app: &TestApp| {
        let db = app.db.clone();
        let uid = d.id;
        async move {
            sqlx::query_as::<_, (String, chrono::DateTime<chrono::Utc>)>(
                "SELECT status, since FROM club_members WHERE club_id = $1 AND user_id = $2",
            )
            .bind(club)
            .bind(uid)
            .fetch_one(&db)
            .await
            .unwrap()
        }
    };
    let (st0, since0) = since(&app).await;
    assert_eq!(st0, "declined");
    // Declined looks like Asked to the asker.
    let (_, l) = call(&app, &d, Method::GET, "", None).await;
    assert_eq!(in_public(&l, &id).unwrap()["mine"], "Asked");
    let (s, _) = call(&app, &d, Method::DELETE, format!("/{id}/join"), None).await;
    assert_eq!(s, 200);
    assert_eq!(since(&app).await.0, "withdrawn");
    // After withdrawing it shows no relation, and does not count as pending.
    let (_, l) = call(&app, &d, Method::GET, "", None).await;
    assert_eq!(in_public(&l, &id).unwrap()["mine"], Value::Null);
    let pending: i64 = sqlx::query_scalar("SELECT count(*) FROM club_members WHERE user_id = $1 AND status IN ('asked','declined')")
        .bind(d.id)
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(pending, 0);
    // Asking again looks the same to the asker, and puts the decline back with the same date.
    let (s, v) = call(&app, &d, post(), format!("/{id}/join"), None).await;
    assert_eq!((s, v["data"]["status"].as_str()), (200, Some("Asked")));
    assert_eq!(since(&app).await, (st0, since0));
    let (_, page) = call(&app, &a, Method::GET, format!("/{id}"), None).await;
    assert!(page["data"]["requests"].as_array().unwrap().is_empty(), "the owner never sees it again");
    cleanup(&app).await;
}

#[tokio::test]
async fn a_withdrawn_re_ask_hits_the_same_limits_as_a_fresh_ask() {
    let app = TestApp::spawn().await;
    let o = who(&app).await;
    let (c, _) = seed_club(&app.db, o.id, "request").await;
    let (d, e) = (who(&app).await, who(&app).await);
    add_row(&app.db, c, d.id, "declined").await;
    call(&app, &d, Method::DELETE, format!("/{c}/join"), None).await;
    fill(&app.db, c, 29).await; // 30 live members: full
    let (s1, v1) = call(&app, &d, post(), format!("/{c}/join"), None).await;
    let (s2, v2) = call(&app, &e, post(), format!("/{c}/join"), None).await;
    assert_eq!((s1, code_of(&v1).as_str()), (409, "CLUB_FULL"), "{v1}");
    assert_eq!((s2, code_of(&v2).as_str()), (409, "CLUB_FULL"));
    let st: String = sqlx::query_scalar("SELECT status FROM club_members WHERE club_id = $1 AND user_id = $2")
        .bind(c)
        .bind(d.id)
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(st, "withdrawn", "a refused re-ask changes nothing");
    cleanup(&app).await;
}

#[tokio::test]
async fn the_public_list_keeps_a_filled_club_where_i_have_a_pending_ask() {
    let app = TestApp::spawn().await;
    let o = who(&app).await;
    let (c, _) = seed_club(&app.db, o.id, "request").await;
    let (d, e) = (who(&app).await, who(&app).await);
    call(&app, &d, post(), format!("/{c}/join"), None).await;
    fill(&app.db, c, 29).await; // the club fills up after the ask
    let (_, l) = call(&app, &d, Method::GET, "", None).await;
    assert_eq!(in_public(&l, &c.to_string()).unwrap()["mine"], "Asked", "so it can still be withdrawn");
    let (_, l) = call(&app, &e, Method::GET, "", None).await;
    assert!(in_public(&l, &c.to_string()).is_none(), "others do not see a full club");
    let (s, _) = call(&app, &d, Method::DELETE, format!("/{c}/join"), None).await;
    assert_eq!(s, 200);
    let (_, l) = call(&app, &d, Method::GET, "", None).await;
    assert!(in_public(&l, &c.to_string()).is_none());
    cleanup(&app).await;
}
