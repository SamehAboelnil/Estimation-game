//! ADMIN1 A2: suspension closes every door (REST, sign-in, OAuth, refresh, WebSocket) and ends live sessions.
//! The suspend itself is a direct SQL update here; the staff API that does it arrives in A4.
mod helpers;

use futures_util::StreamExt;
use helpers::*;
use reqwest::Method;
use serde_json::{json, Value};
use std::time::Duration;
use tokio_tungstenite::tungstenite::Message;
use uuid::Uuid;

async fn suspend(app: &TestApp, id: &str) {
    sqlx::query("UPDATE users SET suspended_at = now() WHERE id = $1::uuid").bind(id).execute(&app.db).await.expect("suspend");
}

async fn lift(app: &TestApp, id: &str) {
    sqlx::query("UPDATE users SET suspended_at = NULL WHERE id = $1::uuid").bind(id).execute(&app.db).await.expect("lift");
}

async fn post(app: &TestApp, path: &str, body: Value) -> (u16, Value) {
    let res = app.http.post(format!("{}{path}", app.address)).json(&body).send().await.expect("request");
    (res.status().as_u16(), res.json().await.unwrap_or(Value::Null))
}

/// Registers an account and returns (id, access token, refresh token, email).
async fn account(app: &TestApp, name: &str) -> (String, String, String, String) {
    let suffix = &Uuid::new_v4().to_string()[..8];
    let email = format!("{name}_{suffix}@test.example");
    let (s, b) = post(app, "/auth/register", json!({"username": format!("{name}_{suffix}"), "email": email, "password": "Password123!"})).await;
    assert_eq!(s, 200, "{b}");
    let id: Uuid = sqlx::query_scalar("SELECT id FROM users WHERE email = $1").bind(&email).fetch_one(&app.db).await.expect("id");
    let t = &b["data"]["tokens"];
    (id.to_string(), t["access_token"].as_str().expect("at").into(), t["refresh_token"].as_str().expect("rt").into(), email)
}

async fn close_code(ws: &mut WsStream) -> Option<u16> {
    while let Ok(Some(frame)) = tokio::time::timeout(Duration::from_secs(3), ws.next()).await {
        if let Ok(Message::Close(f)) = frame {
            return f.map(|f| u16::from(f.code));
        }
    }
    None
}

#[tokio::test]
async fn a_token_issued_before_the_suspension_fails_the_next_rest_call_and_works_after_a_lift() {
    let app = TestApp::spawn().await;
    let (id, tok, ..) = account(&app, "sus_rest").await;
    assert_eq!(api(&app, Method::GET, "/auth/me", &tok, None).await.0, 200);
    suspend(&app, &id).await;
    let (s, b) = api(&app, Method::GET, "/auth/me", &tok, None).await;
    assert_eq!((s, b["error"]["code"].as_str()), (403, Some("ACCOUNT_SUSPENDED")), "{b}");
    assert_eq!(api(&app, Method::GET, "/api/rooms", &tok, None).await.0, 403);
    lift(&app, &id).await;
    assert_eq!(api(&app, Method::GET, "/auth/me", &tok, None).await.0, 200);
}

#[tokio::test]
async fn a_deleted_account_with_a_live_token_gets_401() {
    let app = TestApp::spawn().await;
    let (id, tok, ..) = account(&app, "sus_del").await;
    sqlx::query("UPDATE users SET deleted_at = now() WHERE id = $1::uuid").bind(&id).execute(&app.db).await.expect("delete");
    assert_eq!(api(&app, Method::GET, "/auth/me", &tok, None).await.0, 401);
}

#[tokio::test]
async fn sign_in_is_refused_with_the_right_password_only_and_a_wrong_one_reveals_nothing() {
    let app = TestApp::spawn().await;
    let (id, _, _, email) = account(&app, "sus_login").await;
    suspend(&app, &id).await;
    let (s, b) = post(&app, "/auth/login", json!({"email": email, "password": "Password123!"})).await;
    assert_eq!((s, b["error"]["code"].as_str()), (403, Some("ACCOUNT_SUSPENDED")), "{b}");
    let (s, b) = post(&app, "/auth/login", json!({"email": email, "password": "wrong-password"})).await;
    assert_eq!((s, b["error"]["code"].as_str()), (401, Some("UNAUTHORIZED")), "{b}");
    lift(&app, &id).await;
    assert_eq!(post(&app, "/auth/login", json!({"email": email, "password": "Password123!"})).await.0, 200);
}

#[tokio::test]
async fn oauth_sign_in_is_refused_for_a_suspended_account() {
    let app = TestApp::spawn().await;
    let sub = format!("sus-{}", Uuid::new_v4());
    let body = || json!({"provider": "google", "id_token": GoogleToken::valid(&sub).sign(), "nickname": format!("sus_{}", &Uuid::new_v4().to_string()[..8])});
    let (s, b) = post(&app, "/auth/oauth", body()).await;
    assert_eq!(s, 200, "{b}");
    let id = b["data"]["user"]["id"].as_str().expect("id").to_string();
    suspend(&app, &id).await;
    let (s, b) = post(&app, "/auth/oauth", body()).await;
    assert_eq!((s, b["error"]["code"].as_str()), (403, Some("ACCOUNT_SUSPENDED")), "{b}");
    lift(&app, &id).await;
    assert_eq!(post(&app, "/auth/oauth", body()).await.0, 200);
}

#[tokio::test]
async fn a_suspended_refresh_is_refused_and_its_chain_stays_gone_after_a_lift() {
    let app = TestApp::spawn().await;
    let (id, _, rt, _) = account(&app, "sus_refresh").await;
    // One good rotation first, so the chain has a link: rt -> next:rt2, rt2 live.
    let (s, b) = post(&app, "/auth/refresh", json!({"refresh_token": rt})).await;
    assert_eq!(s, 200, "{b}");
    let rt2 = b["data"]["refresh_token"].as_str().expect("rt2").to_string();
    suspend(&app, &id).await;
    let (s, b) = post(&app, "/auth/refresh", json!({"refresh_token": rt})).await;
    assert_eq!((s, b["error"]["code"].as_str()), (403, Some("ACCOUNT_SUSPENDED")), "{b}");
    lift(&app, &id).await;
    for t in [&rt, &rt2] {
        assert_eq!(post(&app, "/auth/refresh", json!({"refresh_token": t})).await.0, 401, "chain must be gone");
    }
}

#[tokio::test]
async fn the_websocket_door_is_closed_to_a_suspended_account() {
    let app = TestApp::spawn().await;
    let (id, tok, ..) = account(&app, "sus_wsdoor").await;
    let (_, created) = create_room(&app, &tok, json!({})).await;
    let room_id = created["data"]["room_id"].as_str().expect("room").to_string();
    suspend(&app, &id).await;
    let res = app.http.get(format!("{}/ws?token={tok}&room_id={room_id}", app.address)).send().await.expect("get");
    assert_eq!(res.status().as_u16(), 403);
}

#[tokio::test]
async fn a_live_socket_is_closed_with_4003_and_the_waiting_seat_is_freed() {
    let app = TestApp::spawn_with(helpers_timings()).await;
    let (id, tok, ..) = account(&app, "sus_live").await;
    let (_, other, ..) = account(&app, "sus_other").await;
    let (_, created) = create_room(&app, &tok, json!({})).await;
    let room_id: Uuid = created["data"]["room_id"].as_str().expect("room").parse().expect("uuid");
    join_room(&app, &other, &room_id.to_string()).await;
    let mut ws = connect_ws(&app.ws_address, &tok, room_id).await;
    let _ = tokio::time::timeout(Duration::from_millis(300), ws.next()).await;
    suspend(&app, &id).await;
    server::auth::end_sessions(&app.state, id.parse().expect("uuid")).await;
    assert_eq!(close_code(&mut ws).await, Some(4003));
    tokio::time::sleep(Duration::from_millis(100)).await;
    let (_, room) = get_room(&app, &other, &room_id.to_string()).await;
    let held = room.to_string().contains(&id);
    assert!(!held, "the suspended player must not hold a seat: {room}");
}

fn helpers_timings() -> server::room::RoomTimings {
    server::room::RoomTimings { bot_fill: Duration::from_secs(3600), ..server::room::RoomTimings::instant() }
}
