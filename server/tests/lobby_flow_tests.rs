//! Integration tests for the lobby join/start flow.
//!
//! Covered scenarios:
//!   1. First player to join a room receives exactly one `PlayerJoined` message.
//!   2. A reconnecting player does NOT receive an extra `PlayerJoined` broadcast
//!      (fixes the "shows 2 players on create" bug).
//!   3. When 4 players join sequentially, every player receives `GameState` and
//!      the room transitions to InGame (fixes the "game never starts" bug).
//!   4. A player that reconnects mid-game receives the current `GameState` as
//!      a catch-up message instead of a spurious `PlayerJoined`.

mod helpers;

use std::time::Duration;
use futures_util::StreamExt;
use tokio_tungstenite::{connect_async, tungstenite::Message};
use uuid::Uuid;

use helpers::{connect_ws, recv_next, recv_until, setup_full_room, TestApp};

// ── helpers ───────────────────────────────────────────────────────────────────

/// Drain all messages from `ws` that arrive within `window_ms`.
/// Returns every message received as a Vec of JSON values.
async fn drain(
    ws: &mut helpers::WsStream,
    window_ms: u64,
) -> Vec<serde_json::Value> {
    let mut msgs = Vec::new();
    while let Some(v) = recv_next(ws, window_ms).await {
        msgs.push(v);
    }
    msgs
}

/// Count messages of a given type in a slice.
fn count_type(msgs: &[serde_json::Value], t: &str) -> usize {
    msgs.iter().filter(|v| v["type"] == t).count()
}

// ── tests ─────────────────────────────────────────────────────────────────────

/// The creator of a room connects and should see exactly **one** `PlayerJoined`
/// for themselves — not two (which would happen if the server also sent one on
/// reconnect, or the client opened the socket twice).
#[tokio::test]
async fn first_player_sees_exactly_one_player_joined() {
    let app = TestApp::spawn().await;
    let (_, token) = helpers::register_user(&app, "solo").await;
    let room_id = Uuid::new_v4();

    let mut ws = connect_ws(&app.ws_address, &token, room_id).await;

    // Give the server time to process the join and send all messages.
    let msgs = drain(&mut ws, 500).await;

    assert_eq!(
        count_type(&msgs, "PlayerJoined"),
        1,
        "creator must receive exactly 1 PlayerJoined, got: {:?}",
        msgs.iter().map(|v| v["type"].as_str()).collect::<Vec<_>>()
    );
}

/// Simulating what happens when the React effect re-runs and calls connect()
/// again on the same room: the second socket (same user, same room) is treated
/// as a reconnect. The server must NOT broadcast another `PlayerJoined`.
#[tokio::test]
async fn reconnect_does_not_broadcast_player_joined() {
    let app = TestApp::spawn().await;
    let (_, token) = helpers::register_user(&app, "reconnector").await;
    let room_id = Uuid::new_v4();

    // First connection — should receive 1 PlayerJoined.
    let mut ws1 = connect_ws(&app.ws_address, &token, room_id).await;
    let msgs1 = drain(&mut ws1, 400).await;
    assert_eq!(count_type(&msgs1, "PlayerJoined"), 1, "first connect: expected 1 PlayerJoined");

    // Second connection (same user, same room — simulates effect re-run).
    let url = format!("{}/ws?token={}&room_id={}", app.ws_address, token, room_id);
    let (mut ws2, _) = connect_async(&url).await.expect("reconnect failed");

    // Drain messages that arrive on the NEW socket (catch-up only).
    let mut catchup = Vec::new();
    for _ in 0..10 {
        match tokio::time::timeout(Duration::from_millis(300), ws2.next()).await {
            Ok(Some(Ok(Message::Text(t)))) => {
                if let Ok(v) = serde_json::from_str::<serde_json::Value>(&t) {
                    catchup.push(v);
                }
            }
            _ => break,
        }
    }

    assert_eq!(
        count_type(&catchup, "PlayerJoined"),
        0,
        "reconnect must NOT send PlayerJoined, got: {:?}",
        catchup.iter().map(|v| v["type"].as_str()).collect::<Vec<_>>()
    );

    // Also verify the first socket did NOT receive a second PlayerJoined.
    let extra = drain(&mut ws1, 300).await;
    assert_eq!(
        count_type(&extra, "PlayerJoined"),
        0,
        "original socket must not receive a second PlayerJoined on peer reconnect"
    );
}

/// When 4 distinct players join the same room sequentially, the server auto-
/// starts the game and every player receives a `GameState` message.
/// This is the primary "game never starts" regression test.
#[tokio::test]
async fn four_players_join_and_all_receive_game_state() {
    let app = TestApp::spawn().await;
    let room_id = Uuid::new_v4();

    let mut streams = Vec::with_capacity(4);
    for i in 0..4_usize {
        let (_, token) = helpers::register_user(&app, &format!("player{i}")).await;
        let ws = connect_ws(&app.ws_address, &token, room_id).await;
        streams.push(ws);
        // Small yield so the server processes each join before the next arrives.
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    // Every player must receive GameState.
    for (i, ws) in streams.iter_mut().enumerate() {
        let gs = recv_until(ws, "GameState", 5_000).await;
        assert!(
            gs.is_some(),
            "player {i} did not receive GameState after room became full"
        );
    }
}

/// After all 4 players receive `GameState`, the room is `InGame`. No player
/// should see a spurious extra `PlayerJoined` that could inflate their lobby
/// counter to 5 or confuse the UI.
#[tokio::test]
async fn no_spurious_player_joined_after_game_start() {
    let app = TestApp::spawn().await;
    let (mut streams, _, _) = setup_full_room(&app).await;

    for (i, ws) in streams.iter_mut().enumerate() {
        // All catch-up has been drained by setup_full_room; nothing extra should arrive.
        let leftover = drain(ws, 200).await;
        assert_eq!(
            count_type(&leftover, "PlayerJoined"),
            0,
            "player {i} received unexpected PlayerJoined after game start: {:?}",
            leftover
        );
    }
}

/// A player that disconnects and reconnects mid-game must:
///   a) receive `GameState` as catch-up so the UI can restore itself, and
///   b) NOT cause a new `PlayerJoined` broadcast to the other players.
///      (The reconnecting player may receive catch-up `PlayerJoined` messages
///       for the *other* players — that is correct behaviour.)
#[tokio::test]
async fn reconnect_mid_game_receives_game_state() {
    let app = TestApp::spawn().await;
    let room_id = Uuid::new_v4();

    let mut tokens = Vec::with_capacity(4);
    for i in 0..4_usize {
        let (_, token) = helpers::register_user(&app, &format!("mid{i}")).await;
        tokens.push(token);
    }

    let mut streams = Vec::with_capacity(4);
    for token in &tokens {
        streams.push(connect_ws(&app.ws_address, token, room_id).await);
        tokio::time::sleep(Duration::from_millis(50)).await;
    }

    // Wait for GameState on all streams (game has started).
    for ws in streams.iter_mut() {
        recv_until(ws, "GameState", 5_000).await;
        while recv_next(ws, 100).await.is_some() {}
    }

    // Player 0 reconnects — streams[1..3] must NOT receive a new PlayerJoined.
    let url = format!("{}/ws?token={}&room_id={}", app.ws_address, tokens[0], room_id);
    let (mut reconnected, _) = connect_async(&url).await.expect("reconnect failed");

    // (a) Reconnecting player gets GameState.
    let catchup = drain(&mut reconnected, 800).await;
    assert!(
        catchup.iter().any(|v| v["type"] == "GameState"),
        "reconnecting mid-game must deliver GameState catch-up, got: {:?}",
        catchup.iter().map(|v| &v["type"]).collect::<Vec<_>>()
    );

    // (b) Other already-connected players must NOT get an extra PlayerJoined.
    for (i, s) in streams.iter_mut().enumerate().skip(1) {
        let extra = drain(s, 300).await;
        assert_eq!(
            count_type(&extra, "PlayerJoined"),
            0,
            "player {i} must not receive PlayerJoined when player 0 reconnects, got: {:?}",
            extra
        );
    }
}
