//! End-to-end room tests over real REST + WebSocket (AD17, AD20, AD22, D23).
mod helpers;

use helpers::*;
use serde_json::{json, Value};
use server::room::RoomTimings;
use std::time::Duration;
use tokio_tungstenite::connect_async;
use uuid::Uuid;

fn uuid_of(body: &Value) -> Uuid {
    body["data"]["room_id"].as_str().expect("room_id").parse().expect("uuid")
}

/// Reads messages until one matches `pred` (or times out).
async fn recv_where(ws: &mut WsStream, pred: impl Fn(&Value) -> bool) -> Option<Value> {
    let deadline = tokio::time::Instant::now() + Duration::from_secs(5);
    while tokio::time::Instant::now() < deadline {
        if let Some(v) = recv_next(ws, 500).await {
            if pred(&v) {
                return Some(v);
            }
        }
    }
    None
}

// ── auth and identity ─────────────────────────────────────────────────────────

#[tokio::test]
async fn ws_requires_valid_jwt() {
    let app = TestApp::spawn().await;
    let room = Uuid::new_v4();
    for token in ["garbage".to_string(), make_expired_token()] {
        let url = format!("{}/ws?token={token}&room_id={room}", app.ws_address);
        let err = connect_async(&url).await.expect_err("must be refused");
        match err {
            tokio_tungstenite::tungstenite::Error::Http(res) => assert_eq!(res.status().as_u16(), 401),
            other => panic!("expected HTTP 401, got {other:?}"),
        }
    }
}

#[tokio::test]
async fn ws_to_room_you_have_not_joined_is_not_in_room() {
    let app = TestApp::spawn().await;
    let (_, host) = register_user(&app, "rw_host").await;
    let (_, stranger) = register_user(&app, "rw_stranger").await;
    let (_, created) = create_room(&app, &host, json!({})).await;

    // Existing room, but the stranger never joined it over REST.
    let mut ws = connect_ws(&app.ws_address, &stranger, uuid_of(&created)).await;
    let err = recv_until(&mut ws, "Error", 2_000).await.expect("Error");
    assert_eq!(err["payload"]["code"], "NOT_IN_ROOM");

    // Unknown room.
    let mut ws = connect_ws(&app.ws_address, &stranger, Uuid::new_v4()).await;
    let err = recv_until(&mut ws, "Error", 2_000).await.expect("Error");
    assert_eq!(err["payload"]["code"], "NOT_IN_ROOM");
}

// ── AD17 scenarios over real REST + WS ────────────────────────────────────────

#[tokio::test]
async fn joined_player_broadcast_with_real_seat() {
    let app = TestApp::spawn().await;
    let (_, a) = register_user(&app, "rw_a").await;
    let (b_id, b) = register_user(&app, "rw_b").await;
    let (_, created) = create_room(&app, &a, json!({})).await;
    let room_id = uuid_of(&created);
    let mut ws_a = connect_ws(&app.ws_address, &a, room_id).await;
    recv_until(&mut ws_a, "RoomState", 2_000).await.expect("initial RoomState");

    let (status, joined) = join_room(&app, &b, &room_id.to_string()).await;
    assert_eq!(status, 200);
    assert_eq!(joined["data"]["slot"], 1);
    let mut ws_b = connect_ws(&app.ws_address, &b, room_id).await;
    recv_until(&mut ws_b, "RoomState", 2_000).await.expect("B RoomState");

    let seat1_is_b = |v: &Value| {
        v["type"] == "RoomState"
            && v["payload"]["seats"][1]["Human"]["user_id"].as_str() == Some(b_id.as_str())
            && v["payload"]["seats"][1]["Human"]["connected"] == true
    };
    recv_where(&mut ws_a, seat1_is_b).await.expect("seat-0 conn sees B at seat 1");
}

#[tokio::test]
async fn start_broadcast_when_fourth_seat_fills() {
    let app = TestApp::spawn_with(RoomTimings {
        start_countdown: Duration::from_millis(150),
        bot_move: Duration::from_secs(3600),
        ..RoomTimings::instant()
    })
    .await;
    let (_, host) = register_user(&app, "rw_s0").await;
    let (_, created) = create_room(&app, &host, json!({})).await;
    let room_id = uuid_of(&created);
    let mut tokens = vec![host];
    for i in 1..4 {
        let (_, t) = register_user(&app, &format!("rw_s{i}")).await;
        tokens.push(t);
    }
    // Seats 1 and 2 join and everyone so far connects; the fourth seat fills last.
    let mut sockets = Vec::new();
    for (i, t) in tokens.iter().enumerate().take(3) {
        if i > 0 {
            assert_eq!(join_room(&app, t, &room_id.to_string()).await.0, 200);
        }
        sockets.push(connect_ws(&app.ws_address, t, room_id).await);
    }
    assert_eq!(join_room(&app, &tokens[3], &room_id.to_string()).await.0, 200);
    sockets.push(connect_ws(&app.ws_address, &tokens[3], room_id).await);

    for (i, ws) in sockets.iter_mut().enumerate() {
        let mut saw_starting = false;
        let view = loop {
            let v = recv_where(ws, |v| {
                v["type"] == "View" || (v["type"] == "RoomState" && v["payload"]["status"] == "Starting")
            })
            .await
            .expect("Starting RoomState or View");
            if v["type"] == "View" { break v; }
            saw_starting = true;
        };
        // The fourth seat connected after the fill and may have missed the Starting broadcast.
        if i < 3 {
            assert!(saw_starting, "seat {i} must see Starting before its View");
        }
        assert_eq!(view["payload"]["view"]["seat"], i);
    }
}

// ── Act round-trip ────────────────────────────────────────────────────────────

#[tokio::test]
async fn act_round_trip_and_wrong_seat_error() {
    let app = TestApp::spawn_slow().await;
    let (_, host) = register_user(&app, "rw_act0").await;
    let (_, created) = create_room(&app, &host, json!({})).await;
    let room_id = uuid_of(&created);
    let mut tokens = vec![host];
    for i in 1..4 {
        let (_, t) = register_user(&app, &format!("rw_act{i}")).await;
        assert_eq!(join_room(&app, &t, &room_id.to_string()).await.0, 200);
        tokens.push(t);
    }
    let mut sockets = Vec::new();
    let mut turn = None;
    for t in &tokens {
        let mut ws = connect_ws(&app.ws_address, t, room_id).await;
        let view = recv_until(&mut ws, "View", 5_000).await.expect("View");
        assert_eq!(view["payload"]["view"]["phase"]["type"], "Dash");
        turn = view["payload"]["view"]["phase"]["payload"]["turn"].as_u64();
        sockets.push(ws);
    }
    let turn = turn.expect("turn") as usize;
    let other = (turn + 1) % 4;

    // Wrong seat: only the sender gets the error.
    send_json(&mut sockets[other], json!({"type":"Act","payload":{"action":{"type":"DashDecision","payload":{"dash":false}}}})).await;
    let err = recv_until(&mut sockets[other], "Error", 2_000).await.expect("Error");
    assert_eq!(err["payload"]["code"], "NotYourTurn");

    // Right seat: everyone gets a View with a non-empty event list, and the turn moves on.
    send_json(&mut sockets[turn], json!({"type":"Act","payload":{"action":{"type":"DashDecision","payload":{"dash":false}}}})).await;
    for ws in sockets.iter_mut() {
        let v = recv_until(ws, "View", 5_000).await.expect("View after Act");
        assert!(!v["payload"]["events"].as_array().expect("events").is_empty());
    }
}

// ── beta gate (D23) ───────────────────────────────────────────────────────────

#[tokio::test]
async fn quick_join_without_beta_is_forbidden() {
    let app = TestApp::spawn().await;
    let (_, tok) = register_user(&app, "rw_nobeta").await;
    let (status, body) = quick_join(&app, &tok).await;
    assert_eq!(status, 403);
    assert_eq!(body["error"]["code"], "BETA_ONLY");
}

#[tokio::test]
async fn beta_users_meet_in_one_room() {
    let app = TestApp::spawn().await;
    let (_, a) = register_beta_user(&app, "rw_beta_a").await;
    let (_, b) = register_beta_user(&app, "rw_beta_b").await;
    let (_, ra) = quick_join(&app, &a).await;
    let (_, rb) = quick_join(&app, &b).await;
    assert_eq!(ra["data"]["room_id"], rb["data"]["room_id"]);
}

#[tokio::test]
async fn non_beta_public_room_is_not_matched() {
    let app = TestApp::spawn().await;
    let (_, plain) = register_user(&app, "rw_plain").await;
    let (_, beta) = register_beta_user(&app, "rw_beta").await;
    // Creating a room is open to everyone (D23).
    let (status, created) = create_room(&app, &plain, json!({ "is_private": false })).await;
    assert_eq!(status, 200);
    let (status, joined) = quick_join(&app, &beta).await;
    assert_eq!(status, 200);
    assert_ne!(joined["data"]["room_id"], created["data"]["room_id"]);
    assert_eq!(joined["data"]["slot"], 0);
}
