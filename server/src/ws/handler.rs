use axum::{
    extract::{
        ws::{WebSocket, WebSocketUpgrade},
        Extension, Query, State,
    },
    response::IntoResponse,
};
use serde::Deserialize;
use tokio::sync::mpsc;
use uuid::Uuid;
use crate::{
    auth::jwt,
    state::AppState,
    ws::messages::{
        PlayerJoinedRoomPayload, PlayerPayload, RoomStartingPayload, WsMessage,
    },
    ws::room::RoomStatus,
};

#[derive(Deserialize)]
pub struct WsQuery {
    pub token: String,
    pub room_id: Uuid,
}

/// Middleware: validates the `token` query param as a JWT and injects the
/// user's UUID into request extensions. Returns 401 before the WebSocket
/// upgrade is attempted, so callers always see 401 (not 400) for bad tokens.
pub async fn jwt_auth_middleware(
    State(state): State<AppState>,
    Query(params): Query<WsQuery>,
    mut req: axum::http::Request<axum::body::Body>,
    next: axum::middleware::Next,
) -> axum::response::Response {
    match jwt::verify(&params.token, &state.cfg.jwt_secret) {
        Ok(claims) => {
            req.extensions_mut().insert(claims.sub);
            next.run(req).await
        }
        Err(_) => (axum::http::StatusCode::UNAUTHORIZED, "Invalid token").into_response(),
    }
}

/// `GET /ws?token=<jwt>&room_id=<uuid>` — upgrades to a WebSocket connection.
/// JWT is already validated by `jwt_auth_middleware`; user_id comes from extensions.
pub async fn ws_handler(
    ws: WebSocketUpgrade,
    Extension(user_id): Extension<Uuid>,
    Query(params): Query<WsQuery>,
    State(state): State<AppState>,
) -> impl IntoResponse {
    ws.on_upgrade(move |socket| handle_socket(socket, state, user_id, params.room_id))
}

async fn handle_socket(socket: WebSocket, state: AppState, user_id: Uuid, room_id: Uuid) {
    use axum::extract::ws::Message;
    use futures_util::{sink::SinkExt, stream::StreamExt};

    let (mut ws_tx, mut ws_rx) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<WsMessage>();

    // Fetch username from DB (best-effort).
    let username = {
        let row = crate::db::users::get_by_id(&state.pool, user_id).await;
        row.ok().flatten().map(|r| r.username).unwrap_or_else(|| user_id.to_string())
    };

    // Register player and collect catch-up info while holding the write lock.
    let (catchup, should_start_countdown) = {
        let mut rooms = state.rooms.write().await;
        let room = rooms.entry(room_id).or_insert_with(|| {
            crate::ws::room::Room::new(room_id, "Game Room".into(), false, user_id, 10, true)
        });

        let is_reconnect = room.order.contains(&user_id);

        if is_reconnect {
            room.reconnect_player(user_id, tx.clone());
        } else if let Err(_) = room.add_player(user_id, username.clone(), tx.clone()) {
            return; // Room full.
        }

        // Build catch-up list sent only to the joining/reconnecting player.
        let mut catchup_msgs: Vec<WsMessage> = Vec::new();

        if is_reconnect {
            // Always send the current room state so the (re)connecting player
            // sees up-to-date slots (important for the creator's first WS connect
            // after calling POST /rooms).
            catchup_msgs.push(WsMessage::RoomState(
                crate::ws::messages::RoomStatePayload {
                    room_id: room.id,
                    slots: room.slots.to_vec(),
                    status: room.status.as_str().to_string(),
                    invite_code: room.invite_code.clone(),
                },
            ));
            if let Some(gs) = &room.game_state {
                catchup_msgs.push(WsMessage::GameState(
                    crate::ws::messages::GameStatePayload {
                        room_id: room.id,
                        game_state: serde_json::to_value(gs).unwrap_or_default(),
                    },
                ));
            }
            // Send chat history on reconnect.
            if !room.chat_history.is_empty() {
                catchup_msgs.push(WsMessage::ChatHistory(
                    crate::ws::messages::ChatHistoryPayload {
                        messages: room.chat_history.clone(),
                    },
                ));
            }
        } else {
            // New join: broadcast arrival to everyone (including the joiner).
            let slot = room.slot_of(user_id).unwrap_or(0);
            room.broadcast(WsMessage::PlayerJoinedRoom(PlayerJoinedRoomPayload {
                room_id: room.id,
                slot,
                user_id,
                username: username.clone(),
            }));
            // Also send legacy PlayerJoined for game compatibility.
            let pos = room.order.iter().position(|u| *u == user_id).unwrap_or(0);
            room.broadcast(WsMessage::PlayerJoined(PlayerPayload {
                id: user_id,
                username: username.clone(),
                position: pos as u8,
            }));

            // Broadcast updated room state.
            room.broadcast_room_state();

            // Send catch-up: all existing players to the new joiner.
            let catch_players: Vec<WsMessage> = room
                .order
                .iter()
                .enumerate()
                .filter(|(_, &uid)| uid != user_id && uid != Uuid::nil())
                .map(|(slot_idx, &uid)| {
                    let uname = room
                        .players
                        .get(&uid)
                        .map(|s| s.username.clone())
                        .unwrap_or_else(|| uid.to_string());
                    WsMessage::PlayerJoined(PlayerPayload {
                        id: uid,
                        username: uname,
                        position: slot_idx as u8,
                    })
                })
                .collect();
            catchup_msgs.extend(catch_players);
            // Send chat history to the new joiner.
            if !room.chat_history.is_empty() {
                catchup_msgs.push(WsMessage::ChatHistory(
                    crate::ws::messages::ChatHistoryPayload {
                        messages: room.chat_history.clone(),
                    },
                ));
            }
        }

        // Check if we should start the countdown (room just became full).
        let should_start = !is_reconnect
            && room.is_full()
            && room.status == RoomStatus::Waiting;

        if should_start {
            room.status = RoomStatus::Starting;
            room.broadcast(WsMessage::RoomStarting(RoomStartingPayload {
                room_id: room.id,
                countdown_seconds: 3,
            }));
        }

        (catchup_msgs, should_start)
    };

    // Send catch-up messages directly to this player's socket channel.
    for msg in catchup {
        let _ = tx.send(msg);
    }

    // If room is full, schedule game start after 3-second countdown.
    if should_start_countdown {
        let state_clone = state.clone();
        tokio::spawn(async move {
            tokio::time::sleep(std::time::Duration::from_secs(3)).await;
            let bot_play_needed = {
                let mut rooms = state_clone.rooms.write().await;
                if let Some(room) = rooms.get_mut(&room_id) {
                    if room.status == RoomStatus::Starting {
                        let _ = room.start_game();
                    }
                    room.bot_play_needed().is_some()
                } else {
                    false
                }
            };
            if bot_play_needed {
                crate::ws::room::Room::schedule_ai_plays(room_id, state_clone.rooms.clone());
            }
        });
    }

    // Task: forward outgoing messages to WebSocket.
    let mut send_task = tokio::spawn(async move {
        while let Some(msg) = rx.recv().await {
            let json = match serde_json::to_string(&msg) {
                Ok(j) => j,
                Err(_) => continue,
            };
            if ws_tx.send(Message::Text(json)).await.is_err() {
                break;
            }
        }
    });

    // Task: read incoming WebSocket messages and route to room.
    let state_recv = state.clone();
    let mut recv_task = tokio::spawn(async move {
        while let Some(Ok(msg)) = ws_rx.next().await {
            let text = match msg {
                Message::Text(t) => t,
                Message::Close(_) => break,
                _ => continue,
            };
            let ws_msg: WsMessage = match serde_json::from_str(&text) {
                Ok(m) => m,
                Err(_) => continue,
            };
            let (xp_awards, needs_bot_play) = {
                let mut rooms = state_recv.rooms.write().await;
                let xp = rooms.get_mut(&room_id).and_then(|r| r.handle_message(user_id, ws_msg));
                let bot = rooms.get(&room_id).map(|r| r.bot_play_needed().is_some()).unwrap_or(false);
                (xp, bot)
            };
            if needs_bot_play {
                crate::ws::room::Room::schedule_ai_plays(room_id, state_recv.rooms.clone());
            }
            // Persist XP outside the rooms lock to avoid holding it during DB I/O.
            if let Some(awards) = xp_awards {
                for (uid, xp) in awards {
                    let _ = crate::db::users::award_xp(&state_recv.pool, uid, xp).await;
                }
            }
        }
    });

    tokio::select! {
        _ = &mut send_task => recv_task.abort(),
        _ = &mut recv_task => send_task.abort(),
    }

    // Mark player disconnected, notify room, handle bot-fill if in-progress.
    let mut rooms = state.rooms.write().await;
    if let Some(room) = rooms.get_mut(&room_id) {
        let slot = room.slot_of(user_id);
        room.remove_player(user_id);
        room.broadcast(WsMessage::PlayerLeft { player_id: user_id });
        if let Some(s) = slot {
            use crate::ws::messages::PlayerLeftRoomPayload;
            room.broadcast(WsMessage::PlayerLeftRoom(PlayerLeftRoomPayload {
                room_id,
                slot: s,
            }));
            room.broadcast_room_state();
        }
    }
}
