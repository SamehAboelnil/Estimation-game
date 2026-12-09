// Shared test infrastructure for all integration tests.
// Compiled as its own test binary by Cargo (zero test functions) and also
// included as a module by the other test files via `mod helpers;`.
#![allow(dead_code)]

use std::{collections::HashMap, sync::Arc, time::Duration};

use futures_util::{SinkExt, StreamExt};
use reqwest::Client;
use serde_json::{json, Value};
use sqlx::PgPool;
use tokio::net::TcpListener;
use tokio::sync::RwLock;
use tokio_tungstenite::{
    connect_async, tungstenite::Message, MaybeTlsStream, WebSocketStream,
};
use uuid::Uuid;

use server::{config::Config, create_app, state::AppState};
use sqlx::Row;

// ── Constants ─────────────────────────────────────────────────────────────────

pub const TEST_JWT_SECRET: &str = "test_secret_32_bytes_padding_xxxx";
/// Legacy fallback DB URL, used only when neither the process env nor
/// `server/.env` provides `DATABASE_URL`.
pub const TEST_DB_URL: &str = "postgres://Sameh@localhost/estimation";
/// Fallback Redis URL.
pub const TEST_REDIS_URL: &str = "redis://127.0.0.1";

fn load_server_env() {
    // dotenvy never overrides variables that are already set, so CI env wins.
    dotenvy::from_path(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(".env")).ok();
}

/// DB URL for tests: process env, then server/.env, then the legacy constant.
pub fn test_database_url() -> String {
    load_server_env();
    std::env::var("DATABASE_URL").unwrap_or_else(|_| TEST_DB_URL.to_string())
}

/// Redis URL for tests: process env REDIS_URL, then server/.env, then "redis://127.0.0.1".
pub fn test_redis_url() -> String {
    load_server_env();
    std::env::var("REDIS_URL").unwrap_or_else(|_| TEST_REDIS_URL.to_string())
}

/// Connects to the test DB and applies `sqlx::migrate!("./migrations")` (idempotent).
pub async fn test_pool() -> PgPool {
    let pool = PgPool::connect(&test_database_url())
        .await
        .expect("DB connect failed; check DATABASE_URL (process env or server/.env)");
    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .expect("migrations failed");
    pool
}

// ── Type alias ────────────────────────────────────────────────────────────────

pub type WsStream = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;

// ── TestApp ───────────────────────────────────────────────────────────────────

/// A running Axum server bound to a random OS-assigned port.
pub struct TestApp {
    /// e.g. `http://127.0.0.1:54321`
    pub address: String,
    /// e.g. `ws://127.0.0.1:54321`
    pub ws_address: String,
    /// Pool connected to the test database (for assertions).
    pub db: PgPool,
    /// Pre-built HTTP client for REST calls.
    pub http: Client,
}

impl TestApp {
    /// Spins up the full Axum server on a random port.
    /// Requires PostgreSQL (`estimation` DB) and Redis to be running.
    pub async fn spawn() -> Self {
        let db = test_pool().await;

        let redis_url = test_redis_url();
        let redis = redis::Client::open(redis_url.as_str()).expect("Invalid Redis URL");

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();

        let state = AppState {
            pool: db.clone(),
            redis,
            rooms: Arc::new(RwLock::new(HashMap::new())),
            cfg: Config {
                database_url: test_database_url(),
                redis_url,
                jwt_secret: TEST_JWT_SECRET.into(),
                jwt_expiry_seconds: 3600,
                refresh_token_expiry_days: 30,
                revenuecat_api_key: String::new(),
                fcm_server_key: String::new(),
                port,
            },
        };

        tokio::spawn(async move {
            axum::serve(listener, create_app(state).into_make_service())
                .await
                .unwrap();
        });

        // Give the server a moment to bind.
        tokio::time::sleep(Duration::from_millis(10)).await;

        TestApp {
            address: format!("http://127.0.0.1:{port}"),
            ws_address: format!("ws://127.0.0.1:{port}"),
            db,
            http: Client::new(),
        }
    }
}

// ── Auth helpers ──────────────────────────────────────────────────────────────

/// Registers a fresh user (suffix keeps username/email unique across parallel
/// test runs) and returns `(user_id, access_token)`.
pub async fn register_user(app: &TestApp, base_name: &str) -> (String, String) {
    let suffix = &Uuid::new_v4().to_string()[..8];
    let username = format!("{base_name}_{suffix}");
    let email = format!("{username}@test.example");

    let res = app
        .http
        .post(format!("{}/auth/register", app.address))
        .json(&json!({
            "username": username,
            "email": email,
            "password": "Password123!"
        }))
        .send()
        .await
        .expect("register request failed");

    assert_eq!(res.status().as_u16(), 200, "register should return 200");

    let body: Value = res.json().await.expect("register response not JSON");
    let token = body["data"]["tokens"]["access_token"]
        .as_str()
        .expect("no access_token in register response")
        .to_string();

    // Fetch the user's UUID from the DB (avoids needing to decode the JWT
    // and adds a DB round-trip that validates the row actually exists).
    let row = sqlx::query("SELECT id FROM users WHERE email = $1")
        .bind(&email)
        .fetch_one(&app.db)
        .await
        .expect("user not found in DB after register");
    let user_id: Uuid = row.try_get("id").unwrap();

    (user_id.to_string(), token)
}

/// Issues a JWT that expired 1 hour ago (leeway-safe for testing 401 responses).
pub fn make_expired_token() -> String {
    use jsonwebtoken::{encode, EncodingKey, Header};
    use server::auth::jwt::Claims;

    let exp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
        .saturating_sub(3600); // 1 hour in the past

    let claims = Claims { sub: Uuid::new_v4(), exp, jti: Uuid::new_v4() };
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(TEST_JWT_SECRET.as_bytes()),
    )
    .unwrap()
}

// ── WebSocket helpers ─────────────────────────────────────────────────────────

/// Opens a WebSocket to `/ws?token=TOKEN&room_id=ROOM_ID`.
pub async fn connect_ws(ws_addr: &str, token: &str, room_id: Uuid) -> WsStream {
    let url = format!("{ws_addr}/ws?token={token}&room_id={room_id}");
    let (ws, _) = connect_async(&url).await.expect("WS connect failed");
    ws
}

/// Drains incoming frames until one with `"type" == target_type` arrives,
/// or the total `timeout_ms` budget is exhausted. Returns the matched message.
pub async fn recv_until(
    ws: &mut WsStream,
    target_type: &str,
    timeout_ms: u64,
) -> Option<Value> {
    let deadline =
        tokio::time::Instant::now() + Duration::from_millis(timeout_ms);
    loop {
        let remaining =
            deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            return None;
        }
        match tokio::time::timeout(remaining, ws.next()).await {
            Ok(Some(Ok(Message::Text(text)))) => {
                let v: Value =
                    serde_json::from_str(&text).unwrap_or(Value::Null);
                if v["type"] == target_type {
                    return Some(v);
                }
            }
            Ok(None) | Err(_) => return None,
            _ => continue,
        }
    }
}

/// Reads the next text frame within `timeout_ms`. Returns `None` on
/// timeout or connection close.
pub async fn recv_next(ws: &mut WsStream, timeout_ms: u64) -> Option<Value> {
    match tokio::time::timeout(
        Duration::from_millis(timeout_ms),
        ws.next(),
    )
    .await
    {
        Ok(Some(Ok(Message::Text(text)))) => {
            serde_json::from_str(&text).ok()
        }
        _ => None,
    }
}

/// Sends a JSON value as a text frame.
pub async fn send_json(ws: &mut WsStream, msg: Value) {
    ws.send(Message::Text(serde_json::to_string(&msg).unwrap()))
        .await
        .expect("WS send failed");
}

// ── Room helpers ──────────────────────────────────────────────────────────────

/// Registers 4 players, connects them all to the same room, and waits until
/// every stream has received the `GameState` broadcast that fires when the
/// room fills. Returns `(streams, user_ids, room_id)`.
///
/// Player order is deterministic: position 0 = first to connect, etc.
/// After this call each stream is positioned just past the initial GameState
/// with no leftover messages.
pub async fn setup_full_room(
    app: &TestApp,
) -> ([WsStream; 4], [String; 4], Uuid) {
    let room_id = Uuid::new_v4();
    let mut user_ids = Vec::with_capacity(4);
    let mut tokens = Vec::with_capacity(4);

    for i in 0..4 {
        let (uid, tok) = register_user(app, &format!("p{i}")).await;
        user_ids.push(uid);
        tokens.push(tok);
    }

    // Connect one player at a time and yield between each so the server's
    // handle_socket task runs to completion before the next player connects.
    // This guarantees room.order == [p0, p1, p2, p3] (deterministic positions).
    let mut pre_streams = Vec::with_capacity(4);
    for token in &tokens {
        pre_streams.push(connect_ws(&app.ws_address, token, room_id).await);
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    // Drain each stream sequentially. The last player's handle_socket already
    // ran (due to the sleep above), so GameState is already in the TCP buffer.
    // After finding GameState, drain any trailing catch-up messages (these are
    // sent to the joining player outside the lock, so they can arrive after
    // GameState when the room fills on the 4th connect).
    let mut streams = Vec::with_capacity(4);
    for mut ws in pre_streams {
        recv_until(&mut ws, "GameState", 5_000).await;
        while recv_next(&mut ws, 100).await.is_some() {}
        streams.push(ws);
    }

    let mut it = streams.into_iter();
    let s = [
        it.next().unwrap(),
        it.next().unwrap(),
        it.next().unwrap(),
        it.next().unwrap(),
    ];
    let mut uid_it = user_ids.into_iter();
    let ids = [
        uid_it.next().unwrap(),
        uid_it.next().unwrap(),
        uid_it.next().unwrap(),
        uid_it.next().unwrap(),
    ];
    (s, ids, room_id)
}

/// Drives the bidding phase to completion using bids [Pass,Pass,Pass,Call(4,null)].
/// Dealer is always position 0 after `start_game`, so bidding order is 1→2→3→0.
/// Waits for a GameState confirmation after each bid.
/// Returns the final GameState payload (phase should be "Playing").
pub async fn complete_bidding(streams: &mut [WsStream; 4]) -> Value {
    // Bidding starts left of dealer (position 1) and wraps: 1, 2, 3, 0.
    // pos 1 opens with Call(4), others Pass — total bids = 4 (under, not 13).
    let order: [usize; 4] = [1, 2, 3, 0];
    let bids: [Value; 4] = [
        json!({"Call": {"num": 4, "suit": null}}), // player 1 opens
        json!("Pass"),
        json!("Pass"),
        json!("Pass"),
    ];

    let mut last_gs = Value::Null;
    for (step, &pos) in order.iter().enumerate() {
        send_json(
            &mut streams[pos],
            json!({
                "type": "PlaceBid",
                "payload": { "bid": bids[step] }
            }),
        )
        .await;

        // Each bid broadcasts GameState to all players, so streams accumulate
        // stale GameStates from earlier bids. Drain until no more arrive within
        // 100 ms, keeping the latest one (which reflects this bid's outcome).
        if let Some(mut gs) =
            recv_until(&mut streams[pos], "GameState", 2_000).await
        {
            loop {
                match recv_next(&mut streams[pos], 100).await {
                    Some(v) if v["type"] == "GameState" => { gs = v; }
                    Some(_) => {}
                    None => break,
                }
            }
            last_gs = gs;
        }
    }
    last_gs
}
