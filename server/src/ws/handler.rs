//! WebSocket endpoint: authenticates the JWT, attaches the socket to a seat the user already
//! reserved over REST, and relays `ClientMsg`/`ServerMsg` to and from the room actor.
use axum::{
    extract::{
        ws::{CloseFrame, Message, WebSocket, WebSocketUpgrade},
        Extension, Query, State,
    },
    response::IntoResponse,
};
use futures_util::{sink::SinkExt, stream::StreamExt};
use serde::Deserialize;
use std::sync::{
    atomic::{AtomicBool, AtomicU16, AtomicU64, Ordering},
    Arc,
};
use tokio::sync::{mpsc, oneshot};
use uuid::Uuid;
use crate::{
    auth::jwt,
    room::{Conn, RoomCmd},
    state::AppState,
    ws::heartbeat::{Liveness, Tick},
    ws::protocol::{ClientMsg, ErrorMsg, ServerMsg},
};

static NEXT_CONN_ID: AtomicU64 = AtomicU64::new(1);

/// Close code sent to a connection replaced by a newer one of the same user (e.g. a second tab).
/// The client treats it as terminal and does not reconnect, so two tabs never ping-pong.
pub const CLOSE_REPLACED: u16 = 4001;

/// Close code sent to a connection whose account was suspended or deleted. Final: the client does not reconnect.
pub const CLOSE_SUSPENDED: u16 = 4003;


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
            if let Err(e) = crate::auth::gate(&state.pool, claims.sub).await {
                return e.into_response();
            }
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
) -> impl IntoResponse {
    let interval = state.timings.heartbeat;
    ws.on_upgrade(move |socket| handle_socket(socket, state, user_id, params.room_id, interval))
}

fn error_msg(code: &str, message: &str) -> ServerMsg {
    ServerMsg::Error(ErrorMsg { code: code.to_string(), message: message.to_string() })
}

/// How long a connection ended by the room waits for the client's Close before the socket is dropped.
const CLOSE_GRACE: std::time::Duration = std::time::Duration::from_secs(2);

/// Sends one error frame, closes the socket, then reads and discards frames until the client's
/// Close (or the stream ends), bounded by `CLOSE_GRACE`, so a client writing meanwhile does not
/// provoke a TCP reset that discards the error frame it has not read yet.
async fn reject(mut socket: WebSocket, code: &str, message: &str) {
    let socket = &mut socket;
    let _ = tokio::time::timeout(CLOSE_GRACE, async {
        if let Ok(json) = serde_json::to_string(&error_msg(code, message)) {
            let _ = socket.send(Message::Text(json)).await;
        }
        let _ = socket.close().await;
    })
    .await;
    let _ = tokio::time::timeout(CLOSE_GRACE, async {
        while let Some(Ok(frame)) = socket.recv().await {
            if matches!(frame, Message::Close(_)) {
                break;
            }
        }
    })
    .await;
}

async fn handle_socket(
    socket: WebSocket,
    state: AppState,
    user_id: Uuid,
    room_id: Uuid,
    interval: std::time::Duration,
) {
    let handle = state.rooms.read().await.get(&room_id).cloned();
    let Some(handle) = handle else {
        return reject(socket, "NOT_IN_ROOM", "no such room").await;
    };

    let (tx, mut rx) = mpsc::unbounded_channel::<ServerMsg>();
    let conn_id = NEXT_CONN_ID.fetch_add(1, Ordering::Relaxed);
    let (reply, reply_rx) = oneshot::channel();
    let replaced = Arc::new(AtomicU16::new(0));
    let cmd = RoomCmd::Connect { user_id, conn: Conn { id: conn_id, tx: tx.clone(), replaced: replaced.clone() }, reply };
    let seated = handle.tx.send(cmd).await.is_ok() && matches!(reply_rx.await, Ok(Ok(_)));
    if !seated {
        return reject(socket, "NOT_IN_ROOM", "you do not hold a seat in this room").await;
    }
    // A suspend may have committed between the upgrade check and the seat: ask again now that the
    // connection is attached, and have the room end it if so (closes the race with `end_sessions`).
    if crate::auth::gate(&state.pool, user_id).await.is_err() {
        let _ = handle.tx.send(RoomCmd::Kick { user_id }).await;
        return reject(socket, "ACCOUNT_SUSPENDED", "This account is suspended.").await;
    }

    let _ws_count = crate::metrics::WsGuard::open();
    let (mut ws_tx, mut ws_rx) = socket.split();

    // Writer: ends when the actor drops its sender (e.g. a newer connection replaced this one).
    // The writer also sends heartbeat pings and ends (closing the socket) on `Tick::Drop`.
    let liveness = Arc::new(std::sync::Mutex::new(Liveness::new()));
    let writer_liveness = liveness.clone();
    // Set by the writer once the room ended this connection; the reader then ignores all but Close.
    let room_ended_flag = Arc::new(AtomicBool::new(false));
    let writer_flag = room_ended_flag.clone();
    let interval = interval.max(std::time::Duration::from_millis(1));
    // The writer returns true when the room ended the connection (its sender was dropped), false
    // when the peer died or a write failed.
    let mut send_task = tokio::spawn(async move {
        let mut room_ended = false;
        let mut ticker = tokio::time::interval_at(tokio::time::Instant::now() + interval, interval);
        loop {
            tokio::select! {
                msg = rx.recv() => {
                    let Some(msg) = msg else {
                        room_ended = true;
                        writer_flag.store(true, Ordering::SeqCst);
                        break;
                    };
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
        let code = replaced.load(Ordering::SeqCst);
        if room_ended && code != 0 {
            let reason = if code == CLOSE_SUSPENDED { "account suspended" } else { "replaced by a newer connection" };
            let frame = CloseFrame { code, reason: reason.into() };
            let _ = ws_tx.send(Message::Close(Some(frame))).await;
        }
        let _ = ws_tx.close().await;
        room_ended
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
            // A connection the room has ended must not act (or Leave) for its user.
            if room_ended_flag.load(Ordering::SeqCst) {
                continue;
            }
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
        ended = &mut send_task => {
            // The room closed this connection (replaced by a newer one, or Leave). Keep reading
            // for a moment so a frame the client sends meanwhile does not provoke a TCP reset that
            // discards the final frames it has not read yet; the client's Close ends the reader.
            if matches!(ended, Ok(true)) {
                let _ = tokio::time::timeout(CLOSE_GRACE, &mut recv_task).await;
            }
            recv_task.abort();
        }
        _ = &mut recv_task => send_task.abort(),
    }

    let _ = handle.tx.send(RoomCmd::Disconnect { user_id, conn_id }).await;
}
