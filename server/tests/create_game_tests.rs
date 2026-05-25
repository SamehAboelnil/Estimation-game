/// Integration tests for the Create New Game flow — Layer 1: Backend API.
///
/// All tests use `tower::ServiceExt::oneshot` against an in-memory AppState.
/// No real DB or Redis connections are required — room state is entirely in-memory.
///
/// Tests that depend on features not yet implemented are marked `#[ignore]`
/// with a comment explaining what needs to be built first.
use axum::{body::Body, http::Request, http::StatusCode};
use serde_json::Value;
use tower::ServiceExt;

// ── Shared test helpers ───────────────────────────────────────────────────────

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

async fn delete_json(app: &axum::Router, path: &str, body: Value) -> (StatusCode, Value) {
    let req = Request::builder()
        .method("DELETE")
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

async fn get_json(app: &axum::Router, path: &str) -> (StatusCode, Value) {
    let req = Request::builder()
        .method("GET")
        .uri(path)
        .body(Body::empty())
        .unwrap();
    let res = app.clone().oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = axum::body::to_bytes(res.into_body(), usize::MAX).await.unwrap();
    let json: Value = serde_json::from_slice(&bytes).unwrap_or(Value::Null);
    (status, json)
}

// ── 1. Basic public room creation ─────────────────────────────────────────────

#[tokio::test]
async fn create_public_room_returns_200_with_room_id() {
    let state = test_state();
    let app = app(state);

    let (status, body) = post_json(&app, "/api/rooms", serde_json::json!({
        "is_private": false,
        "turn_seconds": 10,
        "username": "Host"
    })).await;

    assert_eq!(status, StatusCode::OK);
    assert!(body["data"]["room_id"].is_string(), "room_id must be a UUID string");
    assert_eq!(body["data"]["is_private"], false);
    assert_eq!(body["data"]["turn_seconds"], 10);
    assert_eq!(body["data"]["status"], "Waiting");
    assert_eq!(body["data"]["slot"], 0, "creator always occupies slot 0");
    assert!(body["error"].is_null());
}

// ── 2. Private room creation returns invite code ──────────────────────────────

#[tokio::test]
async fn create_private_room_returns_invite_code() {
    let state = test_state();
    let app = app(state);

    let (status, body) = post_json(&app, "/api/rooms", serde_json::json!({
        "is_private": true,
        "turn_seconds": 10,
        "username": "Host"
    })).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["is_private"], true);
    let code = body["data"]["invite_code"].as_str()
        .expect("private room must have invite_code string");
    // Format: XXX-XXX (7 chars)
    assert_eq!(code.len(), 7, "invite_code must be 7 chars (XXX-XXX): {code}");
    assert_eq!(&code[3..4], "-", "dash expected at position 3: {code}");
    assert!(
        code[..3].chars().all(|c| c.is_ascii_alphanumeric() && (c.is_uppercase() || c.is_ascii_digit())),
        "first half must be uppercase alphanumeric: {code}"
    );
    assert!(
        code[4..].chars().all(|c| c.is_ascii_alphanumeric() && (c.is_uppercase() || c.is_ascii_digit())),
        "second half must be uppercase alphanumeric: {code}"
    );
}

// ── 3. Public room has no invite code (current behaviour) ─────────────────────

#[tokio::test]
async fn create_public_room_has_null_invite_code() {
    let state = test_state();
    let app = app(state);

    let (status, body) = post_json(&app, "/api/rooms", serde_json::json!({
        "is_private": false,
        "username": "Host"
    })).await;

    assert_eq!(status, StatusCode::OK);
    assert!(body["data"]["invite_code"].is_null(),
        "public room must not expose invite_code; got: {}", body["data"]["invite_code"]);
}

// ── 4. turn_seconds default is 10 when omitted ────────────────────────────────

#[tokio::test]
async fn create_room_default_turn_seconds_is_10() {
    let state = test_state();
    let app = app(state);

    let (status, body) = post_json(&app, "/api/rooms", serde_json::json!({
        "is_private": false,
        "username": "Host"
        // turn_seconds intentionally omitted
    })).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["turn_seconds"], 10, "default turn_seconds must be 10");
}

// ── 5. All valid turn_seconds values are accepted ─────────────────────────────

#[tokio::test]
async fn create_room_accepts_all_valid_turn_seconds() {
    for seconds in [5u64, 10, 15, 30] {
        let state = test_state();
        let app = app(state);

        let (status, body) = post_json(&app, "/api/rooms", serde_json::json!({
            "is_private": false,
            "turn_seconds": seconds,
            "username": "Host"
        })).await;

        assert_eq!(status, StatusCode::OK,
            "turn_seconds={seconds} should be accepted, got {status}: {body}");
        assert_eq!(body["data"]["turn_seconds"], seconds,
            "turn_seconds={seconds} must be echoed in response");
    }
}

// ── 6. turn_seconds is persisted and readable via GET /rooms/:id ──────────────

#[tokio::test]
async fn create_room_turn_seconds_persisted_in_get() {
    let state = test_state();
    let app = app(state.clone());
    let get_app = server::create_app(state);

    let (_, create_body) = post_json(&app, "/api/rooms", serde_json::json!({
        "is_private": false,
        "turn_seconds": 30,
        "username": "Host"
    })).await;
    let room_id = create_body["data"]["room_id"].as_str().unwrap();

    let (status, get_body) = get_json(&get_app, &format!("/api/rooms/{room_id}")).await;
    assert_eq!(status, StatusCode::OK);
    assert_eq!(get_body["data"]["turn_seconds"], 30,
        "turn_seconds must survive a round-trip through GET /rooms/:id");
}

// ── 7. Creator occupies slot 0 immediately after creation ────────────────────

#[tokio::test]
async fn create_room_creator_occupies_slot_0() {
    let state = test_state();
    let app = app(state);

    let (status, body) = post_json(&app, "/api/rooms", serde_json::json!({
        "is_private": false,
        "turn_seconds": 10,
        "username": "HostPlayer"
    })).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(body["data"]["slot"], 0, "creator must always be placed in slot 0");
}

// ── 8. Public room appears in quick-join pool ─────────────────────────────────

#[tokio::test]
async fn create_public_room_appears_in_quick_join_pool() {
    let state = test_state();
    let app = app(state.clone());
    let join_app = server::create_app(state);

    let (_, create_body) = post_json(&app, "/api/rooms", serde_json::json!({
        "is_private": false,
        "turn_seconds": 10,
        "username": "Creator"
    })).await;
    let created_room_id = create_body["data"]["room_id"].as_str().unwrap().to_string();

    let (status, join_body) = post_json(&join_app, "/api/rooms/quick-join", serde_json::json!({
        "username": "Joiner",
        "user_id": uuid::Uuid::new_v4()
    })).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(
        join_body["data"]["room_id"].as_str().unwrap(),
        created_room_id,
        "quick-join must land in the existing public room"
    );
    assert_eq!(join_body["data"]["slot"], 1, "slot 0 is taken by creator, joiner gets slot 1");
}

// ── 9. Private room does NOT appear in quick-join pool ────────────────────────

#[tokio::test]
async fn create_private_room_not_in_quick_join_pool() {
    let state = test_state();
    let app = app(state.clone());
    let join_app = server::create_app(state);

    let (_, create_body) = post_json(&app, "/api/rooms", serde_json::json!({
        "is_private": true,
        "turn_seconds": 10,
        "username": "Creator"
    })).await;
    let private_room_id = create_body["data"]["room_id"].as_str().unwrap().to_string();

    let (status, join_body) = post_json(&join_app, "/api/rooms/quick-join", serde_json::json!({
        "username": "Stranger",
        "user_id": uuid::Uuid::new_v4()
    })).await;

    assert_eq!(status, StatusCode::OK);
    assert_ne!(
        join_body["data"]["room_id"].as_str().unwrap(),
        private_room_id,
        "quick-join must never land in a private room"
    );
}

// ── 10. Room visible via GET /rooms/:id right after creation ──────────────────

#[tokio::test]
async fn created_room_visible_via_get_room() {
    let state = test_state();
    let app = app(state.clone());
    let get_app = server::create_app(state);

    let (_, create_body) = post_json(&app, "/api/rooms", serde_json::json!({
        "is_private": false,
        "turn_seconds": 15,
        "username": "Host"
    })).await;
    let room_id = create_body["data"]["room_id"].as_str().unwrap();

    let (status, get_body) = get_json(&get_app, &format!("/api/rooms/{room_id}")).await;
    assert_eq!(status, StatusCode::OK, "GET /rooms/:id must return 200 for a newly created room");
    // GET /rooms/:id returns RoomSummary which uses `id` field (not `room_id`)
    assert_eq!(get_body["data"]["id"].as_str().unwrap(), room_id);
    assert_eq!(get_body["data"]["status"], "Waiting");
    assert_eq!(get_body["data"]["player_count"], 1, "creator fills slot 0 → player_count is 1");
}

// ── 11. Creator leaving waiting room frees the slot ──────────────────────────

#[tokio::test]
async fn creator_leaves_waiting_room_slot_freed() {
    use uuid::Uuid;

    let state = test_state();
    let app = app(state.clone());
    let delete_app = server::create_app(state.clone());
    let get_app = server::create_app(state);

    // Create the room — creator_id is internal (server picks a random UUID),
    // but we can observe the slot count via GET.
    let creator_id = Uuid::new_v4();

    // Use quick-join so we can pass the user_id for the leave call.
    let (_, join_body) = post_json(&app, "/api/rooms/quick-join", serde_json::json!({
        "username": "Creator",
        "user_id": creator_id
    })).await;
    let room_id = join_body["data"]["room_id"].as_str().unwrap().to_string();

    // Creator leaves.
    let (status, leave_body) = delete_json(
        &delete_app,
        &format!("/api/rooms/{room_id}/leave"),
        serde_json::json!({ "username": "Creator", "user_id": creator_id }),
    ).await;

    assert_eq!(status, StatusCode::OK);
    assert_eq!(leave_body["data"]["left"], true);

    // Room should now have 0 human players.
    let (get_status, get_body) = get_json(&get_app, &format!("/api/rooms/{room_id}")).await;
    assert_eq!(get_status, StatusCode::OK);
    assert_eq!(get_body["data"]["player_count"], 0,
        "slot must be freed after creator leaves waiting room");
}

// ── 12. Multiple rooms: each has a unique room_id ────────────────────────────

#[tokio::test]
async fn multiple_rooms_have_unique_ids() {
    let state = test_state();
    let mut ids = std::collections::HashSet::new();

    for i in 0..10 {
        let app = server::create_app(state.clone());
        let (status, body) = post_json(&app, "/api/rooms", serde_json::json!({
            "is_private": i % 2 == 0,
            "turn_seconds": 10,
            "username": format!("Host{i}")
        })).await;
        assert_eq!(status, StatusCode::OK);
        let id = body["data"]["room_id"].as_str().unwrap().to_string();
        assert!(ids.insert(id), "room_id must be unique across all rooms");
    }
}

// ── 13. Invite codes across multiple private rooms are unique ─────────────────

#[tokio::test]
async fn private_rooms_have_unique_invite_codes() {
    let state = test_state();
    let mut codes = std::collections::HashSet::new();

    for i in 0..20 {
        let app = server::create_app(state.clone());
        let (_, body) = post_json(&app, "/api/rooms", serde_json::json!({
            "is_private": true,
            "turn_seconds": 10,
            "username": format!("Host{i}")
        })).await;
        let code = body["data"]["invite_code"].as_str().unwrap().to_string();
        assert!(codes.insert(code.clone()), "invite_code {code} appeared more than once");
    }
}

// ── 14. GET /rooms only lists public waiting rooms ───────────────────────────

#[tokio::test]
async fn list_rooms_excludes_private_rooms() {
    let state = test_state();
    let pub_app = server::create_app(state.clone());
    let priv_app = server::create_app(state.clone());
    let list_app = server::create_app(state);

    post_json(&pub_app, "/api/rooms", serde_json::json!({
        "is_private": false,
        "username": "PublicHost"
    })).await;

    let (_, private_body) = post_json(&priv_app, "/api/rooms", serde_json::json!({
        "is_private": true,
        "username": "PrivateHost"
    })).await;
    let private_id = private_body["data"]["room_id"].as_str().unwrap().to_string();

    let (status, list_body) = get_json(&list_app, "/api/rooms").await;
    assert_eq!(status, StatusCode::OK);

    let rooms: Vec<Value> = serde_json::from_value(list_body["data"].clone()).unwrap();
    let has_private = rooms.iter().any(|r| r["id"].as_str() == Some(&private_id));
    assert!(!has_private, "GET /rooms must not return private rooms");
}

// ── 15. Requires auth — TODO: implement auth middleware on POST /rooms ─────────

#[tokio::test]
#[ignore = "POST /rooms does not yet require JWT auth; implement auth middleware first"]
async fn create_room_requires_auth() {
    let state = test_state();
    let app = app(state);

    // Request with no Authorization header must be rejected.
    let (status, _) = post_json(&app, "/api/rooms", serde_json::json!({
        "is_private": false,
        "turn_seconds": 10
    })).await;

    assert_eq!(status, StatusCode::UNAUTHORIZED);
}

// ── 16. Invalid turn_seconds rejected — TODO: add validation ─────────────────

#[tokio::test]
#[ignore = "Server does not yet validate turn_seconds; add check for values outside [5,10,15,30]"]
async fn create_room_rejects_invalid_turn_seconds() {
    for bad in [0u64, 7, 60, 999] {
        let state = test_state();
        let app = app(state);

        let (status, body) = post_json(&app, "/api/rooms", serde_json::json!({
            "is_private": false,
            "turn_seconds": bad,
            "username": "Host"
        })).await;

        assert_eq!(status, StatusCode::BAD_REQUEST,
            "turn_seconds={bad} should be rejected, got {status}: {body}");
    }
}

// ── 17. Always generate invite code — TODO: generate for public rooms too ─────

#[tokio::test]
#[ignore = "Server currently only generates invite_code for private rooms; spec requires always-generate"]
async fn public_room_also_gets_invite_code() {
    let state = test_state();
    let app = app(state);

    let (status, body) = post_json(&app, "/api/rooms", serde_json::json!({
        "is_private": false,
        "turn_seconds": 10,
        "username": "Host"
    })).await;

    assert_eq!(status, StatusCode::OK);
    assert!(body["data"]["invite_code"].is_string(),
        "invite_code must always be generated regardless of visibility");
}
