//! Heartbeat (AD30): a silent client is dropped and its seat goes Away; a reading client stays.
mod helpers;

use axum::{middleware, routing::get, Extension, Router};
use futures_util::StreamExt;
use helpers::*;
use serde_json::{json, Value};
use server::{
    config::Config,
    room::{recorder::spawn_recorder, RoomTimings},
    state::AppState,
    ws::{
        handler::{jwt_auth_middleware, ws_handler},
        heartbeat::HeartbeatConfig,
    },
};
use std::time::Duration;
use tokio::net::TcpListener;
use tokio_tungstenite::tungstenite::Message;
use uuid::Uuid;

/// Like `TestApp::spawn_with`, but the WebSocket route carries a 100 ms heartbeat.
/// Bots never fill, so the room stays in the lobby and broadcasts `RoomState`.
async fn spawn_fast_heartbeat() -> TestApp {
    let db = test_pool().await;
    let redis_url = test_redis_url();
    let redis = redis::Client::open(redis_url.as_str()).expect("redis url");
    let listener = TcpListener::bind("127.0.0.1:0").await.expect("bind");
    let port = listener.local_addr().expect("addr").port();
    let state = AppState {
        pool: db.clone(),
        redis,
        rooms: Default::default(),
        timings: RoomTimings { bot_fill: Duration::from_secs(3600), ..RoomTimings::instant() },
        recorder: spawn_recorder(db.clone()),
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
    let app = Router::new()
        .route(
            "/ws",
            get(ws_handler).route_layer(middleware::from_fn_with_state(state.clone(), jwt_auth_middleware)),
        )
        .nest("/auth", server::auth::router())
        .nest("/api", server::api::router())
        .layer(Extension(HeartbeatConfig { interval: Duration::from_millis(100) }))
        .with_state(state);
    tokio::spawn(async move {
        let _ = axum::serve(listener, app.into_make_service()).await;
    });
    tokio::time::sleep(Duration::from_millis(10)).await;
    TestApp {
        address: format!("http://127.0.0.1:{port}"),
        ws_address: format!("ws://127.0.0.1:{port}"),
        db,
        http: reqwest::Client::new(),
    }
}

fn seat_connected(v: &Value, seat: usize) -> Option<bool> {
    if v["type"] != "RoomState" {
        return None;
    }
    v["payload"]["seats"][seat]["Human"]["connected"].as_bool()
}

#[tokio::test]
async fn silent_client_is_dropped_and_reading_client_stays() {
    let app = spawn_fast_heartbeat().await;
    let (_, tok_a) = register_user(&app, "hb_a").await;
    let (_, tok_b) = register_user(&app, "hb_b").await;
    let (_, created) = create_room(&app, &tok_a, json!({})).await;
    let room_id: Uuid = created["data"]["room_id"].as_str().expect("room_id").parse().expect("uuid");
    let (status, _) = join_room(&app, &tok_b, &room_id.to_string()).await;
    assert_eq!(status, 200);

    // A connects and then never reads or sends, so it never answers a ping.
    let _silent_a = connect_ws(&app.ws_address, &tok_a, room_id).await;
    let mut ws_b = connect_ws(&app.ws_address, &tok_b, room_id).await;

    let deadline = tokio::time::Instant::now() + Duration::from_secs(1);
    let mut a_dropped = false;
    let mut b_lost = false;
    let mut pings = 0;
    while tokio::time::Instant::now() < deadline {
        let left = deadline.saturating_duration_since(tokio::time::Instant::now());
        match tokio::time::timeout(left, ws_b.next()).await {
            Ok(Some(Ok(Message::Ping(_)))) => pings += 1,
            Ok(Some(Ok(Message::Text(t)))) => {
                let v: Value = serde_json::from_str(&t).unwrap_or(Value::Null);
                if seat_connected(&v, 0) == Some(false) {
                    a_dropped = true;
                }
                if seat_connected(&v, 1) == Some(false) {
                    b_lost = true;
                }
            }
            Ok(Some(Ok(_))) => {}
            Ok(Some(Err(_))) | Ok(None) => {
                b_lost = true;
                break;
            }
            Err(_) => break,
        }
    }
    assert!(pings >= 1, "server sent no ping frames");
    assert!(a_dropped, "silent client's seat never reported connected: false");
    assert!(!b_lost, "a reading client must stay connected");
}
