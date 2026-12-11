//! Room REST endpoints (AD22). Identity comes from the JWT (`AuthUser`); the actor owns all
//! seating rules, so these handlers only translate between HTTP and `RoomCmd`.
use axum::{
    extract::{Path, State},
    Json,
};
use rand::distributions::Alphanumeric;
use rand::{thread_rng, Rng};
use serde::Deserialize;
use serde_json::{json, Value};
use tokio::sync::oneshot;
use uuid::Uuid;
use crate::{
    auth::AuthUser,
    db,
    error::AppError,
    results::GameTag,
    room::{spawn_room, JoinError, RoomCmd, RoomConfig, RoomDeps, RoomHandle, RoomSummary, SeatUser, SeedSource},
    state::AppState,
    ws::protocol::RoomStatus,
};

// ── Request bodies ────────────────────────────────────────────────────────────

/// Body of `POST /rooms`. Unknown fields (legacy `username`, `user_id`) are ignored.
#[derive(Deserialize)]
pub struct CreateRoomBody {
    #[serde(default)]
    pub is_private: bool,
    #[serde(default = "default_turn_seconds")]
    pub turn_seconds: u16,
}

fn default_turn_seconds() -> u16 { 10 }

/// Turn lengths a room may be created with.
const VALID_TURN_SECONDS: [u16; 4] = [5, 10, 15, 30];

/// Body of the join-by-code endpoints.
#[derive(Deserialize)]
pub struct JoinByCodeBody {
    pub invite_code: String,
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/// Generate a single `XXX-XXX` invite code (3 uppercase alphanum + dash + 3).
fn generate_invite_code() -> String {
    let part = || {
        thread_rng()
            .sample_iter(&Alphanumeric)
            .take(3)
            .map(char::from)
            .collect::<String>()
            .to_uppercase()
    };
    format!("{}-{}", part(), part())
}

/// Snapshot of every live room's summary.
pub(crate) async fn summaries(state: &AppState) -> Vec<(RoomHandle, RoomSummary)> {
    let rooms = state.rooms.read().await;
    rooms.values().map(|h| (h.clone(), h.summary.borrow().clone())).collect()
}

/// Generate an invite code that no live room uses.
async fn generate_unique_invite_code(state: &AppState) -> String {
    loop {
        let code = generate_invite_code();
        let taken = summaries(state).await.iter().any(|(_, s)| s.invite_code.as_deref() == Some(&code));
        if !taken { return code; }
    }
}

/// Loads the caller as a seatable user; a token for a deleted account is a 401.
pub(crate) async fn seat_user(state: &AppState, user_id: Uuid) -> Result<SeatUser, AppError> {
    let row = db::users::get_by_id(&state.pool, user_id).await?.ok_or(AppError::Unauthorized)?;
    let beta = db::users::has_beta_access(&state.pool, user_id).await?;
    let avatar = crate::avatar::of(&row.avatar_config, user_id);
    Ok(SeatUser { user_id, username: row.username, beta, avatar })
}

async fn handle_of(state: &AppState, room_id: Uuid) -> Result<RoomHandle, AppError> {
    state.rooms.read().await.get(&room_id).cloned().ok_or(AppError::NotFound)
}

/// Asks the actor to seat `user`; a vanished actor counts as `Closed`.
async fn join_room(handle: &RoomHandle, user: SeatUser) -> Result<usize, JoinError> {
    let (reply, rx) = oneshot::channel();
    handle.tx.send(RoomCmd::Join { user, reply }).await.map_err(|_| JoinError::Closed)?;
    rx.await.map_err(|_| JoinError::Closed)?.map(|s| s.index())
}

fn conflict(e: JoinError) -> AppError {
    match e {
        JoinError::Full => AppError::Conflict("ROOM_FULL".into()),
        JoinError::Started => AppError::Conflict("GAME_STARTED".into()),
        JoinError::Left => AppError::Conflict("LEFT_GAME".into()),
        JoinError::TooEarly => AppError::Conflict("TOO_EARLY".into()),
        JoinError::NotInRoom | JoinError::Closed => AppError::NotFound,
    }
}

fn bad_request(e: JoinError) -> AppError {
    match e {
        JoinError::Full => AppError::BadRequest("ROOM_FULL".into()),
        JoinError::Started => AppError::BadRequest("GAME_STARTED".into()),
        JoinError::Left => AppError::Conflict("LEFT_GAME".into()),
        JoinError::TooEarly => AppError::Conflict("TOO_EARLY".into()),
        JoinError::NotInRoom | JoinError::Closed => AppError::NotFound,
    }
}

fn status_str(s: RoomStatus) -> &'static str {
    match s {
        RoomStatus::Starting => "starting",
        _ => "waiting",
    }
}

pub(crate) fn deps(state: &AppState) -> RoomDeps {
    RoomDeps {
        registry: state.rooms.clone(),
        timings: state.timings,
        seeds: SeedSource::Os,
        recorder: state.recorder.clone(),
        sameh_history: state.sameh_history.clone(),
        log: state.log.clone(),
    }
}

// ── Handlers ──────────────────────────────────────────────────────────────────

/// `GET /rooms` — lists all open (Waiting) public rooms.
pub async fn list_rooms(
    State(state): State<AppState>,
    AuthUser(_): AuthUser,
) -> Result<Json<Value>, AppError> {
    let open: Vec<RoomSummary> = summaries(&state)
        .await
        .into_iter()
        .map(|(_, s)| s)
        .filter(|s| s.status == RoomStatus::Waiting && !s.private)
        .collect();
    Ok(Json(json!({ "data": open, "error": null })))
}

/// `GET /rooms/:id` — returns the summary of a specific room.
pub async fn get_room(
    State(state): State<AppState>,
    AuthUser(_): AuthUser,
    Path(room_id): Path<Uuid>,
) -> Result<Json<Value>, AppError> {
    let handle = handle_of(&state, room_id).await?;
    let summary = handle.summary.borrow().clone();
    Ok(Json(json!({ "data": summary, "error": null })))
}

/// `POST /rooms` — creates a room; the caller takes seat 0.
pub async fn create_room(
    State(state): State<AppState>,
    AuthUser(user_id): AuthUser,
    Json(body): Json<CreateRoomBody>,
) -> Result<Json<Value>, AppError> {
    if !VALID_TURN_SECONDS.contains(&body.turn_seconds) {
        return Err(AppError::BadRequest("turn_seconds must be 5, 10, 15 or 30".into()));
    }
    let creator = seat_user(&state, user_id).await?;
    let invite_code = if body.is_private { Some(generate_unique_invite_code(&state).await) } else { None };
    let cfg = RoomConfig {
        id: Uuid::new_v4(),
        name: "Game".into(),
        private: body.is_private,
        invite_code: invite_code.clone(),
        turn_seconds: body.turn_seconds,
        creator,
        tag: GameTag::None,
        quick: false,
    };
    let room_id = cfg.id;
    spawn_room(cfg, deps(&state)).await;
    Ok(Json(json!({
        "data": {
            "room_id": room_id,
            "invite_code": invite_code,
            "is_private": body.is_private,
            "turn_seconds": body.turn_seconds,
            "status": "Waiting",
            "slot": 0,
        },
        "error": null
    })))
}

/// `POST /rooms/quick-join` — beta users only (D23). Seats the caller in an all-beta public
/// Waiting room, or creates a new public room.
pub async fn quick_join(
    State(state): State<AppState>,
    AuthUser(user_id): AuthUser,
) -> Result<Json<Value>, AppError> {
    let user = seat_user(&state, user_id).await?;
    if !user.beta {
        return Err(AppError::Forbidden("BETA_ONLY"));
    }

    for (handle, s) in summaries(&state).await {
        let candidate = s.status == RoomStatus::Waiting
            && !s.private
            && s.open_seats > 0
            && s.all_beta
            && !s.members.contains(&user_id);
        if !candidate {
            continue;
        }
        match join_room(&handle, user.clone()).await {
            Ok(slot) => {
                return Ok(Json(json!({
                    "data": { "room_id": s.id, "slot": slot, "invite_code": s.invite_code },
                    "error": null
                })));
            }
            Err(_) => continue, // raced to full/started/closed: try the next room
        }
    }

    let cfg = RoomConfig {
        id: Uuid::new_v4(),
        name: "Quick Game".into(),
        private: false,
        invite_code: None,
        turn_seconds: default_turn_seconds(),
        creator: user,
        tag: GameTag::None,
        quick: true,
    };
    let room_id = cfg.id;
    spawn_room(cfg, deps(&state)).await;
    Ok(Json(json!({
        "data": { "room_id": room_id, "slot": 0, "invite_code": null },
        "error": null
    })))
}

/// `POST /rooms/:id/join-by-code` — join a room using its invite code.
pub async fn join_by_code(
    State(state): State<AppState>,
    AuthUser(user_id): AuthUser,
    Path(room_id): Path<Uuid>,
    Json(body): Json<JoinByCodeBody>,
) -> Result<Json<Value>, AppError> {
    let user = seat_user(&state, user_id).await?;
    let handle = handle_of(&state, room_id).await?;
    if handle.summary.borrow().invite_code.as_deref() != Some(body.invite_code.trim()) {
        return Err(AppError::BadRequest("Invalid invite code".into()));
    }
    let slot = join_room(&handle, user).await.map_err(bad_request)?;
    let summary = handle.summary.borrow().clone();
    Ok(Json(json!({
        "data": { "room_id": room_id, "slot": slot, "summary": summary },
        "error": null
    })))
}

/// `POST /rooms/join-by-code` — find a room by invite code and join it (join-link flow).
pub async fn join_by_code_only(
    State(state): State<AppState>,
    AuthUser(user_id): AuthUser,
    Json(body): Json<JoinByCodeBody>,
) -> Result<Json<Value>, AppError> {
    let user = seat_user(&state, user_id).await?;
    let code = body.invite_code.trim();
    let (handle, summary) = summaries(&state)
        .await
        .into_iter()
        .find(|(_, s)| s.invite_code.as_deref() == Some(code))
        .ok_or_else(|| AppError::BadRequest("ROOM_NOT_FOUND".into()))?;
    let slot = join_room(&handle, user).await.map_err(bad_request)?;
    Ok(Json(json!({
        "data": {
            "room_id": summary.id,
            "slot": slot,
            "invite_code": summary.invite_code,
            "turn_seconds": summary.turn_seconds,
        },
        "error": null
    })))
}

/// `POST /rooms/:id/join` — join a room by id alone (public or private).
/// 409 `GAME_STARTED` once the game is running, 409 `ROOM_FULL` with no empty seat.
pub async fn join_by_room_id(
    State(state): State<AppState>,
    AuthUser(user_id): AuthUser,
    Path(room_id): Path<Uuid>,
) -> Result<Json<Value>, AppError> {
    let user = seat_user(&state, user_id).await?;
    let handle = handle_of(&state, room_id).await?;
    // A club table belongs to the club's live members, checked now and again after the seat is taken
    // (a removal that lands in between must not leave the person sitting there).
    let club = match handle.summary.borrow().tag {
        GameTag::Club(c) => Some(c),
        _ => None,
    };
    if let Some(club) = club {
        let mut conn = state.pool.acquire().await?;
        if !db::clubs::is_live_member(&mut conn, club, user_id).await? {
            return Err(AppError::Forbidden("NOT_IN_CLUB"));
        }
    }
    let slot = join_room(&handle, user).await.map_err(conflict)?;
    if let Some(club) = club {
        let member = match state.pool.acquire().await {
            Ok(mut conn) => db::clubs::is_live_member(&mut conn, club, user_id).await.unwrap_or(false),
            Err(_) => false,
        };
        if !member {
            let (reply, rx) = oneshot::channel();
            if handle.tx.send(RoomCmd::Leave { user_id, reply }).await.is_ok() {
                let _ = rx.await;
            }
            return Err(AppError::Forbidden("NOT_IN_CLUB"));
        }
    }
    let summary = handle.summary.borrow().clone();
    Ok(Json(json!({
        "data": {
            "room_id": room_id,
            "slot": slot,
            "turn_seconds": summary.turn_seconds,
            "status": status_str(summary.status),
        },
        "error": null
    })))
}

/// `POST /rooms/:id/start` — the creator starts the game now, bots filling the empty seats.
/// 403 `NOT_HOST` unless the caller created the room and still sits in it; 409 `GAME_STARTED`
/// once it is no longer waiting; 404 for an unknown room.
pub async fn start_now(
    State(state): State<AppState>,
    AuthUser(user_id): AuthUser,
    Path(room_id): Path<Uuid>,
) -> Result<Json<Value>, AppError> {
    seat_user(&state, user_id).await?;
    let handle = handle_of(&state, room_id).await?;
    let (reply, rx) = oneshot::channel();
    handle.tx.send(RoomCmd::StartNow { user_id, reply }).await.map_err(|_| AppError::NotFound)?;
    match rx.await.map_err(|_| AppError::NotFound)? {
        Ok(()) => Ok(Json(json!({ "data": { "started": true }, "error": null }))),
        Err(JoinError::NotInRoom) => Err(AppError::Forbidden("NOT_HOST")),
        Err(JoinError::Started) => Err(AppError::Conflict("GAME_STARTED".into())),
        Err(JoinError::Left) => Err(AppError::Conflict("LEFT_GAME".into())),
        Err(JoinError::Full) => Err(AppError::Conflict("ROOM_FULL".into())),
        Err(JoinError::TooEarly) => Err(AppError::Conflict("TOO_EARLY".into())),
        Err(JoinError::Closed) => Err(AppError::NotFound),
    }
}

/// `DELETE /rooms/:id/leave` — gives up the caller's seat (the actor decides what that means
/// for a running game).
pub async fn leave_room(
    State(state): State<AppState>,
    AuthUser(user_id): AuthUser,
    Path(room_id): Path<Uuid>,
) -> Result<Json<Value>, AppError> {
    let handle = handle_of(&state, room_id).await?;
    let (reply, rx) = oneshot::channel();
    handle
        .tx
        .send(RoomCmd::Leave { user_id, reply })
        .await
        .map_err(|_| AppError::NotFound)?;
    rx.await.map_err(|_| AppError::NotFound)?.map_err(|_| AppError::NotFound)?;
    Ok(Json(json!({ "data": { "left": true }, "error": null })))
}
