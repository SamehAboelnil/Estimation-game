mod helpers;

use helpers::{
    complete_bidding, connect_ws, recv_next, recv_until, send_json, setup_full_room,
};
use serde_json::json;
use uuid::Uuid;

// ── ws_connect_requires_valid_jwt ─────────────────────────────────────────────

#[tokio::test]
async fn ws_connect_requires_valid_jwt() {
    let app = helpers::TestApp::spawn().await;
    let room_id = Uuid::new_v4();

    // A plain HTTP GET to the WS endpoint with a garbage token should get 401.
    let res = reqwest::get(format!(
        "{}/ws?token=garbage_token&room_id={room_id}",
        app.address
    ))
    .await
    .unwrap();

    assert_eq!(res.status().as_u16(), 401);
}

// ── ws_connect_with_valid_jwt_succeeds ────────────────────────────────────────

#[tokio::test]
async fn ws_connect_with_valid_jwt_succeeds() {
    let app = helpers::TestApp::spawn().await;
    let (_uid, token) = helpers::register_user(&app, "wsconn").await;
    let room_id = Uuid::new_v4();

    let mut ws = connect_ws(&app.ws_address, &token, room_id).await;

    // A freshly connected player should receive a PlayerJoined message within
    // 500 ms (the server broadcasts it as soon as the connection is handled).
    let msg = recv_until(&mut ws, "PlayerJoined", 500).await;
    assert!(
        msg.is_some(),
        "server should send PlayerJoined within 500 ms of a valid connection"
    );
}

// ── ws_message_place_bid_broadcasts_to_all ────────────────────────────────────

#[tokio::test]
async fn ws_message_place_bid_broadcasts_to_all() {
    let app = helpers::TestApp::spawn().await;
    let (mut streams, _ids, _room) = setup_full_room(&app).await;

    // After game start, dealer=0, so the first bidder is position 1.
    send_json(
        &mut streams[1],
        json!({ "type": "PlaceBid", "payload": { "bid": "Pass" } }),
    )
    .await;

    // All 4 players should receive a GameState reflecting the placed bid.
    for (i, s) in streams.iter_mut().enumerate() {
        let gs = recv_until(s, "GameState", 500).await;
        assert!(
            gs.is_some(),
            "player {i} should receive GameState after player 1 bids"
        );
        // Verify player 1's bid is now set in the game state.
        let gs = gs.unwrap();
        let bid = &gs["payload"]["game_state"]["players"][1]["bid"];
        assert!(!bid.is_null(), "player 1's bid should be set in GameState");
    }
}

// ── ws_invalid_bid_returns_error_only_to_sender ───────────────────────────────

#[tokio::test]
async fn ws_invalid_bid_returns_error_only_to_sender() {
    let app = helpers::TestApp::spawn().await;
    let (mut streams, _ids, _room) = setup_full_room(&app).await;

    // It is player 1's turn to bid (dealer=0). Player 2 bids instead.
    send_json(
        &mut streams[2],
        json!({ "type": "PlaceBid", "payload": { "bid": "Pass" } }),
    )
    .await;

    // Player 2 should get an Error response.
    let err = recv_until(&mut streams[2], "Error", 500).await;
    assert!(err.is_some(), "wrong-turn bidder should receive an Error message");
    assert_eq!(
        err.unwrap()["payload"]["code"].as_str().unwrap(),
        "INVALID_BID",
        "error code should be INVALID_BID"
    );

    // Other players should receive nothing within 200 ms.
    for i in [0, 1, 3] {
        let extra = recv_next(&mut streams[i], 200).await;
        assert!(
            extra.is_none(),
            "player {i} should not receive anything for another player's invalid bid"
        );
    }
}

// ── ws_disconnect_marks_player_disconnected ───────────────────────────────────

#[tokio::test]
async fn ws_disconnect_marks_player_disconnected() {
    let app = helpers::TestApp::spawn().await;
    let (mut streams, _ids, _room) = setup_full_room(&app).await;

    // Close player 2's connection (sends Close frame → server marks disconnected).
    let _ = streams[2].close(None).await;

    // Remaining players should receive a PlayerLeft message.
    for i in [0, 1, 3] {
        let left = recv_until(&mut streams[i], "PlayerLeft", 1_000).await;
        assert!(
            left.is_some(),
            "player {i} should receive PlayerLeft when player 2 disconnects"
        );
    }
}

// ── ws_reconnect_within_window_resumes_game ───────────────────────────────────

#[tokio::test]
async fn ws_reconnect_within_window_resumes_game() {
    let app = helpers::TestApp::spawn().await;
    let room_id = Uuid::new_v4();

    // Register 4 players.
    let mut tokens = Vec::new();
    for i in 0..4 {
        let (_, tok) = helpers::register_user(&app, &format!("reconn{i}")).await;
        tokens.push(tok);
    }

    // Connect all 4 and wait for game start.
    let mut streams = Vec::new();
    for tok in &tokens {
        streams.push(connect_ws(&app.ws_address, tok, room_id).await);
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }
    for ws in &mut streams {
        recv_until(ws, "GameState", 5_000).await;
        while recv_next(ws, 100).await.is_some() {}
    }

    // Disconnect player 2 (close frame triggers server-side disconnect handling).
    let _ = streams[2].close(None).await;
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;

    // Reconnect player 2 with the same token.
    let mut reconnected = connect_ws(&app.ws_address, &tokens[2], room_id).await;

    // Server should immediately send current GameState to the reconnecting player.
    let gs = recv_until(&mut reconnected, "GameState", 1_000).await;
    assert!(
        gs.is_some(),
        "reconnecting player should receive current GameState immediately"
    );

    // Other players must NOT receive a spurious PlayerJoined for the reconnect.
    for i in [0_usize, 1, 3] {
        let extra = recv_next(&mut streams[i], 300).await;
        assert!(
            extra.map(|v| v["type"] != "PlayerJoined").unwrap_or(true),
            "player {i} must not receive PlayerJoined when player 2 silently reconnects"
        );
    }
}

// ── ws_message_card_played_updates_game_state ─────────────────────────────────

#[tokio::test]
async fn ws_message_card_played_updates_game_state() {
    let app = helpers::TestApp::spawn().await;
    let (mut streams, _ids, _room) = setup_full_room(&app).await;

    // Drive through the bidding phase.
    let final_gs = complete_bidding(&mut streams).await;
    assert_eq!(
        final_gs["payload"]["game_state"]["phase"].as_str().unwrap(),
        "Playing",
        "game should be in Playing phase after all bids"
    );

    // Find which player leads the first trick.
    let current = final_gs["payload"]["game_state"]["current_player"]
        .as_u64()
        .unwrap() as usize;

    // Pick the first card from that player's hand.
    let hand = &final_gs["payload"]["game_state"]["players"][current]["hand"];
    let card = hand[0].clone();
    assert!(!card.is_null(), "current player must have cards");

    send_json(
        &mut streams[current],
        json!({ "type": "PlayCard", "payload": { "card": card } }),
    )
    .await;

    // All 4 players should receive an updated GameState; save stream 0's copy.
    let mut updated_gs = None;
    for (i, s) in streams.iter_mut().enumerate() {
        let gs = recv_until(s, "GameState", 500).await;
        assert!(
            gs.is_some(),
            "player {i} should receive GameState after card played"
        );
        if i == 0 {
            updated_gs = gs;
        }
    }

    // The current_player should have advanced.
    let new_current = updated_gs.unwrap()["payload"]["game_state"]["current_player"]
        .as_u64()
        .unwrap() as usize;
    assert_ne!(
        new_current, current,
        "current_player should advance after a card is played"
    );
}

// ── ws_full_trick_completes_correctly ─────────────────────────────────────────
// NOTE: The server currently does not emit a `TrickWon` WsMessage — it only
// broadcasts `GameState`. This test will fail until TrickWon is implemented
// in room.rs. It documents the desired contract.

#[tokio::test]
#[ignore = "server does not yet emit TrickWon message after a complete trick"]
async fn ws_full_trick_completes_correctly() {
    let app = helpers::TestApp::spawn().await;
    let (mut streams, _ids, _room) = setup_full_room(&app).await;

    let mut gs = complete_bidding(&mut streams).await;
    assert_eq!(
        gs["payload"]["game_state"]["phase"].as_str().unwrap(),
        "Playing"
    );

    // Play one complete trick (4 cards, each player in current_player order).
    for _ in 0..4 {
        let current = gs["payload"]["game_state"]["current_player"]
            .as_u64()
            .unwrap() as usize;
        let hand = &gs["payload"]["game_state"]["players"][current]["hand"];
        let card = hand[0].clone();

        send_json(
            &mut streams[current],
            json!({ "type": "PlayCard", "payload": { "card": card } }),
        )
        .await;

        // Collect the resulting GameState to know the next current_player.
        gs = recv_until(&mut streams[current], "GameState", 1_000)
            .await
            .expect("GameState after card play");
    }

    // After 4 cards, all players should receive TrickWon.
    // TODO: server doesn't emit TrickWon yet — implement in room.rs.
    for (i, s) in streams.iter_mut().enumerate() {
        let tw = recv_until(s, "TrickWon", 500).await;
        assert!(tw.is_some(), "player {i} should receive TrickWon after a complete trick");

        let tricks_won_sum: u64 = gs["payload"]["game_state"]["tricks_won"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|v| v.as_u64())
            .sum();
        assert_eq!(tricks_won_sum, 1, "exactly 1 trick should have been won");
    }
}
