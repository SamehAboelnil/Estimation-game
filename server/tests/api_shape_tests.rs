/// Contract tests: parse raw JSON and assert field names / shapes.
/// These tests fail when the server changes its wire format, protecting the
/// TypeScript frontend types from silent breakage.
mod helpers;

use helpers::{recv_until, send_json, setup_full_room};
use serde_json::{json, Value};
use uuid::Uuid;

// ── game_state_json_shape ─────────────────────────────────────────────────────

#[tokio::test]
async fn game_state_json_shape() {
    let app = helpers::TestApp::spawn().await;
    let (mut streams, _ids, _room) = setup_full_room(&app).await;

    // The GameState was already consumed by setup_full_room; trigger a new one
    // by having the first bidder place a bid, then read the resulting GameState.
    send_json(
        &mut streams[1],
        json!({ "type": "PlaceBid", "payload": { "bid": "Pass" } }),
    )
    .await;

    let msg = recv_until(&mut streams[0], "GameState", 1_000)
        .await
        .expect("should receive GameState");

    // Top-level envelope
    assert_eq!(msg["type"].as_str().unwrap(), "GameState");
    assert!(msg["payload"].is_object(), "payload should be an object");

    let payload = &msg["payload"];
    assert!(payload["room_id"].is_string(), "payload.room_id should be string");

    let gs = &payload["game_state"];
    assert!(gs.is_object(), "payload.game_state should be an object");

    // Required fields — names are snake_case (Rust serde default).
    // NOTE: TypeScript types mirror these names; no camelCase renaming yet.
    assert!(gs["current_player"].is_number(), "current_player required");
    assert!(gs["phase"].is_string(), "phase required");
    assert!(gs["players"].is_array(), "players required");
    assert!(gs["tricks_won"].is_array(), "tricks_won required");
    assert!(gs["scores"].is_array(), "scores required");
    assert!(gs["round_number"].is_number(), "round_number required");
    assert!(gs["dealer"].is_number(), "dealer required");

    // phase must be one of the known variants
    let phase = gs["phase"].as_str().unwrap();
    assert!(
        ["Dealing", "Bidding", "Playing", "RoundEnd", "GameEnd"].contains(&phase),
        "unexpected phase value: {phase}"
    );

    // players array shape
    let players = gs["players"].as_array().unwrap();
    assert_eq!(players.len(), 4, "should be exactly 4 players");

    for (i, player) in players.iter().enumerate() {
        assert!(player["id"].is_string(), "players[{i}].id should be string");
        assert!(player["hand"].is_array(), "players[{i}].hand should be array");
        assert!(
            player["is_ai"].is_boolean(),
            "players[{i}].is_ai should be boolean"
        );
        // bid can be null (not yet placed) or an object
        // No assertion on bid value — optional field.

        // Inspect the first card in the hand if present.
        let hand = player["hand"].as_array().unwrap();
        if !hand.is_empty() {
            let card = &hand[0];
            assert!(card["suit"].is_string(), "card.suit should be string");
            assert!(card["rank"].is_string(), "card.rank should be string");

            let suit = card["suit"].as_str().unwrap();
            assert!(
                ["Spades", "Hearts", "Diamonds", "Clubs"].contains(&suit),
                "unknown suit: {suit}"
            );

            let rank = card["rank"].as_str().unwrap();
            assert!(
                ["Two", "Three", "Four", "Five", "Six", "Seven", "Eight",
                 "Nine", "Ten", "Jack", "Queen", "King", "Ace"]
                    .contains(&rank),
                "unknown rank: {rank}"
            );
        }
    }
}

// ── ws_message_envelope_shape ─────────────────────────────────────────────────

#[tokio::test]
async fn ws_message_envelope_shape() {
    let app = helpers::TestApp::spawn().await;
    let room_id = Uuid::new_v4();

    // ── PlayerJoined ─────────────────────────────────────────────────────────
    let (_uid, tok1) = helpers::register_user(&app, "shape1").await;
    let mut ws1 = helpers::connect_ws(&app.ws_address, &tok1, room_id).await;
    let pj = recv_until(&mut ws1, "PlayerJoined", 500)
        .await
        .expect("should receive PlayerJoined");
    assert_eq!(pj["type"].as_str().unwrap(), "PlayerJoined");
    assert!(pj["payload"].is_object(), "PlayerJoined needs a payload");
    assert!(pj["payload"]["id"].is_string());
    assert!(pj["payload"]["username"].is_string());
    assert!(pj["payload"]["position"].is_number());

    // ── GameState (triggered by filling the room) ─────────────────────────────
    for i in 2..=4 {
        let (_uid, tok) = helpers::register_user(&app, &format!("shape{i}")).await;
        let mut ws = helpers::connect_ws(&app.ws_address, &tok, room_id).await;
        if i == 4 {
            // Room auto-starts after a 3-second countdown, so wait up to 5s.
            let gs = recv_until(&mut ws, "GameState", 5_000)
                .await
                .expect("4th player should trigger GameState");
            assert_eq!(gs["type"].as_str().unwrap(), "GameState");
            assert!(gs["payload"].is_object());
            assert!(gs["payload"]["room_id"].is_string());
            assert!(gs["payload"]["game_state"].is_object());
        }
    }

    // ── Error message shape ───────────────────────────────────────────────────
    // Trigger an error by sending an invalid bid on ws1 (wrong turn).
    // Trigger an error: player 1 tries to bid when it's not their turn.
    // (Game starts at player 1 as first bidder so ws1 = player 0 is wrong turn)
    send_json(
        &mut ws1,
        json!({ "type": "PlaceBid", "payload": { "bid": "Pass" } }),
    )
    .await;
    let err = recv_until(&mut ws1, "Error", 500)
        .await
        .expect("should receive Error for invalid action");
    assert_eq!(err["type"].as_str().unwrap(), "Error");
    assert!(err["payload"].is_object(), "Error needs a payload");
    assert!(err["payload"]["code"].is_string());
    assert!(err["payload"]["message"].is_string());

    // ── PlayerLeft ────────────────────────────────────────────────────────────
    // Connect a 5th player to a different room to test PlayerLeft shape.
    let room2 = Uuid::new_v4();
    let (_uid, tok_a) = helpers::register_user(&app, "shapeleft_a").await;
    let (_uid, tok_b) = helpers::register_user(&app, "shapeleft_b").await;
    let mut ws_a = helpers::connect_ws(&app.ws_address, &tok_a, room2).await;
    let mut ws_b = helpers::connect_ws(&app.ws_address, &tok_b, room2).await;
    recv_until(&mut ws_a, "PlayerJoined", 500).await; // self join
    recv_until(&mut ws_a, "PlayerJoined", 500).await; // peer join

    let _ = ws_b.close(None).await;
    drop(ws_b);

    let pl = recv_until(&mut ws_a, "PlayerLeft", 1_000)
        .await
        .expect("should receive PlayerLeft when peer disconnects");
    assert_eq!(pl["type"].as_str().unwrap(), "PlayerLeft");
    assert!(pl["payload"].is_object(), "PlayerLeft needs a payload");
    assert!(pl["payload"]["player_id"].is_string());
}

// ── auth_response_shape ───────────────────────────────────────────────────────

#[tokio::test]
async fn auth_response_shape() {
    let app = helpers::TestApp::spawn().await;

    let suffix = uuid::Uuid::new_v4().to_string()[..8].to_string();
    let email = format!("shape_auth_{suffix}@test.example");

    let raw = app
        .http
        .post(format!("{}/auth/register", app.address))
        .json(&json!({
            "username": format!("shape_auth_{suffix}"),
            "email": email,
            "password": "Password123!"
        }))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();

    let body: Value = serde_json::from_str(&raw).expect("response should be JSON");

    // Success envelope
    assert!(body["error"].is_null(), "error should be null on success");
    assert!(body["data"].is_object(), "data should be an object");

    // Token fields are nested under data.tokens
    assert!(
        body["data"]["tokens"]["access_token"].is_string(),
        "data.tokens.access_token should be a string"
    );
    assert!(
        body["data"]["tokens"]["refresh_token"].is_string(),
        "data.tokens.refresh_token should be a string"
    );

    // User object is returned
    assert!(body["data"]["user"].is_object(), "data.user should be an object");
    assert!(body["data"]["user"]["id"].is_string(), "user.id should be a string");
    assert!(body["data"]["user"]["username"].is_string(), "user.username should be a string");
    assert!(body["data"]["user"]["email"].is_string(), "user.email should be a string");

    // Security: password_hash must NOT appear anywhere in the response.
    assert!(
        !raw.contains("password_hash"),
        "password_hash must never appear in API responses"
    );
}

// ── error_response_shape ──────────────────────────────────────────────────────

#[tokio::test]
async fn error_response_shape() {
    let app = helpers::TestApp::spawn().await;

    // Trigger an error: login with an email that doesn't exist.
    let err_raw = app
        .http
        .post(format!("{}/auth/login", app.address))
        .json(&json!({ "email": "nobody@nowhere.invalid", "password": "x" }))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();

    let err_body: Value =
        serde_json::from_str(&err_raw).expect("error response should be JSON");

    // Error envelope shape
    assert!(err_body["data"].is_null(), "data must be null on error");
    assert!(err_body["error"].is_object(), "error must be an object");
    assert!(
        err_body["error"]["code"].is_string(),
        "error.code should be a string"
    );
    assert!(
        err_body["error"]["message"].is_string(),
        "error.message should be a string"
    );

    // Success envelope shape (re-use register to get a 200).
    let suffix = uuid::Uuid::new_v4().to_string()[..8].to_string();
    let ok_raw = app
        .http
        .post(format!("{}/auth/register", app.address))
        .json(&json!({
            "username": format!("errshape_{suffix}"),
            "email": format!("errshape_{suffix}@test.example"),
            "password": "Password123!"
        }))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();

    let ok_body: Value =
        serde_json::from_str(&ok_raw).expect("success response should be JSON");

    assert!(!ok_body["data"].is_null(), "data should not be null on success");
    assert!(ok_body["error"].is_null(), "error should be null on success");
}
