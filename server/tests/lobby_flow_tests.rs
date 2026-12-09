//! Lobby join/start/reconnect flow over the AD20 protocol.
mod helpers;

use helpers::{connect_ws, create_room, join_room, recv_next, recv_until, register_user, TestApp};
use serde_json::{json, Value};
use uuid::Uuid;

async fn drain(ws: &mut helpers::WsStream, window_ms: u64) -> Vec<Value> {
    let mut msgs = Vec::new();
    while let Some(v) = recv_next(ws, window_ms).await {
        msgs.push(v);
    }
    msgs
}

fn count_type(msgs: &[Value], t: &str) -> usize {
    msgs.iter().filter(|v| v["type"] == t).count()
}

/// Creator connects: exactly one `RoomState` showing themselves at seat 0, no `View`.
#[tokio::test]
async fn creator_connect_sends_one_room_state() {
    let app = TestApp::spawn().await;
    let (uid, tok) = register_user(&app, "lf_solo").await;
    let (_, created) = create_room(&app, &tok, json!({})).await;
    let room_id: Uuid = created["data"]["room_id"].as_str().unwrap().parse().unwrap();
    let mut ws = connect_ws(&app.ws_address, &tok, room_id).await;
    let msgs = drain(&mut ws, 200).await;
    assert_eq!(count_type(&msgs, "RoomState"), 1);
    assert_eq!(count_type(&msgs, "View"), 0);
    let seats = &msgs[0]["payload"]["seats"];
    assert_eq!(seats[0]["Human"]["user_id"].as_str().unwrap(), uid);
    assert_eq!(seats[0]["Human"]["connected"], true);
    assert_eq!(seats[1], "Empty");
}

/// Four humans: every seat receives its own `View` with the right seat number.
#[tokio::test]
async fn four_players_all_receive_their_view() {
    let app = TestApp::spawn_slow().await;
    let (_, host) = register_user(&app, "lf_h").await;
    let (_, created) = create_room(&app, &host, json!({})).await;
    let room_id_s = created["data"]["room_id"].as_str().unwrap().to_string();
    let room_id: Uuid = room_id_s.parse().unwrap();
    let mut tokens = vec![host];
    for i in 1..4 {
        let (_, t) = register_user(&app, &format!("lf_{i}")).await;
        assert_eq!(join_room(&app, &t, &room_id_s).await.0, 200);
        tokens.push(t);
    }
    for (i, t) in tokens.iter().enumerate() {
        let mut ws = connect_ws(&app.ws_address, t, room_id).await;
        let view = recv_until(&mut ws, "View", 5_000).await.expect("View");
        assert_eq!(view["payload"]["view"]["seat"], i);
        assert_eq!(view["payload"]["view"]["hand"].as_array().map(|h| h.len()), Some(13));
    }
}

/// A reconnect mid-game gets `RoomState` and the current `View` (empty events), nothing else.
#[tokio::test]
async fn reconnect_mid_game_receives_view() {
    let app = TestApp::spawn_slow().await;
    let (_, host) = register_user(&app, "lf_rc_h").await;
    let (_, created) = create_room(&app, &host, json!({})).await;
    let room_id_s = created["data"]["room_id"].as_str().unwrap().to_string();
    let room_id: Uuid = room_id_s.parse().unwrap();
    for i in 1..4 {
        let (_, t) = register_user(&app, &format!("lf_rc_{i}")).await;
        join_room(&app, &t, &room_id_s).await;
    }
    let ws1 = connect_ws(&app.ws_address, &host, room_id).await;
    let mut ws1 = ws1;
    recv_until(&mut ws1, "View", 5_000).await.expect("first View");
    drop(ws1);

    let mut ws2 = connect_ws(&app.ws_address, &host, room_id).await;
    let msgs = drain(&mut ws2, 300).await;
    assert!(count_type(&msgs, "RoomState") >= 1);
    let views: Vec<&Value> = msgs.iter().filter(|m| m["type"] == "View").collect();
    assert_eq!(views.len(), 1);
    assert_eq!(views[0]["payload"]["events"], json!([]));
    assert_eq!(views[0]["payload"]["view"]["seat"], 0);
}
