//! Integration tests for the bot auto-fill timer.
//!
//! Verifies that when a room has empty slots, `schedule_bot_fill` fires after
//! the configured delay, fills them with bots, and `start_game` is called —
//! resulting in every connected human receiving a `GameState` message.
//!
//! The timer delay is set to 2 seconds (instead of 60) so the test runs fast.

use std::{collections::HashMap, sync::Arc, time::Duration};

use futures_util::{SinkExt, StreamExt};
use serde_json::{json, Value};
use sqlx::postgres::PgPool;
use tokio::net::TcpListener;
use tokio::sync::RwLock;
use tokio_tungstenite::{connect_async, tungstenite::Message};
use uuid::Uuid;

use server::{auth::jwt, config::Config, create_app, state::AppState};
use server::ws::messages::SlotOccupant;
use server::ws::room::{PlayerSession, Room};

mod helpers;

const JWT_SECRET: &str = "test_secret_32_bytes_padding_xxxx";

fn make_test_state() -> AppState {
    let pool = PgPool::connect_lazy(
        &helpers::test_database_url(),
    )
    .expect("connect_lazy failed");
    let redis = redis::Client::open(helpers::test_redis_url().as_str()).expect("invalid redis url");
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

/// Reads frames from `ws` until a `GameState` message arrives or `timeout_ms` elapses.
async fn wait_for_game_state(
    ws: &mut tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    timeout_ms: u64,
) -> bool {
    let deadline =
        tokio::time::Instant::now() + Duration::from_millis(timeout_ms);
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            return false;
        }
        match tokio::time::timeout(remaining, ws.next()).await {
            Ok(Some(Ok(Message::Text(text)))) => {
                let v: serde_json::Value =
                    serde_json::from_str(&text).unwrap_or(serde_json::Value::Null);
                if v["type"] == "GameState" {
                    return true;
                }
            }
            Ok(None) | Err(_) => return false,
            _ => continue,
        }
    }
}

/// Drains incoming frames until one with `"type" == target_type` arrives or timeout elapses.
async fn wait_for_message(
    ws: &mut tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    target_type: &str,
    timeout_ms: u64,
) -> Option<Value> {
    let deadline = tokio::time::Instant::now() + Duration::from_millis(timeout_ms);
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() { return None; }
        match tokio::time::timeout(remaining, ws.next()).await {
            Ok(Some(Ok(Message::Text(text)))) => {
                let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
                if v["type"] == target_type { return Some(v); }
            }
            Ok(None) | Err(_) => return None,
            _ => continue,
        }
    }
}

/// Reads GameState messages until it's the human's turn (current_player==0) or
/// the round/game has ended. Bots now play with delays, so multiple broadcasts
/// arrive between each human action.
async fn wait_for_human_turn(
    ws: &mut tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    timeout_ms: u64,
) -> Option<Value> {
    let deadline = tokio::time::Instant::now() + Duration::from_millis(timeout_ms);
    loop {
        let remaining = deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() { return None; }
        match tokio::time::timeout(remaining, ws.next()).await {
            Ok(Some(Ok(Message::Text(text)))) => {
                let v: Value = serde_json::from_str(&text).unwrap_or(Value::Null);
                if v["type"] != "GameState" { continue; }
                let phase = v["payload"]["game_state"]["phase"].as_str().unwrap_or("");
                if phase == "RoundEnd" || phase == "GameEnd" { return Some(v); }
                if v["payload"]["game_state"]["current_player"].as_u64() == Some(0) {
                    return Some(v);
                }
            }
            Ok(None) | Err(_) => return None,
            _ => continue,
        }
    }
}

/// Sends a JSON value as a text frame.
async fn send_ws(
    ws: &mut tokio_tungstenite::WebSocketStream<
        tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>,
    >,
    msg: Value,
) {
    ws.send(Message::Text(serde_json::to_string(&msg).unwrap()))
        .await
        .expect("WS send failed");
}

/// A single human is in a room; after 2 s the bot-fill timer fires, fills the
/// remaining 3 slots with bots, and the game starts. The human must receive
/// a `GameState` message.
#[tokio::test]
async fn bot_fill_starts_game_with_one_human() {
    let state = make_test_state();
    let room_id = Uuid::new_v4();
    let creator_id = Uuid::new_v4();

    // Pre-insert a room that has 1 human (slot 0) and a 2-second bot-fill timer.
    // We add a dummy PlayerSession so that when the WS handler sees creator_id
    // already in room.order it takes the reconnect path and updates the sender.
    {
        let mut rooms = state.rooms.write().await;
        let (dummy_tx, _dummy_rx) = tokio::sync::mpsc::unbounded_channel();
        let mut room = Room::new(room_id, "Bot Test".into(), false, creator_id, 10, true);
        room.slots[0] = SlotOccupant::Human {
            user_id: creator_id,
            username: "Player1".into(),
        };
        room.order.push(creator_id);
        room.players.insert(
            creator_id,
            PlayerSession {
                user_id: creator_id,
                username: "Player1".into(),
                sender: dummy_tx,
                connected: false,
            },
        );
        // 2-second delay so the test finishes quickly.
        room.schedule_bot_fill(room_id, state.rooms.clone(), 2);
        rooms.insert(room_id, room);
    }

    // Bind a free port and serve the app (shares the same rooms Arc).
    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        axum::serve(listener, create_app(state).into_make_service())
            .await
            .unwrap();
    });

    // Connect the human over WebSocket.
    let token = make_token(creator_id);
    let url = format!("ws://127.0.0.1:{port}/ws?token={token}&room_id={room_id}");
    let (mut ws, _) = connect_async(&url).await.expect("WS connect failed");

    // Wait up to 10 s: 2s bot fill + 3s countdown + buffer.
    let started = wait_for_game_state(&mut ws, 10_000).await;
    assert!(
        started,
        "Human should receive GameState after bot-fill timer fires and game starts"
    );
}

/// Two humans are in a room; after 2 s the bot-fill timer fires for the 2
/// remaining empty slots. Both humans must receive a `GameState` message.
#[tokio::test]
async fn bot_fill_starts_game_with_two_humans() {
    let state = make_test_state();
    let room_id = Uuid::new_v4();
    let ids: [Uuid; 2] = [Uuid::new_v4(), Uuid::new_v4()];

    {
        let mut rooms = state.rooms.write().await;
        let mut room = Room::new(room_id, "Bot Test 2".into(), false, ids[0], 10, true);
        for (i, &uid) in ids.iter().enumerate() {
            let (dummy_tx, _) = tokio::sync::mpsc::unbounded_channel();
            room.slots[i] = SlotOccupant::Human {
                user_id: uid,
                username: format!("Player{}", i + 1),
            };
            room.order.push(uid);
            room.players.insert(
                uid,
                PlayerSession {
                    user_id: uid,
                    username: format!("Player{}", i + 1),
                    sender: dummy_tx,
                    connected: false,
                },
            );
        }
        room.schedule_bot_fill(room_id, state.rooms.clone(), 2);
        rooms.insert(room_id, room);
    }

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        axum::serve(listener, create_app(state).into_make_service())
            .await
            .unwrap();
    });

    // Connect both humans.
    let mut streams = Vec::new();
    for &uid in &ids {
        let token = make_token(uid);
        let url = format!("ws://127.0.0.1:{port}/ws?token={token}&room_id={room_id}");
        let (ws, _) = connect_async(&url).await.expect("WS connect failed");
        streams.push(ws);
        tokio::time::sleep(Duration::from_millis(30)).await;
    }

    for (i, ws) in streams.iter_mut().enumerate() {
        let started = wait_for_game_state(ws, 10_000).await;
        assert!(started, "Player {i} should receive GameState after bot fill");
    }
}

/// Full integration: 1 human joins, bots auto-fill after 2 s, game starts,
/// human bids and plays all 13 tricks, round ends in `RoundEnd` phase.
///
/// The human is always slot 0 (dealer = 0 → bidding order 1→2→3→0).
/// Bots 1/2/3 auto-bid in `start_round()` before the server pauses for the
/// human's bid. After the human bids, bots auto-advance card play every time
/// the server broadcasts a `GameState` — so the human's stream only receives
/// messages when it is slot 0's turn to act.
#[tokio::test]
async fn bot_fill_game_plays_full_round() {
    let state = make_test_state();
    let room_id = Uuid::new_v4();
    let human_id = Uuid::new_v4();

    // Pre-insert room with 1 human and a 2-second bot-fill timer.
    {
        let mut rooms = state.rooms.write().await;
        let (dummy_tx, _dummy_rx) = tokio::sync::mpsc::unbounded_channel();
        let mut room = Room::new(room_id, "Bot Full Game".into(), false, human_id, 10, false);
        room.slots[0] = SlotOccupant::Human {
            user_id: human_id,
            username: "Human".into(),
        };
        room.order.push(human_id);
        room.players.insert(
            human_id,
            PlayerSession {
                user_id: human_id,
                username: "Human".into(),
                sender: dummy_tx,
                connected: false,
            },
        );
        room.schedule_bot_fill(room_id, state.rooms.clone(), 2);
        rooms.insert(room_id, room);
    }

    let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    tokio::spawn(async move {
        axum::serve(listener, create_app(state).into_make_service())
            .await
            .unwrap();
    });

    let token = make_token(human_id);
    let url = format!("ws://127.0.0.1:{port}/ws?token={token}&room_id={room_id}");
    let (mut ws, _) = connect_async(&url).await.expect("WS connect failed");

    // ── Wait for the initial GameState (bot fill + 3s countdown ≈ 5s) ─────────
    // At this point the game is in Bidding phase. Bots 1/2/3 have already auto-bid
    // in `start_round()`, so current_player == 0 (human's turn).
    let gs = wait_for_message(&mut ws, "GameState", 10_000)
        .await
        .expect("Human should receive GameState when game starts");

    assert_eq!(
        gs["payload"]["game_state"]["phase"].as_str().unwrap(),
        "Bidding",
        "game should start in Bidding phase"
    );
    assert_eq!(
        gs["payload"]["game_state"]["current_player"].as_u64().unwrap(),
        0,
        "human (slot 0) should be the last to bid (dealer = 0)"
    );

    // ── Human bids Pass (simple — let bots handle the Call) ───────────────────
    send_ws(&mut ws, json!({
        "type": "PlaceBid",
        "payload": { "bid": "Pass" }
    }))
    .await;

    // Bots now play with per-card delays and individual broadcasts. Wait until it's
    // the human's turn (current_player==0) or the phase transitions to Playing.
    let mut gs = wait_for_human_turn(&mut ws, 15_000)
        .await
        .expect("GameState with human's turn after bidding");

    assert_eq!(
        gs["payload"]["game_state"]["phase"].as_str().unwrap(),
        "Playing",
        "game should transition to Playing after all bids placed"
    );

    // ── Play 13 tricks ─────────────────────────────────────────────────────────
    // After each human card, bots play one card at a time (each with a ~900ms delay)
    // and broadcast individually. We wait until current_player==0 or round ends.
    for trick_num in 0..13 {
        let phase = gs["payload"]["game_state"]["phase"].as_str().unwrap_or("");
        if phase == "RoundEnd" || phase == "GameEnd" {
            break;
        }

        assert_eq!(
            gs["payload"]["game_state"]["current_player"].as_u64().unwrap(),
            0,
            "should be human's turn before playing (trick {trick_num})"
        );

        // Pick a legal card for the human (follow led suit when required).
        let hand = gs["payload"]["game_state"]["players"][0]["hand"]
            .as_array()
            .expect("human hand must be an array");
        assert!(!hand.is_empty(), "human must have cards in trick {trick_num}");

        let led_suit = gs["payload"]["game_state"]["current_trick"]["led_suit"].as_str();
        let card = if let Some(suit) = led_suit {
            hand.iter()
                .find(|c| c["suit"].as_str() == Some(suit))
                .unwrap_or(&hand[0])
                .clone()
        } else {
            hand[0].clone()
        };

        send_ws(&mut ws, json!({
            "type": "PlayCard",
            "payload": { "card": card }
        }))
        .await;

        // Bots play one card at a time. Wait until human's turn or round ends.
        // Timeout is generous to account for up to 3 bot plays × 900ms each.
        gs = wait_for_human_turn(&mut ws, 15_000)
            .await
            .unwrap_or_else(|| panic!("Expected human turn or round end after trick {trick_num}"));
    }

    assert_eq!(
        gs["payload"]["game_state"]["phase"].as_str().unwrap(),
        "RoundEnd",
        "game should reach RoundEnd after 13 tricks"
    );

    // Verify basic score sanity: Pass players score 0; Call player (one of the bots)
    // has a non-zero score reflecting their bid outcome.
    let scores: Vec<i32> = gs["payload"]["game_state"]["scores"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_i64().unwrap_or(0) as i32)
        .collect();
    assert_eq!(scores.len(), 4, "must have 4 scores");
    // Human (Pass) always scores 0.
    assert_eq!(scores[0], 0, "human (Pass) should score 0");
    // At least one bot bid Call — their score must be non-zero.
    assert!(
        scores[1..].iter().any(|&s| s != 0),
        "at least one bot should have a non-zero score"
    );
}
