use axum::{
    extract::{Path, State},
    Json,
};
use rand::distributions::Alphanumeric;
use rand::{thread_rng, Rng};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::collections::HashMap;
use uuid::Uuid;
use crate::{
    error::AppError,
    state::AppState,
    ws::{
        messages::SlotOccupant,
        room::{Room, RoomStatus, RoomSummary},
    },
};

// ── Request bodies ────────────────────────────────────────────────────────────

#[derive(Deserialize)]
pub struct CreateRoomBody {
    #[serde(default)]
    pub is_private: bool,
    #[serde(default = "default_turn_seconds")]
    pub turn_seconds: u16,
    #[serde(default = "default_chat_enabled")]
    pub chat_enabled: bool,
    /// Creator's display name — used to fill slot 0 immediately (no WS required).
    pub username: Option<String>,
    /// Creator's UUID from their JWT — must match the `sub` claim so the WS
    /// handler can recognise them as the room creator when they connect.
    pub user_id: Option<Uuid>,
}

fn default_turn_seconds() -> u16 { 10 }
fn default_chat_enabled() -> bool { true }

/// Response body for `POST /rooms`.
#[derive(Serialize)]
struct CreateRoomResponse {
    room_id: Uuid,
    invite_code: Option<String>,
    is_private: bool,
    turn_seconds: u16,
    status: &'static str,
    /// Slot index the creator occupies (always 0).
    slot: usize,
}

#[derive(Deserialize)]
pub struct QuickJoinBody {
    /// Display name of the joining player.
    pub username: String,
    /// UUID of the joining user (from JWT claims; passed by caller for now).
    pub user_id: Option<Uuid>,
}

#[derive(Deserialize)]
pub struct JoinByCodeBody {
    pub invite_code: String,
    pub username: String,
    pub user_id: Option<Uuid>,
}

#[derive(Deserialize)]
pub struct JoinByRoomIdBody {
    pub username: String,
    pub user_id: Option<Uuid>,
}

#[derive(Deserialize)]
pub struct JoinByCodeOnlyBody {
    pub invite_code: String,
    pub username: String,
    pub user_id: Option<Uuid>,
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

/// Generate an invite code that is unique across all active rooms.
fn generate_unique_invite_code(rooms: &HashMap<Uuid, Room>) -> String {
    loop {
        let code = generate_invite_code();
        let taken = rooms.values().any(|r| {
            matches!(r.status, RoomStatus::Waiting | RoomStatus::Starting | RoomStatus::InProgress)
                && r.invite_code.as_deref() == Some(&code)
        });
        if !taken { return code; }
    }
}

// ── Handlers ──────────────────────────────────────────────────────────────────

/// `GET /rooms` — lists all open (Waiting) public rooms.
pub async fn list_rooms(State(state): State<AppState>) -> Result<Json<Value>, AppError> {
    let rooms = state.rooms.read().await;
    let summaries: Vec<RoomSummary> = rooms
        .values()
        .filter(|r| r.status == RoomStatus::Waiting && !r.private)
        .map(RoomSummary::from)
        .collect();
    Ok(Json(json!({ "data": summaries, "error": null })))
}

/// `GET /rooms/:id` — returns the full summary of a specific room.
pub async fn get_room(
    State(state): State<AppState>,
    Path(room_id): Path<Uuid>,
) -> Result<Json<Value>, AppError> {
    let rooms = state.rooms.read().await;
    let room = rooms.get(&room_id).ok_or(AppError::NotFound)?;
    let summary = RoomSummary::from(room);
    Ok(Json(json!({ "data": summary, "error": null })))
}

/// `POST /rooms` — creates a new room and immediately fills slot 0 with the creator.
pub async fn create_room(
    State(state): State<AppState>,
    Json(body): Json<CreateRoomBody>,
) -> Result<Json<Value>, AppError> {
    let id = Uuid::new_v4();
    // Use the caller-supplied UUID so the WS handler (which gets user_id from
    // the JWT) can recognise the creator as already in `order` and call
    // `reconnect_player` rather than `add_player` (which would put them at slot 1).
    let creator_id = body.user_id.unwrap_or_else(Uuid::new_v4);

    let mut rooms = state.rooms.write().await;
    let invite_code = if body.is_private {
        Some(generate_unique_invite_code(&rooms))
    } else {
        None
    };

    let mut room = Room::new(id, "Game".into(), body.is_private, creator_id, body.turn_seconds, body.chat_enabled);
    room.invite_code = invite_code;

    // Fill slot 0 with the creator's info (they'll connect over WS shortly).
    let username = body.username.unwrap_or_else(|| "Host".into());
    room.slots[0] = SlotOccupant::Human { user_id: creator_id, username };
    room.order.push(creator_id);

    let response = CreateRoomResponse {
        room_id: id,
        invite_code: room.invite_code.clone(),
        is_private: room.private,
        turn_seconds: room.turn_seconds,
        status: "Waiting",
        slot: 0,
    };
    // Start the 60-second bot auto-fill timer before inserting so we hold one lock.
    let rooms_arc = state.rooms.clone();
    room.schedule_bot_fill(id, rooms_arc, 60);
    rooms.insert(id, room);

    Ok(Json(json!({ "data": response, "error": null })))
}

/// `POST /rooms/quick-join` — atomically claims a slot in an existing Waiting room,
/// or creates a new public room if none are available.
///
/// Returns `{ room_id, slot, invite_code }` so the caller can open a WebSocket.
pub async fn quick_join(
    State(state): State<AppState>,
    Json(body): Json<QuickJoinBody>,
) -> Result<Json<Value>, AppError> {
    let user_id = body.user_id.unwrap_or_else(Uuid::new_v4);

    // Try to find a joinable public Waiting room (not already containing this user).
    let joined = {
        let mut rooms = state.rooms.write().await;

        // Find a waiting public room with a free slot, that this user isn't already in.
        let target = rooms.values_mut().find(|r| {
            r.status == RoomStatus::Waiting
                && !r.private
                && r.human_count() < 4
                && r.slot_of(user_id).is_none()
        });

        if let Some(room) = target {
            let slot = room.slots.iter().position(|s| matches!(s, SlotOccupant::Empty))
                .expect("human_count < 4 guarantees an empty slot");
            room.slots[slot] = SlotOccupant::Human { user_id, username: body.username.clone() };
            while room.order.len() <= slot {
                room.order.push(Uuid::nil());
            }
            room.order[slot] = user_id;

            Some((room.id, slot, room.invite_code.clone()))
        } else {
            None
        }
    };

    // If we joined an existing room, return immediately.
    if let Some((room_id, slot, invite_code)) = joined {
        return Ok(Json(json!({
            "data": { "room_id": room_id, "slot": slot, "invite_code": invite_code },
            "error": null
        })));
    }

    // No available room — create a new public one.
    let room_id = Uuid::new_v4();
    let mut new_room = Room::new(room_id, "Quick Game".into(), false, user_id, 10, true);
    new_room.slots[0] = SlotOccupant::Human { user_id, username: body.username.clone() };
    new_room.order.push(user_id);

    let rooms_arc = state.rooms.clone();
    new_room.schedule_bot_fill(room_id, rooms_arc, 60);
    state.rooms.write().await.insert(room_id, new_room);

    Ok(Json(json!({
        "data": { "room_id": room_id, "slot": 0, "invite_code": null },
        "error": null
    })))
}

/// `POST /rooms/:id/join-by-code` — join a private room using its invite code.
pub async fn join_by_code(
    State(state): State<AppState>,
    Path(room_id): Path<Uuid>,
    Json(body): Json<JoinByCodeBody>,
) -> Result<Json<Value>, AppError> {
    let user_id = body.user_id.unwrap_or_else(Uuid::new_v4);
    let mut rooms = state.rooms.write().await;

    let room = rooms.get_mut(&room_id).ok_or(AppError::NotFound)?;

    // Verify invite code.
    let code_matches = room.invite_code.as_deref() == Some(body.invite_code.trim());
    if !code_matches {
        return Err(AppError::BadRequest("Invalid invite code".into()));
    }

    if room.status != RoomStatus::Waiting {
        return Err(AppError::BadRequest("Room is not waiting for players".into()));
    }

    if room.human_count() >= 4 {
        return Err(AppError::BadRequest("Room is full".into()));
    }

    let slot = room.slots.iter().position(|s| matches!(s, SlotOccupant::Empty))
        .expect("human_count < 4 guarantees an empty slot");

    room.slots[slot] = SlotOccupant::Human { user_id, username: body.username.clone() };
    while room.order.len() <= slot {
        room.order.push(Uuid::nil());
    }
    room.order[slot] = user_id;

    let summary = RoomSummary::from(&*room);
    Ok(Json(json!({
        "data": { "room_id": room_id, "slot": slot, "summary": summary },
        "error": null
    })))
}

/// `POST /rooms/join-by-code` — find a room by invite code and join it.
/// Used by the join link flow: the caller only has the invite code, not the room ID.
pub async fn join_by_code_only(
    State(state): State<AppState>,
    Json(body): Json<JoinByCodeOnlyBody>,
) -> Result<Json<Value>, AppError> {
    let user_id = body.user_id.unwrap_or_else(Uuid::new_v4);
    let mut rooms = state.rooms.write().await;

    // Find room by invite code.
    let room_id = rooms
        .iter()
        .find(|(_, r)| {
            r.invite_code.as_deref() == Some(body.invite_code.trim())
                && matches!(r.status, RoomStatus::Waiting | RoomStatus::Starting | RoomStatus::InProgress)
        })
        .map(|(id, _)| *id)
        .ok_or_else(|| AppError::BadRequest("ROOM_NOT_FOUND".into()))?;

    let room = rooms.get_mut(&room_id).ok_or(AppError::NotFound)?;

    if room.status != RoomStatus::Waiting {
        return Err(AppError::BadRequest("GAME_STARTED".into()));
    }

    if room.human_count() >= 4 {
        return Err(AppError::BadRequest("ROOM_FULL".into()));
    }

    let slot = room
        .slots
        .iter()
        .position(|s| matches!(s, SlotOccupant::Empty))
        .ok_or_else(|| AppError::BadRequest("ROOM_FULL".into()))?;

    room.slots[slot] = SlotOccupant::Human { user_id, username: body.username.clone() };
    while room.order.len() <= slot {
        room.order.push(Uuid::nil());
    }
    room.order[slot] = user_id;

    let invite_code = room.invite_code.clone();
    let turn_seconds = room.turn_seconds;

    Ok(Json(json!({
        "data": {
            "room_id": room_id,
            "slot": slot,
            "invite_code": invite_code,
            "turn_seconds": turn_seconds,
        },
        "error": null
    })))
}

/// `POST /rooms/:room_id/join` — join a room by room ID alone (no invite code required).
///
/// Works for both public and private rooms. The join URL shared by hosts uses this endpoint.
/// Returns 409 GAME_STARTED if the game is already in progress.
/// Returns 409 ROOM_FULL if all 4 slots are occupied.
pub async fn join_by_room_id(
    State(state): State<AppState>,
    Path(room_id): Path<Uuid>,
    Json(body): Json<JoinByRoomIdBody>,
) -> Result<Json<Value>, AppError> {
    let user_id = body.user_id.unwrap_or_else(Uuid::new_v4);
    let mut rooms = state.rooms.write().await;

    let room = rooms.get_mut(&room_id).ok_or(AppError::NotFound)?;

    if room.status == RoomStatus::InProgress {
        return Err(AppError::Conflict("GAME_STARTED".into()));
    }

    if room.human_count() >= 4 {
        return Err(AppError::Conflict("ROOM_FULL".into()));
    }

    let slot = room
        .slots
        .iter()
        .position(|s| matches!(s, SlotOccupant::Empty))
        .ok_or_else(|| AppError::Conflict("ROOM_FULL".into()))?;

    room.slots[slot] = SlotOccupant::Human { user_id, username: body.username.clone() };
    while room.order.len() <= slot {
        room.order.push(Uuid::nil());
    }
    room.order[slot] = user_id;

    let turn_seconds = room.turn_seconds;
    let status = match room.status {
        RoomStatus::Waiting => "waiting",
        RoomStatus::Starting => "starting",
        _ => "waiting",
    };

    Ok(Json(json!({
        "data": {
            "room_id": room_id,
            "slot": slot,
            "turn_seconds": turn_seconds,
            "status": status,
        },
        "error": null
    })))
}

/// `DELETE /rooms/:id/leave` — remove the caller from a room.
///
/// - In Waiting rooms: frees the slot entirely.
/// - In InProgress rooms: replaces slot with Bot (game continues).
/// - Broadcasts `PlayerLeftRoom` + `RoomState` to remaining players via stored senders.
pub async fn leave_room(
    State(state): State<AppState>,
    Path(room_id): Path<Uuid>,
    Json(body): Json<QuickJoinBody>,
) -> Result<Json<Value>, AppError> {
    let user_id = body.user_id.unwrap_or(Uuid::nil());
    let mut rooms = state.rooms.write().await;

    let room = rooms.get_mut(&room_id).ok_or(AppError::NotFound)?;

    let slot = room.slot_of(user_id).ok_or(AppError::NotFound)?;

    if room.status == RoomStatus::Waiting {
        // Simply free the slot.
        room.slots[slot] = SlotOccupant::Empty;
        if slot < room.order.len() {
            room.order[slot] = Uuid::nil();
        }
    } else {
        // InProgress: replace with bot.
        room.remove_player(user_id);
    }

    // Notify remaining connected players.
    use crate::ws::messages::{PlayerLeftRoomPayload, WsMessage};
    room.broadcast(WsMessage::PlayerLeftRoom(PlayerLeftRoomPayload { room_id, slot }));
    room.broadcast_room_state();

    Ok(Json(json!({ "data": { "left": true }, "error": null })))
}

// ── Integration tests ─────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use axum::{
        body::Body,
        http::{Request, StatusCode},
    };
    use tower::ServiceExt;
    use crate::{config::Config, create_app, state::AppState};

    #[allow(dead_code)]
    fn test_app() -> axum::Router {
        create_app(AppState::new_test(Config::test_default()))
    }

    async fn post_json(app: axum::Router, uri: &str, body: serde_json::Value) -> serde_json::Value {
        let req = Request::builder()
            .method("POST")
            .uri(uri)
            .header("content-type", "application/json")
            .body(Body::from(serde_json::to_string(&body).unwrap()))
            .unwrap();
        let resp = app.oneshot(req).await.unwrap();
        let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        serde_json::from_slice(&bytes).unwrap()
    }

    async fn get_json(app: axum::Router, uri: &str) -> serde_json::Value {
        let req = Request::builder()
            .method("GET")
            .uri(uri)
            .body(Body::empty())
            .unwrap();
        let resp = app.oneshot(req).await.unwrap();
        let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        serde_json::from_slice(&bytes).unwrap()
    }

    /// Creating a public room then quick-joining places the second player in that room.
    #[tokio::test]
    async fn create_public_room_appears_in_quick_join() {
        let state = AppState::new_test(Config::test_default());
        let app1 = create_app(state.clone());
        let app2 = create_app(state.clone());

        let created = post_json(
            app1,
            "/api/rooms",
            json!({ "is_private": false, "turn_seconds": 10, "username": "Creator" }),
        ).await;
        let created_room_id = created["data"]["room_id"].as_str().unwrap().to_string();

        let joined = post_json(
            app2,
            "/api/rooms/quick-join",
            json!({ "username": "Joiner" }),
        ).await;
        let joined_room_id = joined["data"]["room_id"].as_str().unwrap().to_string();

        assert_eq!(created_room_id, joined_room_id, "Quick join should land in the existing public room");
    }

    /// Creating a private room must NOT appear in quick-join results.
    #[tokio::test]
    async fn create_private_room_not_in_quick_join() {
        let state = AppState::new_test(Config::test_default());
        let app1 = create_app(state.clone());
        let app2 = create_app(state.clone());

        let created = post_json(
            app1,
            "/api/rooms",
            json!({ "is_private": true, "turn_seconds": 10, "username": "Host" }),
        ).await;
        let private_room_id = created["data"]["room_id"].as_str().unwrap().to_string();

        let joined = post_json(
            app2,
            "/api/rooms/quick-join",
            json!({ "username": "Stranger" }),
        ).await;
        let joined_room_id = joined["data"]["room_id"].as_str().unwrap().to_string();

        assert_ne!(joined_room_id, private_room_id, "Quick join must not land in a private room");
    }

    /// Creating 100 private rooms must produce 100 distinct invite codes.
    #[tokio::test]
    async fn invite_code_is_unique() {
        let state = AppState::new_test(Config::test_default());
        let mut codes = std::collections::HashSet::new();

        for i in 0..100 {
            let app = create_app(state.clone());
            let resp = post_json(
                app,
                "/api/rooms",
                json!({ "is_private": true, "turn_seconds": 10, "username": format!("Host{i}") }),
            ).await;
            let code = resp["data"]["invite_code"].as_str().unwrap().to_string();
            assert!(!code.is_empty(), "invite_code must not be empty for private rooms");
            codes.insert(code);
        }

        assert_eq!(codes.len(), 100, "All 100 invite codes must be distinct");
    }

    /// `turn_seconds` set on creation must be returned by `GET /rooms/:id`.
    #[tokio::test]
    async fn turn_seconds_stored() {
        let state = AppState::new_test(Config::test_default());
        let app1 = create_app(state.clone());
        let app2 = create_app(state.clone());

        let created = post_json(
            app1,
            "/api/rooms",
            json!({ "is_private": false, "turn_seconds": 15, "username": "Host" }),
        ).await;
        let room_id = created["data"]["room_id"].as_str().unwrap().to_string();

        let room = get_json(app2, &format!("/api/rooms/{room_id}")).await;
        let stored = room["data"]["turn_seconds"].as_u64().unwrap();

        assert_eq!(stored, 15, "turn_seconds must be persisted and returned by GET /rooms/:id");
    }

    // ── POST /rooms/:id/join tests ─────────────────────────────────────────────

    async fn post_raw(app: axum::Router, uri: &str, body: serde_json::Value) -> (StatusCode, serde_json::Value) {
        let req = Request::builder()
            .method("POST")
            .uri(uri)
            .header("content-type", "application/json")
            .body(Body::from(serde_json::to_string(&body).unwrap()))
            .unwrap();
        let resp = app.oneshot(req).await.unwrap();
        let status = resp.status();
        let bytes = axum::body::to_bytes(resp.into_body(), usize::MAX).await.unwrap();
        let json: serde_json::Value = serde_json::from_slice(&bytes).unwrap();
        (status, json)
    }

    /// Second user can join an existing room using only the room ID.
    #[tokio::test]
    async fn join_by_room_id_succeeds() {
        let state = AppState::new_test(Config::test_default());
        let app1 = create_app(state.clone());
        let app2 = create_app(state.clone());

        let created = post_json(
            app1,
            "/api/rooms",
            json!({ "is_private": false, "turn_seconds": 10, "username": "Host" }),
        ).await;
        let room_id = created["data"]["room_id"].as_str().unwrap();

        let (status, joined) = post_raw(
            app2,
            &format!("/api/rooms/{room_id}/join"),
            json!({ "username": "Player2" }),
        ).await;

        assert_eq!(status, StatusCode::OK);
        assert_eq!(joined["data"]["room_id"].as_str().unwrap(), room_id);
        assert!(joined["data"]["slot"].as_u64().is_some());
    }

    /// Joining a non-existent room returns 404.
    #[tokio::test]
    async fn join_by_room_id_not_found_returns_404() {
        let state = AppState::new_test(Config::test_default());
        let app = create_app(state);

        let (status, _) = post_raw(
            app,
            "/api/rooms/00000000-0000-0000-0000-000000000000/join",
            json!({ "username": "Player" }),
        ).await;

        assert_eq!(status, StatusCode::NOT_FOUND);
    }

    /// Joining a full room (4 humans) returns 409 ROOM_FULL.
    #[tokio::test]
    async fn join_full_room_returns_409() {
        let state = AppState::new_test(Config::test_default());

        // Create room (Host occupies slot 0).
        let created = post_json(
            create_app(state.clone()),
            "/api/rooms",
            json!({ "is_private": false, "turn_seconds": 10, "username": "Host" }),
        ).await;
        let room_id = created["data"]["room_id"].as_str().unwrap().to_string();

        // Fill slots 1, 2, 3.
        for name in ["P2", "P3", "P4"] {
            let (status, _) = post_raw(
                create_app(state.clone()),
                &format!("/api/rooms/{room_id}/join"),
                json!({ "username": name }),
            ).await;
            assert_eq!(status, StatusCode::OK, "filling slot for {name}");
        }

        // 5th attempt must be rejected.
        let (status, body) = post_raw(
            create_app(state.clone()),
            &format!("/api/rooms/{room_id}/join"),
            json!({ "username": "P5" }),
        ).await;

        assert_eq!(status, StatusCode::CONFLICT);
        assert_eq!(body["error"]["code"].as_str().unwrap(), "ROOM_FULL");
    }
}
