//! Graceful close: when the room ends a connection (a newer connection of the same user replaces it,
//! or the user Leaves), a client that writes just after the server closed must still read the server's
//! Close frame instead of a connection reset that discards unread frames. (The ONLINE1 simbot resets
//! that first prompted this were rejoins to a finished room, AD50a; the room never closes live
//! connections at game over.) A replaced connection is closed with code 4001 so a second tab does not
//! fight the first for the socket.
mod helpers;

use futures_util::{SinkExt, StreamExt};
use helpers::*;
use serde_json::json;
use server::room::RoomTimings;
use std::time::Duration;
use tokio_tungstenite::tungstenite::Message;
use uuid::Uuid;

#[tokio::test]
async fn replaced_client_that_writes_after_close_still_reads_the_close_frame() {
    let app = TestApp::spawn_with(RoomTimings { bot_fill: Duration::from_secs(3600), ..RoomTimings::instant() }).await;
    let (_, tok) = register_user(&app, "gc_a").await;
    let (_, created) = create_room(&app, &tok, json!({})).await;
    let room_id: Uuid = created["data"]["room_id"].as_str().expect("room_id").parse().expect("uuid");

    let mut old = connect_ws(&app.ws_address, &tok, room_id).await;
    // Drain the lobby snapshot so only the close is left unread afterwards.
    let _ = tokio::time::timeout(Duration::from_millis(300), old.next()).await;
    let _newer = connect_ws(&app.ws_address, &tok, room_id).await;

    // The server has closed `old` by now; a late client write must not turn into a reset.
    tokio::time::sleep(Duration::from_millis(200)).await;
    let _ = old.send(Message::Text(json!({"type": "Ping"}).to_string())).await;
    tokio::time::sleep(Duration::from_millis(200)).await;

    let mut saw_close = false;
    while let Ok(Some(frame)) = tokio::time::timeout(Duration::from_secs(2), old.next()).await {
        match frame {
            Ok(Message::Close(_)) => {
                saw_close = true;
                break;
            }
            Ok(_) => {}
            Err(e) => panic!("connection error instead of a clean close: {e}"),
        }
    }
    assert!(saw_close, "the Close frame was never read");
}

#[tokio::test]
async fn rejected_client_that_writes_after_close_still_reads_error_then_close() {
    let app = TestApp::spawn().await;
    let (_, tok) = register_user(&app, "gc_rej").await;
    let mut ws = connect_ws(&app.ws_address, &tok, Uuid::new_v4()).await;

    // The server has rejected and closed by now; a late write must not cause a reset.
    tokio::time::sleep(Duration::from_millis(200)).await;
    let _ = ws.send(Message::Text(json!({"type": "Ping"}).to_string())).await;
    tokio::time::sleep(Duration::from_millis(200)).await;

    let first = tokio::time::timeout(Duration::from_secs(2), ws.next())
        .await
        .expect("timed out")
        .expect("stream ended before the error frame")
        .expect("connection error instead of the error frame");
    let Message::Text(t) = first else { panic!("expected a text frame, got {first:?}") };
    let v: serde_json::Value = serde_json::from_str(&t).expect("json");
    assert_eq!(v["type"], "Error");
    assert_eq!(v["payload"]["code"], "NOT_IN_ROOM");
    let second = tokio::time::timeout(Duration::from_secs(2), ws.next())
        .await
        .expect("timed out")
        .expect("stream ended without a Close frame")
        .expect("connection error instead of a clean close");
    assert!(matches!(second, Message::Close(_)), "expected Close, got {second:?}");
}

#[tokio::test]
async fn replaced_connection_cannot_leave_for_its_user() {
    let app = TestApp::spawn_with(RoomTimings { bot_fill: Duration::from_secs(3600), ..RoomTimings::instant() }).await;
    let (_, tok) = register_user(&app, "gc_leave").await;
    let (_, created) = create_room(&app, &tok, json!({})).await;
    let room_id: Uuid = created["data"]["room_id"].as_str().expect("room_id").parse().expect("uuid");

    let mut old = connect_ws(&app.ws_address, &tok, room_id).await;
    let _ = tokio::time::timeout(Duration::from_millis(300), old.next()).await;
    let mut newer = connect_ws(&app.ws_address, &tok, room_id).await;
    let _ = tokio::time::timeout(Duration::from_millis(300), newer.next()).await;

    // The replaced connection sends Leave during the close grace; it must be ignored.
    tokio::time::sleep(Duration::from_millis(200)).await;
    let _ = old.send(Message::Text(json!({"type": "Leave"}).to_string())).await;
    tokio::time::sleep(Duration::from_millis(300)).await;

    // The user must still hold the seat: a fresh connect succeeds (a lost seat is NOT_IN_ROOM).
    let mut third = connect_ws(&app.ws_address, &tok, room_id).await;
    let msg = recv_until(&mut third, "RoomState", 2000).await;
    assert!(msg.is_some(), "seat was lost: no RoomState on a new connect");
}

async fn close_code_of(ws: &mut WsStream) -> Option<u16> {
    while let Ok(Some(frame)) = tokio::time::timeout(Duration::from_secs(2), ws.next()).await {
        if let Ok(Message::Close(f)) = frame {
            return f.map(|f| u16::from(f.code));
        }
    }
    None
}

#[tokio::test]
async fn replaced_connection_is_closed_with_4001() {
    let app = TestApp::spawn_with(RoomTimings { bot_fill: Duration::from_secs(3600), ..RoomTimings::instant() }).await;
    let (_, tok) = register_user(&app, "gc_4001").await;
    let (_, created) = create_room(&app, &tok, json!({})).await;
    let room_id: Uuid = created["data"]["room_id"].as_str().expect("room_id").parse().expect("uuid");
    let mut old = connect_ws(&app.ws_address, &tok, room_id).await;
    let _ = tokio::time::timeout(Duration::from_millis(300), old.next()).await;
    let _newer = connect_ws(&app.ws_address, &tok, room_id).await;
    assert_eq!(close_code_of(&mut old).await, Some(4001));
}

#[tokio::test]
async fn leaving_connection_is_not_closed_with_4001() {
    let app = TestApp::spawn_with(RoomTimings { bot_fill: Duration::from_secs(3600), ..RoomTimings::instant() }).await;
    let (_, tok) = register_user(&app, "gc_l4001").await;
    let (_, created) = create_room(&app, &tok, json!({})).await;
    let room_id: Uuid = created["data"]["room_id"].as_str().expect("room_id").parse().expect("uuid");
    let mut ws = connect_ws(&app.ws_address, &tok, room_id).await;
    let _ = tokio::time::timeout(Duration::from_millis(300), ws.next()).await;
    send_json(&mut ws, json!({"type": "Leave"})).await;
    assert_ne!(close_code_of(&mut ws).await, Some(4001));
}
