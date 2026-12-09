//! Heartbeat (AD30): a silent client is dropped and its seat goes Away; a reading client stays.
mod helpers;

use futures_util::StreamExt;
use helpers::*;
use serde_json::{json, Value};
use server::room::RoomTimings;
use std::time::Duration;
use tokio_tungstenite::tungstenite::Message;
use uuid::Uuid;

/// Bots never fill, so the room stays in the lobby and broadcasts `RoomState`.
async fn spawn_fast_heartbeat() -> TestApp {
    TestApp::spawn_with(RoomTimings {
        heartbeat: Duration::from_millis(100),
        bot_fill: Duration::from_secs(3600),
        ..RoomTimings::instant()
    })
    .await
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
