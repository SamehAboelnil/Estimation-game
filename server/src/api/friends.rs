//! Friend endpoints (`/api/friends`, FRIENDS1 S1; D59, AD59).
//!
//! Privacy comes first: a request answers `{sent:true}` for an unknown, deleted, blocking,
//! declining or already-related person, and for an id the caller never played with. Only the
//! caller's own state (`SELF`, `UNBLOCK_FIRST`, `FRIENDS_FULL`, `RATE_LIMITED`) and an unknown
//! personal link (404 `LINK_NOT_FOUND`) are errors. Every mutation is one transaction that locks
//! both live `users` rows in id order. Nothing here logs a name or a code, and nothing returns an
//! email, an invite code or room details.
use crate::{
    api::clubs::{CODE_ALPHABET, CODE_LEN},
    auth::AuthUser,
    db::{friends as q, users},
    error::AppError,
    ratelimit,
    social::{can_invite, may_invite_from, seating, status_of, still_open},
    state::AppState,
};
use crate::room::RoomSummary;
use crate::avatar::Avatar;
use std::collections::HashMap;
use std::time::Instant;
use axum::{
    extract::{rejection::JsonRejection, Path, State},
    routing::{delete, get, patch, post},
    Json, Router,
};
use rand::{rngs::OsRng, Rng};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::PgConnection;
use ts_rs::TS;
use uuid::Uuid;

/// Requests a person may send per hour.
pub const REQUESTS_PER_HOUR: u32 = 10;
/// Requests a person may send per day.
pub const REQUESTS_PER_DAY: u32 = 20;
/// Longest username that can match anybody.
const MAX_NAME: usize = 64;

/// Whether a friend is around.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, TS)]
pub enum FriendStatus {
    /// The app is open.
    Online,
    /// Seated at a started game.
    Playing,
    /// Not around, or appearing offline.
    Offline,
}

/// A person as lists show them.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
pub struct FriendPerson {
    /// Account id.
    pub user_id: Uuid,
    /// Display name.
    pub username: String,
    /// The person's avatar (the computed default until they choose one).
    pub avatar: Avatar,
}

/// One friend row.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
pub struct Friend {
    /// Who.
    pub person: FriendPerson,
    /// Presence; only ever computed for mutual friends.
    pub status: FriendStatus,
    /// The friend may be invited to my waiting room right now.
    pub can_invite: bool,
}

/// Everything the Friends screen shows.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
pub struct FriendsPage {
    /// My friends, Online first, then Playing, then Offline, then by name.
    pub friends: Vec<Friend>,
    /// People who asked me (not the ones I blocked).
    pub requests: Vec<FriendPerson>,
    /// People I blocked.
    pub blocked: Vec<FriendPerson>,
    /// My personal link code (`/friend/<code>`).
    pub code: String,
    /// I appear offline to everyone.
    pub appear_offline: bool,
    /// Friends may invite me to games.
    pub allow_invites: bool,
}

/// Body of `POST /requests`: exactly one of the three fields.
#[derive(Serialize, Deserialize, Clone, Debug, Default, TS)]
pub struct FriendRequest {
    /// Exact username (case-insensitive if that is unambiguous).
    #[ts(optional)]
    pub username: Option<String>,
    /// A person who sat at one of my games.
    #[ts(optional)]
    pub user_id: Option<Uuid>,
    /// A personal link code.
    #[ts(optional)]
    pub code: Option<String>,
}

/// What `POST /:user_id` does.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, TS)]
pub enum FriendAction {
    /// Accept their request.
    Accept,
    /// Quietly refuse their request.
    Decline,
    /// End a friendship on both sides.
    Remove,
    /// Block a friend or a requester.
    Block,
    /// Lift my block.
    Unblock,
}

/// Body of `POST /:user_id`.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct FriendActionBody {
    /// The action.
    pub action: FriendAction,
}

/// Body of `PATCH /settings`; every field is optional.
#[derive(Serialize, Deserialize, Clone, Debug, Default, TS)]
pub struct FriendSettings {
    /// Appear offline to everyone.
    #[ts(optional)]
    pub appear_offline: Option<bool>,
    /// Let friends invite me.
    #[ts(optional)]
    pub allow_invites: Option<bool>,
    /// Make a new personal link; the old one stops working.
    #[ts(optional)]
    pub reset_code: Option<bool>,
}

/// Reply of `POST /requests`; always `true`.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct Sent {
    /// The request was accepted for delivery (it may have been dropped silently).
    pub sent: bool,
}

/// Friends sub-router, nested at `/api/friends`.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(page))
        .route("/requests", post(request))
        .route("/settings", patch(settings))
        .route("/pulse", post(pulse))
        .route("/invites", post(invite))
        .route("/invites/:room_id", delete(not_now))
        .route("/:user_id", post(act))
}

type Reply = Result<Json<Value>, AppError>;

fn ok<T: Serialize>(data: T) -> Json<Value> {
    Json(json!({ "data": data, "error": null }))
}

fn sent() -> Reply {
    Ok(ok(Sent { sent: true }))
}

async fn live_user(state: &AppState, user: Uuid) -> Result<Uuid, AppError> {
    users::get_by_id(&state.pool, user).await?.map(|u| u.id).ok_or(AppError::Unauthorized)
}

fn random_code() -> String {
    let mut rng = OsRng;
    (0..CODE_LEN).map(|_| char::from(CODE_ALPHABET[rng.gen_range(0..CODE_ALPHABET.len())])).collect()
}

/// The person's code, making one on first use.
async fn ensure_code(conn: &mut PgConnection, me: Uuid) -> Result<String, AppError> {
    for _ in 0..8 {
        if let (Some(code), _, _) = q::settings(conn, me).await? {
            return Ok(code);
        }
        q::store_code(conn, me, &random_code(), false).await?;
    }
    Err(AppError::Internal(anyhow::anyhow!("no free friend code")))
}

fn person(p: q::Person, avatars: &HashMap<Uuid, Avatar>) -> FriendPerson {
    let avatar = avatars.get(&p.id).copied().unwrap_or_else(|| crate::avatar::of(&serde_json::Value::Null, p.id));
    FriendPerson { user_id: p.id, username: p.username, avatar }
}

/// Builds the page for `me`.
async fn build_page(state: &AppState, me: Uuid) -> Result<FriendsPage, AppError> {
    let mut conn = state.pool.acquire().await?;
    let code = ensure_code(&mut conn, me).await?;
    let (_, appear_offline, allow_invites) = q::settings(&mut conn, me).await?;
    let people = q::friends(&mut conn, me).await?;
    // Status is computed only here, only for my mutual friends, and carried by no other endpoint.
    let requests = q::requests(&mut conn, me).await?;
    let blocked = q::blocked(&mut conn, me).await?;
    let ids: Vec<Uuid> = people.iter().chain(&requests).chain(&blocked).map(|p| p.id).collect();
    let avatars = crate::avatar::lookup(&state.pool, &ids).await?;
    let switches = q::switches_of(&mut conn, &ids).await?;
    let seats = seating(state.rooms.read().await.values().map(|h| h.summary.borrow().clone()).collect::<Vec<_>>().iter());
    let now = Instant::now();
    let mut friends: Vec<Friend> = people
        .into_iter()
        .map(|p| {
            let (appear_offline, allow) = switches.get(&p.id).copied().unwrap_or((true, false));
            let status = status_of(state.social.is_present(p.id, now), appear_offline, seats.playing.contains(&p.id));
            Friend { can_invite: can_invite(status, allow, seats.seated.contains(&p.id)), status, person: person(p, &avatars) }
        })
        .collect();
    // Online first, then Playing, then Offline; the query already ordered by name.
    friends.sort_by_key(|f| match f.status {
        FriendStatus::Online => 0,
        FriendStatus::Playing => 1,
        FriendStatus::Offline => 2,
    });
    let requests = requests.into_iter().map(|p| person(p, &avatars)).collect();
    let blocked = blocked.into_iter().map(|p| person(p, &avatars)).collect();
    Ok(FriendsPage { friends, requests, blocked, code, appear_offline, allow_invites })
}

/// `GET /api/friends`.
async fn page(State(state): State<AppState>, AuthUser(uid): AuthUser) -> Reply {
    let me = live_user(&state, uid).await?;
    Ok(ok(build_page(&state, me).await?))
}

/// Both people may take one more friend, else `FRIENDS_FULL`.
async fn check_room(conn: &mut PgConnection, a: Uuid, b: Uuid) -> Result<(), AppError> {
    if q::friend_count(conn, a).await? >= q::MAX_FRIENDS || q::friend_count(conn, b).await? >= q::MAX_FRIENDS {
        return Err(AppError::Conflict("FRIENDS_FULL".into()));
    }
    Ok(())
}

/// `POST /api/friends/requests`.
async fn request(
    State(state): State<AppState>,
    AuthUser(uid): AuthUser,
    body: Result<Json<FriendRequest>, JsonRejection>,
) -> Reply {
    let me = live_user(&state, uid).await?;
    let Json(body) = body.map_err(|_| AppError::BadRequest("bad request".into()))?;
    let given = [body.username.is_some(), body.user_id.is_some(), body.code.is_some()];
    if given.iter().filter(|g| **g).count() != 1 {
        return Err(AppError::BadRequest("give a username, a user_id or a code".into()));
    }
    // Counted before any lookup, so unknown names cost the same as real ones.
    ratelimit::check(&state.redis, &format!("friends:req:h:{me}"), REQUESTS_PER_HOUR, 3600).await?;
    ratelimit::check(&state.redis, &format!("friends:req:d:{me}"), REQUESTS_PER_DAY, 86_400).await?;

    let mut tx = state.pool.begin().await?;
    // `must_share`: a bare id needs a shared game; a name or a link does not.
    let (target, must_share) = if let Some(name) = &body.username {
        let name = name.trim();
        if name.is_empty() {
            return Err(AppError::BadRequest("empty username".into()));
        }
        let found = if name.chars().count() > MAX_NAME { None } else { q::find_by_username(&mut tx, name).await? };
        (found, false)
    } else if let Some(id) = body.user_id {
        (if q::is_live(&mut tx, id).await? { Some(id) } else { None }, true)
    } else {
        let code = body.code.as_deref().unwrap_or_default().trim().to_ascii_uppercase();
        match q::find_by_code(&mut tx, &code).await? {
            Some(t) => (Some(t), false),
            None => return Err(AppError::NotFoundCode("LINK_NOT_FOUND")),
        }
    };
    let Some(target) = target else {
        return sent();
    };
    if target == me {
        return Err(AppError::BadRequestCode("SELF"));
    }
    if !q::lock_pair(&mut tx, me, target).await? {
        return sent();
    }
    if let Some(mine) = q::link(&mut tx, me, target).await? {
        match mine.kind.as_str() {
            "block" => return Err(AppError::Conflict("UNBLOCK_FIRST".into())),
            "friend" => return sent(),
            _ if mine.fresh => return sent(), // my live request, or their decline of it: left as is
            _ => {}
        }
    }
    let theirs = q::link(&mut tx, target, me).await?;
    if theirs.is_some_and(|l| l.kind == "request" && l.fresh) {
        check_room(&mut tx, me, target).await?;
        q::make_friends(&mut tx, me, target).await?;
        tx.commit().await?;
        return sent();
    }
    if q::friend_count(&mut tx, me).await? >= q::MAX_FRIENDS {
        return Err(AppError::Conflict("FRIENDS_FULL".into()));
    }
    if must_share && !q::shared_game(&mut tx, me, target).await? {
        return sent();
    }
    // Written also when they blocked me, so nothing differs.
    q::set_link(&mut tx, me, target, "request").await?;
    tx.commit().await?;
    sent()
}

/// `POST /api/friends/:user_id`: accept, decline, remove, block or unblock.
async fn act(
    State(state): State<AppState>,
    AuthUser(uid): AuthUser,
    Path(target): Path<String>,
    body: Result<Json<FriendActionBody>, JsonRejection>,
) -> Reply {
    let me = live_user(&state, uid).await?;
    let Json(body) = body.map_err(|_| AppError::BadRequest("bad request".into()))?;
    if let Ok(target) = Uuid::parse_str(&target) {
        if target != me {
            apply(&state, me, target, body.action).await?;
        }
    }
    Ok(ok(build_page(&state, me).await?))
}

/// One invite a person may answer.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
pub struct GameInvite {
    /// The waiting room; joining uses `POST /api/rooms/:id/join`.
    pub room_id: Uuid,
    /// Who invites.
    pub from: FriendPerson,
    /// Milliseconds the invite stays open.
    pub expires_in_ms: u32,
}

/// Reply of `POST /pulse`: the heartbeat and the mailbox in one.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
pub struct FriendsPulse {
    /// Open friend requests to me.
    pub requests: u32,
    /// Invites I may still answer.
    pub invites: Vec<GameInvite>,
}

/// Body of `POST /invites`.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct InviteBody {
    /// My waiting room.
    pub room_id: Uuid,
    /// The friend to invite.
    pub user_id: Uuid,
}

/// Invites a person may send per ten minutes.
pub const INVITES_PER_WINDOW: u32 = 10;

/// One action in one transaction; a person who is gone or unrelated changes nothing.
async fn apply(state: &AppState, me: Uuid, target: Uuid, action: FriendAction) -> Result<(), AppError> {
    let mut tx = state.pool.begin().await?;
    if !q::lock_pair(&mut tx, me, target).await? {
        return Ok(());
    }
    let mine = q::link(&mut tx, me, target).await?;
    let theirs = q::link(&mut tx, target, me).await?;
    let mine_kind = mine.as_ref().map(|l| l.kind.as_str());
    let live_request = theirs.as_ref().is_some_and(|l| l.kind == "request" && l.fresh);
    match action {
        FriendAction::Accept if live_request && mine_kind != Some("block") => {
            check_room(&mut tx, me, target).await?;
            q::make_friends(&mut tx, me, target).await?;
        }
        FriendAction::Decline if live_request => q::decline(&mut tx, target, me).await?,
        FriendAction::Remove => q::unfriend(&mut tx, me, target).await?,
        FriendAction::Block if mine_kind == Some("friend") || live_request => {
            q::unfriend(&mut tx, me, target).await?;
            q::set_link(&mut tx, me, target, "block").await?;
        }
        FriendAction::Unblock if mine_kind == Some("block") => {
            q::delete_link(&mut tx, me, target).await?;
            q::delete_pending(&mut tx, target, me).await?;
        }
        _ => {}
    }
    tx.commit().await?;
    Ok(())
}

/// `PATCH /api/friends/settings`.
async fn settings(
    State(state): State<AppState>,
    AuthUser(uid): AuthUser,
    body: Result<Json<FriendSettings>, JsonRejection>,
) -> Reply {
    let me = live_user(&state, uid).await?;
    let Json(body) = body.map_err(|_| AppError::BadRequest("bad request".into()))?;
    let mut conn = state.pool.acquire().await?;
    q::update_switches(&mut conn, me, body.appear_offline, body.allow_invites).await?;
    if body.reset_code == Some(true) {
        let mut done = false;
        for _ in 0..8 {
            if q::store_code(&mut conn, me, &random_code(), true).await? {
                done = true;
                break;
            }
        }
        if !done {
            return Err(AppError::Internal(anyhow::anyhow!("no free friend code")));
        }
    }
    drop(conn);
    Ok(ok(build_page(&state, me).await?))
}

/// One person's avatar; the computed default if the lookup fails (an invite must not break on it).
async fn avatar_of(state: &AppState, id: Uuid) -> Avatar {
    match crate::avatar::lookup(&state.pool, &[id]).await {
        Ok(m) => m.get(&id).copied().unwrap_or_else(|| crate::avatar::of(&serde_json::Value::Null, id)),
        Err(_) => crate::avatar::of(&serde_json::Value::Null, id),
    }
}

/// `POST /api/friends/pulse`: I am here; here are my request count and open invites.
async fn pulse(State(state): State<AppState>, AuthUser(uid): AuthUser) -> Reply {
    let me = live_user(&state, uid).await?;
    let now = Instant::now();
    state.social.pulse(me, now);
    let mut conn = state.pool.acquire().await?;
    let requests = u32::try_from(q::requests(&mut conn, me).await?.len()).unwrap_or(u32::MAX);
    let mut invites = Vec::new();
    let open = state.social.open_invites(me, now);
    if !open.is_empty() {
        let (_, allow) = q::switches_of(&mut conn, &[me]).await?.get(&me).copied().unwrap_or((false, false));
        // Clone the summaries and drop the registry guard before any database call.
        let summaries: Vec<RoomSummary> = state.rooms.read().await.values().map(|h| h.summary.borrow().clone()).collect();
        let seated_somewhere = seating(summaries.iter()).seated.contains(&me);
        for inv in open {
            if seated_somewhere {
                break; // joining would seat me at a second live table
            }
            let Some(room) = summaries.iter().find(|r| r.id == inv.room_id) else { continue };
            // Everything must still hold: I allow invites, we are friends, the room is open with its sender in it.
            if !allow || !still_open(room, inv.from) || !q::are_friends(&mut conn, me, inv.from).await? {
                continue;
            }
            let Some(from) = users::get_by_id(&state.pool, inv.from).await? else { continue };
            invites.push(GameInvite {
                room_id: inv.room_id,
                from: FriendPerson { user_id: from.id, username: from.username, avatar: avatar_of(&state, from.id).await },
                expires_in_ms: inv.expires_in_ms,
            });
        }
    }
    Ok(ok(FriendsPulse { requests, invites }))
}

/// `POST /api/friends/invites`: invite a friend to my waiting room. Answers `{sent:true}` whether or
/// not anything was stored, so it never says who is around or who is a friend.
async fn invite(
    State(state): State<AppState>,
    AuthUser(uid): AuthUser,
    body: Result<Json<InviteBody>, JsonRejection>,
) -> Reply {
    let me = live_user(&state, uid).await?;
    let Json(body) = body.map_err(|_| AppError::BadRequest("bad request".into()))?;
    ratelimit::check(&state.redis, &format!("friends:inv:{me}"), INVITES_PER_WINDOW, 600).await?;
    let (room, seats) = {
        let rooms = state.rooms.read().await;
        let room = rooms.get(&body.room_id).map(|h| h.summary.borrow().clone());
        let seats = seating(rooms.values().map(|h| h.summary.borrow().clone()).collect::<Vec<_>>().iter());
        (room, seats)
    };
    match room {
        Some(r) if may_invite_from(&r, me) => {}
        _ => return Err(AppError::Conflict("CANNOT_INVITE".into())),
    }
    if body.user_id == me {
        return sent();
    }
    let mut conn = state.pool.acquire().await?;
    if !q::are_friends(&mut conn, me, body.user_id).await? {
        return sent();
    }
    let now = Instant::now();
    let (appear_offline, allow) = q::switches_of(&mut conn, &[body.user_id]).await?.get(&body.user_id).copied().unwrap_or((true, false));
    let status = status_of(state.social.is_present(body.user_id, now), appear_offline, seats.playing.contains(&body.user_id));
    if can_invite(status, allow, seats.seated.contains(&body.user_id)) {
        state.social.invite(body.room_id, body.user_id, me, now);
    }
    sent()
}

/// `DELETE /api/friends/invites/:room_id`: "Not now" (silent).
async fn not_now(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(room_id): Path<Uuid>) -> Reply {
    let me = live_user(&state, uid).await?;
    state.social.dismiss(room_id, me);
    sent()
}
