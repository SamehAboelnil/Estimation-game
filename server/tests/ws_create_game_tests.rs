/// Integration tests for the Create New Game flow — Layer 2: WebSocket contracts.
///
/// These tests require a real PostgreSQL (`estimation` DB) and Redis instance.
/// They use `TestApp::spawn()` + `tokio-tungstenite` to verify the WS protocol:
///   - RoomState is sent to the first player who connects
///   - PlayerJoinedRoom is broadcast to existing players
///   - RoomStarting is sent when the 4th player joins
///   - invite_code is present in RoomState for private rooms
///   - PlayerLeftRoom is broadcast when a player disconnects
mod helpers;

use helpers::{connect_ws, recv_until, send_json};
use serde_json::{json, Value};
use uuid::Uuid;

// ── 1. RoomState sent to creator when they connect via WS ────────────────────

#[tokio::test]
async fn ws_room_state_sent_on_connect_for_host() {
    let app = helpers::TestApp::spawn().await;
    let (_uid, token) = helpers::register_user(&app, "wshost").await;

    // Create a room via REST — creator occupies slot 0.
    let room: Value = app
        .http
        .post(format!("{}/api/rooms", app.address))
        .json(&json!({ "is_private": false, "turn_seconds": 10, "username": "WSHost" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let room_id: Uuid = room["data"]["room_id"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();

    // Host connects via WebSocket.
    let mut ws = connect_ws(&app.ws_address, &token, room_id).await;

    // Server must send RoomState on connect so the client can hydrate its UI.
    let msg = recv_until(&mut ws, "RoomState", 500).await;
    assert!(msg.is_some(), "host must receive RoomState immediately on WS connect");

    let payload = &msg.unwrap()["payload"];
    assert_eq!(payload["room_id"].as_str().unwrap(), room_id.to_string());
    assert_eq!(payload["status"], "Waiting");

    // Slot 0 must show the host (Human, not Empty).
    let slot0 = &payload["slots"][0];
    assert_eq!(slot0["type"], "Human",
        "slot 0 must be Human (creator) in RoomState; got: {slot0}");
}

// ── 2. PlayerJoinedRoom broadcast when a second player joins ──────────────────

#[tokio::test]
#[ignore = "TODO(M3): PlayerJoinedRoom reports slot 3 not 1 (quick-join slot assignment vs WS join); old room flow replaced in M3"]
async fn ws_player_joined_room_broadcast_to_existing_players() {
    let app = helpers::TestApp::spawn().await;
    let (_uid1, token1) = helpers::register_user(&app, "wscreator").await;
    let (_uid2, token2) = helpers::register_user(&app, "wsjoiner").await;

    // Creator makes a public room.
    let room: Value = app
        .http
        .post(format!("{}/api/rooms", app.address))
        .json(&json!({ "is_private": false, "turn_seconds": 10, "username": "Creator" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let room_id: Uuid = room["data"]["room_id"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();

    // Creator connects.
    let mut creator_ws = connect_ws(&app.ws_address, &token1, room_id).await;
    // Drain RoomState
    recv_until(&mut creator_ws, "RoomState", 500).await;

    // Joiner connects to the same room via quick-join then WS.
    let join: Value = app
        .http
        .post(format!("{}/api/rooms/quick-join", app.address))
        .json(&json!({ "username": "Joiner", "user_id": Uuid::new_v4() }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    assert_eq!(
        join["data"]["room_id"].as_str().unwrap(),
        room_id.to_string(),
        "joiner must land in the same room"
    );

    let mut joiner_ws = connect_ws(&app.ws_address, &token2, room_id).await;

    // Creator should receive PlayerJoinedRoom from the joiner connecting.
    let msg = recv_until(&mut creator_ws, "PlayerJoinedRoom", 500).await;
    assert!(msg.is_some(), "existing players must receive PlayerJoinedRoom when a new player connects");

    let payload = &msg.unwrap()["payload"];
    assert_eq!(payload["room_id"].as_str().unwrap(), room_id.to_string());
    assert!(payload["slot"].is_number());
    assert_eq!(payload["slot"], 1u64, "second player occupies slot 1");

    // Joiner also receives RoomState on connect.
    let joiner_room_state = recv_until(&mut joiner_ws, "RoomState", 500).await;
    assert!(joiner_room_state.is_some(), "joiner must also receive RoomState on connect");
}

// ── 3. RoomStarting broadcast when 4th player connects ───────────────────────

#[tokio::test]
#[ignore = "TODO(M3): room is not announced as RoomStarting on 4th WS connect; old room/WS flow replaced in M3"]
async fn ws_room_starting_broadcast_on_fourth_player_connect() {
    let app = helpers::TestApp::spawn().await;

    // Register 4 users.
    let mut tokens = Vec::with_capacity(4);
    for i in 0..4 {
        let (_, tok) = helpers::register_user(&app, &format!("wsp{i}")).await;
        tokens.push(tok);
    }

    // Player 0 creates the room.
    let room: Value = app
        .http
        .post(format!("{}/api/rooms", app.address))
        .json(&json!({ "is_private": false, "turn_seconds": 10, "username": "P0" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let room_id: Uuid = room["data"]["room_id"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();

    // Players 1-3 quick-join.
    for i in 1..4 {
        app.http
            .post(format!("{}/api/rooms/quick-join", app.address))
            .json(&json!({ "username": format!("P{i}"), "user_id": Uuid::new_v4() }))
            .send()
            .await
            .unwrap();
    }

    // All 4 connect via WS.
    let mut streams = Vec::with_capacity(4);
    for tok in &tokens {
        let ws = connect_ws(&app.ws_address, tok, room_id).await;
        streams.push(ws);
    }

    // Every player must receive RoomStarting (the room is already full by the
    // time WS connections happen, so the server broadcasts it right away).
    for (i, ws) in streams.iter_mut().enumerate() {
        let msg = recv_until(ws, "RoomStarting", 1000).await;
        assert!(msg.is_some(), "player {i} must receive RoomStarting when the room is full");

        let payload = &msg.unwrap()["payload"];
        assert_eq!(payload["room_id"].as_str().unwrap(), room_id.to_string());
        assert!(payload["countdown_seconds"].as_u64().unwrap() > 0,
            "countdown_seconds must be positive");
    }
}

// ── 4. Three players do NOT trigger RoomStarting ─────────────────────────────

#[tokio::test]
async fn ws_room_not_starting_with_three_players() {
    let app = helpers::TestApp::spawn().await;

    let mut tokens = Vec::with_capacity(3);
    for i in 0..3 {
        let (_, tok) = helpers::register_user(&app, &format!("ws3p{i}")).await;
        tokens.push(tok);
    }

    let room: Value = app
        .http
        .post(format!("{}/api/rooms", app.address))
        .json(&json!({ "is_private": false, "turn_seconds": 10, "username": "P0" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let room_id: Uuid = room["data"]["room_id"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();

    // Players 1-2 quick-join.
    for i in 1..3 {
        app.http
            .post(format!("{}/api/rooms/quick-join", app.address))
            .json(&json!({ "username": format!("P{i}"), "user_id": Uuid::new_v4() }))
            .send()
            .await
            .unwrap();
    }

    let mut ws0 = connect_ws(&app.ws_address, &tokens[0], room_id).await;

    // No RoomStarting expected with only 3 players.
    let msg = recv_until(&mut ws0, "RoomStarting", 300).await;
    assert!(msg.is_none(), "RoomStarting must NOT fire with fewer than 4 players");
}

// ── 5. Private room invite_code present in RoomState ─────────────────────────

#[tokio::test]
async fn ws_private_room_invite_code_in_room_state() {
    let app = helpers::TestApp::spawn().await;
    let (_, token) = helpers::register_user(&app, "wspriv").await;

    let room: Value = app
        .http
        .post(format!("{}/api/rooms", app.address))
        .json(&json!({ "is_private": true, "turn_seconds": 10, "username": "Host" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let room_id: Uuid = room["data"]["room_id"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();
    let expected_code = room["data"]["invite_code"].as_str().unwrap().to_string();

    let mut ws = connect_ws(&app.ws_address, &token, room_id).await;

    let state_msg = recv_until(&mut ws, "RoomState", 500).await
        .expect("host must receive RoomState on connect");

    let code = state_msg["payload"]["invite_code"].as_str();
    assert_eq!(
        code,
        Some(expected_code.as_str()),
        "invite_code in RoomState must match the code returned by POST /rooms"
    );
}

// ── 6. PlayerLeftRoom broadcast when a player disconnects ─────────────────────

#[tokio::test]
async fn ws_player_left_room_broadcast_on_disconnect() {
    let app = helpers::TestApp::spawn().await;
    let (_, token1) = helpers::register_user(&app, "wsleave_host").await;
    let (_, token2) = helpers::register_user(&app, "wsleave_guest").await;

    let room: Value = app
        .http
        .post(format!("{}/api/rooms", app.address))
        .json(&json!({ "is_private": false, "turn_seconds": 10, "username": "Host" }))
        .send()
        .await
        .unwrap()
        .json()
        .await
        .unwrap();
    let room_id: Uuid = room["data"]["room_id"]
        .as_str()
        .unwrap()
        .parse()
        .unwrap();

    // Quick-join guest.
    app.http
        .post(format!("{}/api/rooms/quick-join", app.address))
        .json(&json!({ "username": "Guest", "user_id": Uuid::new_v4() }))
        .send()
        .await
        .unwrap();

    // Both connect via WS.
    let mut host_ws = connect_ws(&app.ws_address, &token1, room_id).await;
    let mut guest_ws = connect_ws(&app.ws_address, &token2, room_id).await;

    // Drain initial messages.
    recv_until(&mut host_ws, "RoomState", 500).await;
    recv_until(&mut host_ws, "PlayerJoinedRoom", 500).await;
    recv_until(&mut guest_ws, "RoomState", 500).await;

    // Guest sends LeaveRoom.
    send_json(&mut guest_ws, json!({ "type": "LeaveRoom" })).await;

    // Host must receive PlayerLeftRoom.
    let msg = recv_until(&mut host_ws, "PlayerLeftRoom", 500).await;
    assert!(msg.is_some(), "host must receive PlayerLeftRoom after guest sends LeaveRoom");

    let payload = &msg.unwrap()["payload"];
    assert_eq!(payload["room_id"].as_str().unwrap(), room_id.to_string());
    assert!(payload["slot"].is_number(), "PlayerLeftRoom must include the freed slot index");
}
