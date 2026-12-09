//! WebSocket endpoint: authenticates the JWT, attaches the socket to a seat the user already
//! reserved over REST, and relays `ClientMsg`/`ServerMsg` to and from the room actor.
use axum::{
    extract::{
        ws::{Message, WebSocket, WebSocketUpgrade},
        Extension, Query, State,
    },
    response::IntoResponse,
};
use futures_util::{sink::SinkExt, stream::StreamExt};
use serde::Deserialize;
use std::sync::atomic::{AtomicU64, Ordering};
use tokio::sync::{mpsc, oneshot};
use uuid::Uuid;
use crate::{
    auth::jwt,
    room::{Conn, RoomCmd},
    state::AppState,
    ws::heartbeat::{HeartbeatConfig, Liveness, Tick},
    ws::protocol::{ClientMsg, ErrorMsg, ServerMsg},
};

static NEXT_CONN_ID: AtomicU64 = AtomicU64::new(1);

/// Query string of `GET /ws`.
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
pub async fn ws_handler(
    ws: WebSocketUpgrade,
    Extension(user_id): Extension<Uuid>,
    Query(params): Query<WsQuery>,
    State(state): State<AppState>,
    heartbeat: Option<Extension<HeartbeatConfig>>,
) -> impl IntoResponse {
    let hb = heartbeat.map(|Extension(c)| c).unwrap_or_default();
    ws.on_upgrade(move |socket| handle_socket(socket, state, user_id, params.room_id, hb))
}

fn error_msg(code: &str, message: &str) -> ServerMsg {
    ServerMsg::Error(ErrorMsg { code: code.to_string(), message: message.to_string() })
}

/// Sends one error frame and closes the socket.
async fn reject(mut socket: WebSocket, code: &str, message: &str) {
    if let Ok(json) = serde_json::to_string(&error_msg(code, message)) {
        let _ = socket.send(Message::Text(json)).await;
    }
    let _ = socket.close().await;
}

async fn handle_socket(
    socket: WebSocket,
    state: AppState,
    user_id: Uuid,
    room_id: Uuid,
    hb: HeartbeatConfig,
) {
    let handle = state.rooms.read().await.get(&room_id).cloned();
    let Some(handle) = handle else {
        return reject(socket, "NOT_IN_ROOM", "no such room").await;
    };

    let (tx, mut rx) = mpsc::unbounded_channel::<ServerMsg>();
    let conn_id = NEXT_CONN_ID.fetch_add(1, Ordering::Relaxed);
    let (reply, reply_rx) = oneshot::channel();
    let cmd = RoomCmd::Connect { user_id, conn: Conn { id: conn_id, tx: tx.clone() }, reply };
    let seated = handle.tx.send(cmd).await.is_ok() && matches!(reply_rx.await, Ok(Ok(_)));
    if !seated {
        return reject(socket, "NOT_IN_ROOM", "you do not hold a seat in this room").await;
    }

    let (mut ws_tx, mut ws_rx) = socket.split();

    // Writer: ends when the actor drops its sender (e.g. a newer connection replaced this one).
    // The writer also sends heartbeat pings and ends (closing the socket) on `Tick::Drop`.
    let liveness = std::sync::Arc::new(std::sync::Mutex::new(Liveness::new()));
    let writer_liveness = liveness.clone();
    let interval = hb.interval.max(std::time::Duration::from_millis(1));
    let mut send_task = tokio::spawn(async move {
        let mut ticker = tokio::time::interval_at(tokio::time::Instant::now() + interval, interval);
        loop {
            tokio::select! {
                msg = rx.recv() => {
                    let Some(msg) = msg else { break };
                    let Ok(json) = serde_json::to_string(&msg) else { continue };
                    if ws_tx.send(Message::Text(json)).await.is_err() {
                        break;
                    }
                }
                _ = ticker.tick() => {
                    let tick = match writer_liveness.lock() {
                        Ok(mut l) => l.on_tick(),
                        Err(_) => Tick::Drop,
                    };
                    match tick {
                        Tick::Ping => {
                            if ws_tx.send(Message::Ping(Vec::new())).await.is_err() {
                                break;
                            }
                        }
                        Tick::Drop => break,
                    }
                }
            }
        }
        let _ = ws_tx.close().await;
    });

    // Reader: a weak sender, so only the actor keeps the writer alive.
    let weak = tx.downgrade();
    drop(tx);
    let room_tx = handle.tx.clone();
    let mut recv_task = tokio::spawn(async move {
        while let Some(Ok(frame)) = ws_rx.next().await {
            if let Ok(mut l) = liveness.lock() {
                l.on_frame();
            }
            let text = match frame {
                Message::Text(t) => t,
                Message::Close(_) => break,
                _ => continue,
            };
            match serde_json::from_str::<ClientMsg>(&text) {
                Ok(msg) => {
                    if room_tx.send(RoomCmd::Client { user_id, msg }).await.is_err() {
                        break;
                    }
                }
                Err(e) => {
                    if let Some(tx) = weak.upgrade() {
                        let _ = tx.send(error_msg("BAD_MESSAGE", &e.to_string()));
                    }
                }
            }
        }
    });

    tokio::select! {
        _ = &mut send_task => recv_task.abort(),
        _ = &mut recv_task => send_task.abort(),
    }

    let _ = handle.tx.send(RoomCmd::Disconnect { user_id, conn_id }).await;
}
