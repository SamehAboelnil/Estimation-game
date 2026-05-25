//! Integration tests for POST /api/rooms/join-by-code (code-only, no room ID in URL).

use axum::{body::Body, http::{Request, StatusCode}};
use serde_json::{json, Value};
use tower::ServiceExt;
use uuid::Uuid;

fn test_state() -> server::state::AppState {
    use std::collections::HashMap;
    use std::sync::Arc;
    use tokio::sync::RwLock;

    let cfg = server::config::Config {
        database_url: "postgres://test:test@localhost/test_estimation".into(),
        redis_url: "redis://127.0.0.1/".into(),
        jwt_secret: "test-secret-32-bytes-xxxxxxxxxxx".into(),
        jwt_expiry_seconds: 900,
        refresh_token_expiry_days: 30,
        revenuecat_api_key: String::new(),
        fcm_server_key: String::new(),
        port: 0,
    };

    let pool = sqlx::postgres::PgPoolOptions::new()
        .max_connections(1)
        .connect_lazy(&cfg.database_url)
        .expect("Failed to build test pool");
    let redis = redis::Client::open(cfg.redis_url.as_str()).expect("Invalid Redis URL");

    server::state::AppState {
        pool,
        redis,
        rooms: Arc::new(RwLock::new(HashMap::new())),
        cfg,
    }
}

fn app(state: server::state::AppState) -> axum::Router {
    server::create_app(state)
}

async fn post_json(app: &axum::Router, path: &str, body: Value) -> (StatusCode, Value) {
    let req = Request::builder()
        .method("POST")
        .uri(path)
        .header("content-type", "application/json")
        .body(Body::from(serde_json::to_string(&body).unwrap()))
        .unwrap();
    let res = app.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, json)
}

// ── 1. valid invite code joins the room ───────────────────────────────────────

#[tokio::test]
async fn valid_code_joins_room() {
    let state = test_state();
    let app = app(state.clone());

    let (_, create_res) = post_json(&app, "/api/rooms", json!({
        "is_private": true, "username": "Host"
    })).await;
    let invite_code = create_res["data"]["invite_code"].as_str().unwrap();

    let (status, body) = post_json(
        &app,
        "/api/rooms/join-by-code",
        json!({ "invite_code": invite_code, "username": "Alice" }),
    ).await;

    assert_eq!(status, StatusCode::OK);
    assert!(body["data"]["room_id"].is_string());
    assert!(body["data"]["slot"].is_number());
}

// ── 2. unknown invite code returns 400 ────────────────────────────────────────

#[tokio::test]
async fn invalid_code_returns_400() {
    let state = test_state();
    let app = app(state.clone());

    let (status, _) = post_json(
        &app,
        "/api/rooms/join-by-code",
        json!({ "invite_code": "BAD-000", "username": "Alice" }),
    ).await;

    assert_eq!(status, StatusCode::BAD_REQUEST);
}

// ── 3. full room (4 players) returns 400 ─────────────────────────────────────

#[tokio::test]
async fn full_room_returns_400() {
    let state = test_state();
    let app = app(state.clone());

    let (_, create_res) = post_json(&app, "/api/rooms", json!({
        "is_private": true, "username": "Host"
    })).await;
    let invite_code = create_res["data"]["invite_code"].as_str().unwrap().to_string();

    // Fill remaining 3 slots.
    for i in 0..3usize {
        post_json(
            &app,
            "/api/rooms/join-by-code",
            json!({ "invite_code": &invite_code, "username": format!("Player{i}") }),
        ).await;
    }

    // 5th join attempt should fail.
    let (status, _) = post_json(
        &app,
        "/api/rooms/join-by-code",
        json!({ "invite_code": &invite_code, "username": "Extra" }),
    ).await;

    assert_eq!(status, StatusCode::BAD_REQUEST);
}

// ── 4. game already started returns 400 ──────────────────────────────────────

#[tokio::test]
async fn started_game_returns_400() {
    let state = test_state();
    let app = app(state.clone());

    let (_, create_res) = post_json(&app, "/api/rooms", json!({
        "is_private": true, "username": "Host"
    })).await;
    let room_id_str = create_res["data"]["room_id"].as_str().unwrap().to_string();
    let invite_code = create_res["data"]["invite_code"].as_str().unwrap().to_string();
    let room_id: uuid::Uuid = room_id_str.parse().unwrap();

    // Forcibly mark the room as in-progress.
    {
        use server::ws::room::RoomStatus;
        let mut rooms = state.rooms.write().await;
        if let Some(room) = rooms.get_mut(&room_id) {
            room.status = RoomStatus::InProgress;
        }
    }

    let (status, _) = post_json(
        &app,
        "/api/rooms/join-by-code",
        json!({ "invite_code": &invite_code, "username": "LateJoiner" }),
    ).await;

    assert_eq!(status, StatusCode::BAD_REQUEST);
}

// ── 5. first joiner occupies slot 1 ──────────────────────────────────────────

#[tokio::test]
async fn joiner_occupies_slot_1() {
    let state = test_state();
    let app = app(state.clone());

    let (_, create_res) = post_json(&app, "/api/rooms", json!({
        "is_private": true, "username": "Host"
    })).await;
    let invite_code = create_res["data"]["invite_code"].as_str().unwrap();

    let (status, body) = post_json(
        &app,
        "/api/rooms/join-by-code",
        json!({ "invite_code": invite_code, "username": "Bob" }),
    ).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["slot"].as_u64().unwrap(), 1);
}

// ── 6. invite code is echoed back in response ─────────────────────────────────

#[tokio::test]
async fn code_is_returned_in_response() {
    let state = test_state();
    let app = app(state.clone());

    let (_, create_res) = post_json(&app, "/api/rooms", json!({
        "is_private": true, "username": "Host"
    })).await;
    let invite_code = create_res["data"]["invite_code"].as_str().unwrap().to_string();

    let (status, body) = post_json(
        &app,
        "/api/rooms/join-by-code",
        json!({ "invite_code": &invite_code, "username": "Carol" }),
    ).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["invite_code"].as_str().unwrap(), invite_code);
}

// ── 7. returned room_id matches the created room ──────────────────────────────

#[tokio::test]
async fn returned_room_id_matches_created_room() {
    let state = test_state();
    let app = app(state.clone());

    let (_, create_res) = post_json(&app, "/api/rooms", json!({
        "is_private": true, "username": "Host", "user_id": Uuid::new_v4()
    })).await;
    let created_room_id = create_res["data"]["room_id"].as_str().unwrap().to_string();
    let invite_code = create_res["data"]["invite_code"].as_str().unwrap().to_string();

    let (status, body) = post_json(
        &app,
        "/api/rooms/join-by-code",
        json!({ "invite_code": &invite_code, "username": "Dave" }),
    ).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["room_id"].as_str().unwrap(), created_room_id);
}
