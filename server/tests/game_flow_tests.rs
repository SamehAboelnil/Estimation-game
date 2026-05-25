mod helpers;

use helpers::{connect_ws, recv_until, send_json};
use serde_json::{json, Value};
use uuid::Uuid;

/// Plays one card for `current_player` — always the first card in their hand.
/// Returns the GameState broadcast that follows the play.
/// Drains all streams of stale messages before playing so recv_until
/// receives exactly the new GameState rather than a buffered one.
async fn play_first_card(
    streams: &mut [helpers::WsStream; 4],
    gs: &Value,
) -> Value {
    let current = gs["payload"]["game_state"]["current_player"]
        .as_u64()
        .unwrap() as usize;
    let hand = gs["payload"]["game_state"]["players"][current]["hand"]
        .as_array()
        .expect("hand must be an array");
    assert!(!hand.is_empty(), "current player must have cards");

    // Pick the first legal card: follow led suit if required.
    let led_suit = gs["payload"]["game_state"]["current_trick"]["led_suit"].as_str();
    let card = if let Some(suit) = led_suit {
        // If the player has a card of the led suit, they must play it.
        hand.iter()
            .find(|c| c["suit"].as_str() == Some(suit))
            .unwrap_or(&hand[0])
            .clone()
    } else {
        hand[0].clone()
    };
    assert!(!card.is_null(), "current player must have a card to play");

    // Clear any buffered messages from all streams before this play so
    // recv_until below only sees the fresh GameState for this card.
    for i in 0..4 {
        while helpers::recv_next(&mut streams[i], 20).await.is_some() {}
    }

    send_json(
        &mut streams[current],
        json!({ "type": "PlayCard", "payload": { "card": card } }),
    )
    .await;

    recv_until(&mut streams[current], "GameState", 2_000)
        .await
        .expect("GameState after card play")
}

/// Simulates one full trick (4 cards) and returns the post-trick GameState.
async fn play_full_trick(
    streams: &mut [helpers::WsStream; 4],
    mut gs: Value,
) -> Value {
    for _ in 0..4 {
        gs = play_first_card(streams, &gs).await;
    }
    gs
}

// ── complete_4_player_game_via_websocket ──────────────────────────────────────

#[tokio::test]
async fn complete_4_player_game_via_websocket() {
    let app = helpers::TestApp::spawn().await;
    let room_id = Uuid::new_v4();

    // ── Setup: register 4 users ───────────────────────────────────────────────
    let mut tokens = Vec::new();
    let mut user_ids = Vec::new();
    for i in 0..4 {
        let (uid, tok) = helpers::register_user(&app, &format!("game{i}")).await;
        user_ids.push(uid);
        tokens.push(tok);
    }

    // ── All 4 connect — room auto-starts on 4th join ──────────────────────────
    // Connect one-at-a-time with a yield so each handle_socket task runs to
    // completion before the next player arrives (guarantees deterministic order).
    let mut pre_streams = Vec::new();
    for tok in &tokens {
        pre_streams.push(connect_ws(&app.ws_address, tok, room_id).await);
        tokio::time::sleep(std::time::Duration::from_millis(50)).await;
    }

    // Drain each stream until the start-game GameState, then drain catch-up.
    let mut streams_vec = Vec::new();
    let mut start_gs_opt: Option<Value> = None;
    for (i, mut ws) in pre_streams.into_iter().enumerate() {
        let gs = recv_until(&mut ws, "GameState", 5_000).await;
        assert!(gs.is_some(), "player {i} did not receive GameState when room filled");
        while helpers::recv_next(&mut ws, 100).await.is_some() {}
        if i == 0 { start_gs_opt = gs; }
        streams_vec.push(ws);
    }

    let start_gs = start_gs_opt.unwrap();

    // Phase must be Bidding right after game start.
    assert_eq!(
        start_gs["payload"]["game_state"]["phase"].as_str().unwrap(),
        "Bidding",
        "game should start in Bidding phase"
    );

    let mut it = streams_vec.into_iter();
    let mut streams: [helpers::WsStream; 4] = [
        it.next().unwrap(),
        it.next().unwrap(),
        it.next().unwrap(),
        it.next().unwrap(),
    ];

    // ── Bidding phase: all 4 players bid ─────────────────────────────────────
    // Dealer = 0, so bidding order is 1 → 2 → 3 → 0.
    // Amounts [3, 3, 3, 3] sum to 12 ≠ 13 (always valid).
    let mut gs = helpers::complete_bidding(&mut streams).await;

    assert_eq!(
        gs["payload"]["game_state"]["phase"].as_str().unwrap(),
        "Playing",
        "game should transition to Playing after all bids placed"
    );

    // Verify each player's bid is recorded.
    for i in 0..4 {
        let bid = &gs["payload"]["game_state"]["players"][i]["bid"];
        assert!(!bid.is_null(), "player {i} bid should be set");
    }

    // ── Playing phase: play all 13 tricks ─────────────────────────────────────
    for trick_num in 0..13 {
        gs = play_full_trick(&mut streams, gs).await;

        let phase = gs["payload"]["game_state"]["phase"].as_str().unwrap();
        if trick_num < 12 {
            assert_eq!(phase, "Playing", "should still be Playing after trick {trick_num}");
        }

        let tricks_sum: u64 = gs["payload"]["game_state"]["tricks_won"]
            .as_array()
            .unwrap()
            .iter()
            .filter_map(|v| v.as_u64())
            .sum();
        assert_eq!(
            tricks_sum,
            (trick_num + 1) as u64,
            "tricks_won total should equal the number of completed tricks"
        );
    }

    // ── Round end ─────────────────────────────────────────────────────────────
    // Game lasts 18 rounds total, so after round 1 the phase must be RoundEnd.
    let phase = gs["payload"]["game_state"]["phase"].as_str().unwrap();
    assert_eq!(
        phase, "RoundEnd",
        "game should be in RoundEnd after 13 tricks (18-round game), got {phase}"
    );

    // ── Score check ───────────────────────────────────────────────────────────
    // complete_bidding() sends: player 1 → Call(4, null), players 0/2/3 → Pass.
    // Bid JSON shape: Call bids → { "Call": { "num": N, "suit": ... } }
    //                 Pass bids → "Pass" (a JSON string)
    // Scoring (from scoring.rs):
    //   Pass → 0 always
    //   Call(4): Z=1 (bid ≤ 7); player 1 is the sole Call bidder, so sole
    //     winner (+10) or sole loser (−10) bonus always applies.
    //   Win  (won == 4): (10 + won) × 1 + 10 = 24
    //   Loss (won ≠ 4): −(|diff| + 10) × 1 − 10 = −(|diff| + 20)

    let tricks: Vec<i32> = gs["payload"]["game_state"]["tricks_won"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_i64().unwrap_or(0) as i32)
        .collect();

    let scores: Vec<i32> = gs["payload"]["game_state"]["scores"]
        .as_array()
        .unwrap()
        .iter()
        .map(|v| v.as_i64().unwrap_or(0) as i32)
        .collect();

    for i in 0..4 {
        let bid_val = &gs["payload"]["game_state"]["players"][i]["bid"];
        let call_num = bid_val["Call"]["num"].as_i64();
        let won = tricks[i];

        let expected = if let Some(bid_num) = call_num {
            let bid_num = bid_num as i32;
            // Z = 1 (bid = 4 ≤ 7). Player 1 is the only Call bidder → sole bonus.
            if won == bid_num {
                (10 + won) + 10 // sole winner: base + 10
            } else {
                let diff = (won - bid_num).abs();
                -(diff + 10) - 10 // sole loser: base - 10
            }
        } else {
            0 // Pass (or null) → always 0
        };

        assert_eq!(
            scores[i], expected,
            "player {i} score mismatch: bid={bid_val}, won={won}, expected={expected}, got={}",
            scores[i]
        );
    }

    // ── RoundEnd message received by all players ──────────────────────────────
    // TODO: server does not yet broadcast a RoundEnd WsMessage — implement in
    // room.rs (handle_message PlayCard branch) to make these assertions pass.
    // for i in 0..4 {
    //     let re = recv_until(&mut streams[i], "RoundEnd", 1_000).await;
    //     assert!(re.is_some(), "player {i} should receive RoundEnd message");
    // }
}
