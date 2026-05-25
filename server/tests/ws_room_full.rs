//! Integration test: when 4 players join the same room the server auto-starts
//! the game and every connected WebSocket client receives a `GameState` message.
//!
//! Strategy: bind a real TcpListener on port 0 (OS assigns a free port),
//! serve the app in a background task, then connect 4 concurrent WebSocket
//! clients using tokio-tungstenite.  No test DB or Redis are required — the
//! username lookup in the handler is best-effort and falls back gracefully.

use std::{collections::HashMap, sync::Arc, time::Duration};
use futures_util::StreamExt;
use sqlx::postgres::PgPool;
use tokio::net::TcpListener;
use tokio::sync::RwLock;
use tokio_tungstenite::{connect_async, tungstenite::Message};
use uuid::Uuid;

use server::{auth::jwt, config::Config, create_app, state::AppState};

const JWT_SECRET: &str = "test_secret_32_bytes_padding_xxxx";

fn make_test_state() -> AppState {
    // connect_lazy defers the actual TCP dial until a query is issued.
    // When the handler's username lookup fires, it will fail silently
    // and fall back to using the user UUID as the display name.
    let pool = PgPool::connect_lazy("postgres://localhost/estimation_integration_test_nonexistent")
        .expect("connect_lazy failed");
    let redis = redis::Client::open("redis://127.0.0.1").expect("invalid redis URL");
    AppState {
        pool,
        redis,
        rooms: Arc::new(RwLock::new(HashMap::new())),
        cfg: Config {
            database_url: String::new(),
            redis_url: String::new(),
            jwt_secret: JWT_SECRET.into(),
            jwt_expiry_seconds: 3600,
            refresh_token_expiry_days: 30,
            revenuecat_api_key: String::new(),
            fcm_server_key: String::new(),
            port: 0,
        },
    }
}

fn make_token(user_id: Uuid) -> String {
    jwt::issue(user_id, 3600, JWT_SECRET).expect("JWT issue failed")
}

/// Connects one WebSocket player, drains incoming messages, and returns
/// `true` as soon as a `{"type":"GameState",...}` frame is received.
async fn player_receives_game_state(url: String) -> bool {
    let (mut ws, _) = connect_async(&url).await.expect("WebSocket connect failed");

    for _ in 0..20 {
        match tokio::time::timeout(Duration::from_secs(5), ws.next()).await {
            Ok(Some(Ok(Message::Text(text)))) => {
                let v: serde_json::Value =
                    serde_json::from_str(&text).unwrap_or(serde_json::Value::Null);
                if v["type"] == "GameState" {
                    return true;
                }
            }
            _ => break, // timeout, connection closed, or non-text frame
        }
    }
    false
}

/// When the 4th player joins a room the server must auto-start the game and
/// broadcast `GameState` to every connected client.
#[tokio::test]
async fn room_full_auto_starts_game() {
    // Bind on port 0 so the OS picks a free port — avoids flaky port conflicts.
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();

    // Serve the app in the background; the task lives until the test ends.
    tokio::spawn(async move {
        axum::serve(listener, create_app(make_test_state()).into_make_service())
            .await
            .unwrap();
    });

    let room_id = Uuid::new_v4();
    let base = format!("ws://127.0.0.1:{port}/ws");

    // Spawn one task per player; all connect concurrently so the 4th
    // connection triggers the auto-start while the others are already waiting.
    let handles: Vec<_> = (0..4)
        .map(|_| {
            let token = make_token(Uuid::new_v4());
            let url = format!("{base}?token={token}&room_id={room_id}");
            tokio::spawn(player_receives_game_state(url))
        })
        .collect();

    for (i, handle) in handles.into_iter().enumerate() {
        let got = handle.await.expect("player task panicked");
        assert!(got, "player {i} did not receive GameState after room became full");
    }
}
