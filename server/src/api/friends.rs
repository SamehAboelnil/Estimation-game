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
    state::AppState,
};
use axum::{
    extract::{rejection::JsonRejection, Path, State},
    routing::{get, patch, post},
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

fn person(p: q::Person) -> FriendPerson {
    FriendPerson { user_id: p.id, username: p.username }
}

/// Builds the page for `me`.
async fn build_page(state: &AppState, me: Uuid) -> Result<FriendsPage, AppError> {
    let mut conn = state.pool.acquire().await?;
    let code = ensure_code(&mut conn, me).await?;
    let (_, appear_offline, allow_invites) = q::settings(&mut conn, me).await?;
    let friends = q::friends(&mut conn, me)
        .await?
        .into_iter()
        .map(|p| Friend { person: person(p), status: FriendStatus::Offline, can_invite: false })
        .collect();
    let requests = q::requests(&mut conn, me).await?.into_iter().map(person).collect();
    let blocked = q::blocked(&mut conn, me).await?.into_iter().map(person).collect();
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
