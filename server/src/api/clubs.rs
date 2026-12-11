//! Club endpoints (`/api/clubs`, CLUBS1 C1; AD55).
//!
//! Every handler first resolves the caller with `db::users::get_by_id` (401 for a deleted
//! account whose token is still valid). Every mutation is one transaction that locks the
//! joining person's `users` row (when it adds a person) and then the `clubs` row, both
//! `FOR NO KEY UPDATE`, and re-checks under the lock. Nothing here returns an email,
//! avatar URL or provider id.
use crate::{
    api::rooms as room_api,
    auth::AuthUser,
    db::{clubs as q, users},
    error::AppError,
    ratelimit,
    results::{self, BoardRow, GameTag, CLUB_RULE},
    room::{spawn_room, RoomCmd, RoomConfig},
    state::AppState,
    ws::protocol::RoomStatus,
};
use axum::{
    extract::{rejection::JsonRejection, Path, State},
    routing::{get, post},
    Json, Router,
};
use rand::{rngs::OsRng, Rng};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::PgConnection;
use tokio::sync::oneshot;
use ts_rs::TS;
use uuid::Uuid;

/// Name words per slot; the client owns the text (`config/clubText.ts` must match).
pub const NAME_A: u8 = 16;
/// Second name-word list length.
pub const NAME_B: u8 = 16;
/// Emblem presets.
pub const EMBLEMS: u8 = 12;
/// Live members per club.
pub const MAX_MEMBERS: i64 = 30;
/// Clubs a person may be in.
pub const MAX_CLUBS: i64 = 5;
/// Clubs a person may own (inheriting is exempt).
pub const MAX_OWNED: i64 = 2;
/// Open asks per club.
pub const MAX_ASKS_PER_CLUB: i64 = 20;
/// Open asks per person.
pub const MAX_ASKS_PER_PERSON: i64 = 5;
/// Club creations per person per day.
pub const CREATE_PER_DAY: u32 = 3;
/// Joins, asks and code lookups per person per hour, together.
pub const JOIN_PER_HOUR: u32 = 30;
/// Invite code length.
pub const CODE_LEN: usize = 8;
/// Invite code alphabet: no look-alike characters.
pub const CODE_ALPHABET: &[u8] = b"23456789ABCDEFGHJKMNPQRSTUVWXYZ";

/// Who may join a club.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, TS)]
pub enum JoinMode {
    /// Anyone joins at once.
    Public,
    /// Anyone may ask; the owner approves.
    Request,
    /// Code or link only.
    Private,
}

impl JoinMode {
    fn column(self) -> &'static str {
        match self {
            JoinMode::Public => "public",
            JoinMode::Request => "request",
            JoinMode::Private => "private",
        }
    }
    fn from_column(s: &str) -> Result<Self, AppError> {
        match s {
            "public" => Ok(JoinMode::Public),
            "request" => Ok(JoinMode::Request),
            "private" => Ok(JoinMode::Private),
            other => Err(AppError::Internal(anyhow::anyhow!("bad join_mode {other}"))),
        }
    }
}

/// The editable parts of a club.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, TS)]
pub struct ClubSettings {
    /// First name word id (`< NAME_A`).
    pub name_a: u8,
    /// Second name word id (`< NAME_B`).
    pub name_b: u8,
    /// Optional number 1..=99; 0 = none.
    pub number: u8,
    /// Emblem id (`< EMBLEMS`).
    pub emblem: u8,
    /// Who may join.
    pub join_mode: JoinMode,
}

/// Body of `PATCH /:id`: any subset of the settings, and a new invite code.
#[derive(Serialize, Deserialize, Clone, Debug, Default, TS)]
pub struct ClubPatch {
    /// New first word.
    #[ts(optional)]
    pub name_a: Option<u8>,
    /// New second word.
    #[ts(optional)]
    pub name_b: Option<u8>,
    /// New number.
    #[ts(optional)]
    pub number: Option<u8>,
    /// New emblem.
    #[ts(optional)]
    pub emblem: Option<u8>,
    /// New join mode.
    #[ts(optional)]
    pub join_mode: Option<JoinMode>,
    /// Replace the invite code.
    #[ts(optional)]
    pub reset_code: Option<bool>,
}

/// What the caller is to a club.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, TS)]
pub enum MyState {
    /// The owner.
    Owner,
    /// A member.
    Member,
    /// Asked to join (a declined person still sees this until it expires).
    Asked,
}

/// A club as shown in lists.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
pub struct ClubCard {
    /// Club id.
    pub id: Uuid,
    /// First word.
    pub name_a: u8,
    /// Second word.
    pub name_b: u8,
    /// Number, 0 = none.
    pub number: u8,
    /// Emblem.
    pub emblem: u8,
    /// Join mode.
    pub join_mode: JoinMode,
    /// Live members.
    pub members: u32,
    /// Owner's username.
    pub owner_name: String,
    /// The caller's relation, if any.
    pub mine: Option<MyState>,
}

/// `GET /api/clubs`.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct ClubList {
    /// Clubs the caller is in.
    pub mine: Vec<ClubCard>,
    /// Clubs the caller may join or ask to join (at most 50).
    pub public: Vec<ClubCard>,
}

/// A member or a pending request.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct ClubPerson {
    /// Account id.
    pub user_id: Uuid,
    /// Username.
    pub username: String,
    /// Avatar.
    pub avatar: crate::avatar::Avatar,
    /// The owner.
    pub is_owner: bool,
}

/// A club's open table (filled in by C2).
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct ClubTable {
    /// Room id.
    pub room_id: Uuid,
    /// Room status.
    pub status: RoomStatus,
    /// Seated humans' names.
    pub players: Vec<String>,
    /// Free seats.
    pub open_seats: u8,
    /// The caller sits here.
    pub mine: bool,
}

/// One seat of a finished club game.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct ClubGameSeat {
    /// Display name.
    pub name: String,
    /// Final score.
    pub score: i32,
    /// Place 1..=4 (ties share the best place).
    pub place: u8,
}

/// One finished game in a club's history.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct ClubGame {
    /// Game id.
    pub id: Uuid,
    /// RFC 3339 time it was recorded.
    pub finished_at: String,
    /// The four seats.
    pub seats: Vec<ClubGameSeat>,
    /// Two or more humans played, so it counts toward rank.
    pub ranked: bool,
}

/// Everything the club screen needs, in one request.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct ClubPage {
    /// The club.
    pub card: ClubCard,
    /// Invite code.
    pub code: String,
    /// Live members (at most 30).
    pub members: Vec<ClubPerson>,
    /// Open asks; empty unless the caller is the owner.
    pub requests: Vec<ClubPerson>,
    /// Open tables; empty until C2.
    pub tables: Vec<ClubTable>,
    /// Ranking of live members.
    pub rank: Vec<BoardRow>,
    /// Last 20 games.
    pub history: Vec<ClubGame>,
}

/// Reply of create and join by code.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct ClubId {
    /// Club id.
    pub id: Uuid,
}

/// Result of `POST /:id/join`.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, TS)]
pub enum JoinStatus {
    /// Now a member.
    Joined,
    /// Request recorded.
    Asked,
}

/// Reply of `POST /:id/join`.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct JoinReply {
    /// Outcome.
    pub status: JoinStatus,
}

/// Reply of leave and delete.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct DeletedReply {
    /// The club no longer exists.
    pub deleted: bool,
}

/// Reply of `DELETE /:id/join`.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct WithdrawReply {
    /// The caller has no open request any more.
    pub withdrawn: bool,
}

/// What the owner does to another person.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, TS)]
#[serde(rename_all = "snake_case")]
pub enum MemberAction {
    /// Accept an ask.
    Approve,
    /// Quietly refuse an ask.
    Decline,
    /// Remove a member and block them.
    Remove,
    /// Hand the club over.
    MakeOwner,
}

/// Body of `POST /:id/members/:user_id`.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct MemberActionBody {
    /// The action.
    pub action: MemberAction,
}

/// Club sub-router, nested at `/api/clubs`.
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/", get(list).post(create))
        .route("/code/:code", get(card_by_code).post(join_by_code))
        .route("/:id", get(page).patch(patch).delete(delete))
        .route("/:id/join", post(join).delete(withdraw))
        .route("/:id/leave", post(leave))
        .route("/:id/tables", post(create_table))
        .route("/:id/members/:user_id", post(member_action))
}

type Reply = Result<Json<Value>, AppError>;

fn ok<T: Serialize>(data: T) -> Json<Value> {
    Json(json!({ "data": data, "error": null }))
}

fn not_in_club() -> AppError {
    AppError::Forbidden("NOT_IN_CLUB")
}

/// The caller's live account, else 401.
async fn live_user(state: &AppState, user: Uuid) -> Result<Uuid, AppError> {
    users::get_by_id(&state.pool, user).await?.map(|u| u.id).ok_or(AppError::Unauthorized)
}

fn parse_id(s: &str) -> Option<Uuid> {
    Uuid::parse_str(s).ok()
}

fn normalise_code(s: &str) -> String {
    s.trim().to_ascii_uppercase()
}

fn random_code() -> String {
    let mut rng = OsRng;
    (0..CODE_LEN).map(|_| char::from(CODE_ALPHABET[rng.gen_range(0..CODE_ALPHABET.len())])).collect()
}

fn validate(s: &ClubSettings) -> Result<(), AppError> {
    if s.name_a >= NAME_A || s.name_b >= NAME_B || s.emblem >= EMBLEMS || s.number > 99 {
        return Err(AppError::BadRequestCode("BAD_CLUB"));
    }
    Ok(())
}

fn dims(s: &ClubSettings) -> (i16, i16, i16, i16) {
    (i16::from(s.name_a), i16::from(s.name_b), i16::from(s.number), i16::from(s.emblem))
}

fn small(v: i16) -> u8 {
    u8::try_from(v).unwrap_or(0)
}

fn card_of(me: Uuid, r: q::CardRow) -> Result<ClubCard, AppError> {
    let mine = match r.my_status.as_deref() {
        Some("owner" | "member") if r.owner_id == me => Some(MyState::Owner),
        Some("owner" | "member") => Some(MyState::Member),
        Some("asked" | "declined") => Some(MyState::Asked),
        _ => None,
    };
    Ok(ClubCard {
        id: r.id,
        name_a: small(r.name_a),
        name_b: small(r.name_b),
        number: small(r.number),
        emblem: small(r.emblem),
        join_mode: JoinMode::from_column(&r.join_mode)?,
        members: u32::try_from(r.members).unwrap_or(0),
        owner_name: r.owner_name,
        mine,
    })
}

fn is_member(status: &Option<String>) -> bool {
    matches!(status.as_deref(), Some("owner" | "member"))
}

/// Checks the caller is a live member of an existing club; the same 403 for both failures.
async fn require_member(conn: &mut PgConnection, club: Uuid, me: Uuid) -> Result<(), AppError> {
    let status = q::member_row(conn, club, me).await?;
    if is_member(&status) && q::live_count(conn, club).await? > 0 {
        Ok(())
    } else {
        Err(not_in_club())
    }
}

/// Checks the caller is a member and the computed owner.
async fn require_owner(conn: &mut PgConnection, club: Uuid, me: Uuid) -> Result<(), AppError> {
    require_member(conn, club, me).await?;
    if q::owner_of(conn, club).await? == Some(me) {
        Ok(())
    } else {
        Err(AppError::Forbidden("NOT_OWNER"))
    }
}

/// Adds a person as member after the full and per-person limits.
async fn admit(conn: &mut PgConnection, club: Uuid, user: Uuid) -> Result<(), AppError> {
    if q::live_count(conn, club).await? >= MAX_MEMBERS {
        return Err(AppError::Conflict("CLUB_FULL".into()));
    }
    if q::joined_count(conn, user).await? >= MAX_CLUBS {
        return Err(AppError::Conflict("TOO_MANY_CLUBS".into()));
    }
    q::upsert_status(conn, club, user, "member").await?;
    Ok(())
}

async fn rate_join(state: &AppState, me: Uuid) -> Result<(), AppError> {
    ratelimit::check(&state.redis, &format!("club:join:{me}"), JOIN_PER_HOUR, 3600).await
}

/// `GET /api/clubs`: my clubs and the public list.
async fn list(State(state): State<AppState>, AuthUser(uid): AuthUser) -> Reply {
    let me = live_user(&state, uid).await?;
    let mut conn = state.pool.acquire().await?;
    let mine = q::cards(&mut conn, me, q::Filter::Mine).await?;
    let public = q::cards(&mut conn, me, q::Filter::Public).await?;
    let to_cards = |rows: Vec<q::CardRow>| rows.into_iter().map(|r| card_of(me, r)).collect::<Result<Vec<_>, _>>();
    Ok(ok(ClubList { mine: to_cards(mine)?, public: to_cards(public)? }))
}

/// `POST /api/clubs`: create a club; the caller owns it.
async fn create(
    State(state): State<AppState>,
    AuthUser(uid): AuthUser,
    body: Result<Json<ClubSettings>, JsonRejection>,
) -> Reply {
    let me = live_user(&state, uid).await?;
    let Json(settings) = body.map_err(|_| AppError::BadRequestCode("BAD_CLUB"))?;
    validate(&settings)?;
    ratelimit::check(&state.redis, &format!("club:create:{me}"), CREATE_PER_DAY, 86_400).await?;
    let mut tx = state.pool.begin().await?;
    if !q::lock_user(&mut tx, me).await? {
        return Err(AppError::Unauthorized);
    }
    if q::owned_count(&mut tx, me).await? >= MAX_OWNED {
        return Err(AppError::Conflict("TOO_MANY_OWNED".into()));
    }
    if q::joined_count(&mut tx, me).await? >= MAX_CLUBS {
        return Err(AppError::Conflict("TOO_MANY_CLUBS".into()));
    }
    let mut id = None;
    for _ in 0..8 {
        id = q::insert_club(&mut tx, dims(&settings), settings.join_mode.column(), &random_code()).await?;
        if id.is_some() {
            break;
        }
    }
    let id = id.ok_or_else(|| AppError::Internal(anyhow::anyhow!("no free club code")))?;
    q::upsert_status(&mut tx, id, me, "owner").await?;
    tx.commit().await?;
    Ok(ok(ClubId { id }))
}

/// `GET /api/clubs/code/:code`: the club behind a code (404 for unknown, blocked).
async fn card_by_code(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(code): Path<String>) -> Reply {
    let me = live_user(&state, uid).await?;
    rate_join(&state, me).await?;
    let mut conn = state.pool.acquire().await?;
    let rows = q::cards(&mut conn, me, q::Filter::Code(normalise_code(&code))).await?;
    let row = rows.into_iter().next().ok_or(AppError::NotFound)?;
    if row.my_status.as_deref() == Some("blocked") {
        return Err(AppError::NotFound);
    }
    Ok(ok(card_of(me, row)?))
}

/// `POST /api/clubs/code/:code`: join by code, whatever the join mode.
async fn join_by_code(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(code): Path<String>) -> Reply {
    let me = live_user(&state, uid).await?;
    rate_join(&state, me).await?;
    let code = normalise_code(&code);
    let mut tx = state.pool.begin().await?;
    let club = q::club_by_code(&mut tx, &code).await?.ok_or(AppError::NotFound)?;
    if !q::lock_user(&mut tx, me).await? {
        return Err(AppError::Unauthorized);
    }
    if !q::lock_club_with_code(&mut tx, club, &code).await? {
        return Err(AppError::NotFound);
    }
    let status = q::member_row(&mut tx, club, me).await?;
    if status.as_deref() == Some("blocked") || q::live_count(&mut tx, club).await? == 0 {
        return Err(AppError::NotFound);
    }
    if !is_member(&status) {
        admit(&mut tx, club, me).await?;
    }
    tx.commit().await?;
    Ok(ok(ClubId { id: club }))
}

/// `POST /api/clubs/:id/join`: join a public club, or ask a request club.
async fn join(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(id): Path<String>) -> Reply {
    let me = live_user(&state, uid).await?;
    rate_join(&state, me).await?;
    let club = parse_id(&id).ok_or(AppError::NotFound)?;
    let mut tx = state.pool.begin().await?;
    if !q::lock_user(&mut tx, me).await? {
        return Err(AppError::Unauthorized);
    }
    if !q::lock_club(&mut tx, club).await? {
        return Err(AppError::NotFound);
    }
    let status = q::member_row(&mut tx, club, me).await?;
    if status.as_deref() == Some("blocked") || q::live_count(&mut tx, club).await? == 0 {
        return Err(AppError::NotFound);
    }
    if is_member(&status) {
        return Ok(ok(JoinReply { status: JoinStatus::Joined }));
    }
    let (.., mode, _) = q::settings(&mut tx, club).await?.ok_or(AppError::NotFound)?;
    let reply = match JoinMode::from_column(&mode)? {
        JoinMode::Private => return Err(AppError::NotFound),
        JoinMode::Public => {
            admit(&mut tx, club, me).await?;
            JoinStatus::Joined
        }
        JoinMode::Request => {
            let withdrawn = status.as_deref() == Some("withdrawn");
            if withdrawn || status.is_none() {
                // A fresh ask and a re-ask after withdrawing a decline pass the same checks, so the
                // two look the same to the asker.
                if q::live_count(&mut tx, club).await? >= MAX_MEMBERS {
                    return Err(AppError::Conflict("CLUB_FULL".into()));
                }
                if q::asked_count(&mut tx, club).await? >= MAX_ASKS_PER_CLUB
                    || q::pending_of_user(&mut tx, me).await? >= MAX_ASKS_PER_PERSON
                {
                    return Err(AppError::Conflict("TOO_MANY_REQUESTS".into()));
                }
                if withdrawn {
                    // The decline comes back with its old date, so withdrawing cannot undo it.
                    q::restore_declined(&mut tx, club, me).await?;
                } else {
                    q::upsert_status(&mut tx, club, me, "asked").await?;
                }
            }
            // A declined person is told "asked" until it expires: nothing changes.
            JoinStatus::Asked
        }
    };
    tx.commit().await?;
    Ok(ok(JoinReply { status: reply }))
}

/// `DELETE /api/clubs/:id/join`: withdraw my own request. Idempotent; an unknown club gets the same reply.
async fn withdraw(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(id): Path<String>) -> Reply {
    let me = live_user(&state, uid).await?;
    rate_join(&state, me).await?;
    let Some(club) = parse_id(&id) else { return Ok(ok(WithdrawReply { withdrawn: true })) };
    let mut tx = state.pool.begin().await?;
    if !q::lock_user(&mut tx, me).await? {
        return Err(AppError::Unauthorized);
    }
    if q::lock_club(&mut tx, club).await? {
        q::withdraw(&mut tx, club, me).await?;
        tx.commit().await?;
    }
    Ok(ok(WithdrawReply { withdrawn: true }))
}

/// Turn lengths a table may use (the same as every room).
const TURN_SECONDS: [u16; 4] = [5, 10, 15, 30];
/// Default turn length of a club table.
const DEFAULT_TURN_SECONDS: u16 = 15;
/// Club tables a person may start per hour.
pub const TABLES_PER_HOUR: u32 = 20;

/// Body of `POST /:id/tables`; every field is optional.
#[derive(Serialize, Deserialize, Clone, Debug, Default, TS)]
pub struct TableBody {
    /// Turn length: 5, 10, 15 or 30 (default 15).
    #[ts(optional)]
    pub turn_seconds: Option<u16>,
}

/// Reply of `POST /:id/tables`.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct TableCreated {
    /// The table (a room id); the caller already holds a seat.
    pub room_id: Uuid,
}

/// Serialises the "already sitting?" check and the spawn, so a double tap makes one table.
static TABLE_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// `POST /api/clubs/:id/tables`: start a table for the club, or return the one the caller already sits at.
async fn create_table(
    State(state): State<AppState>,
    AuthUser(uid): AuthUser,
    Path(id): Path<String>,
    body: axum::body::Bytes,
) -> Reply {
    let me = live_user(&state, uid).await?;
    let club = parse_id(&id).ok_or_else(not_in_club)?;
    // No body at all means the defaults; a body that is not valid settings is a 400.
    let settings: TableBody = if body.iter().all(u8::is_ascii_whitespace) {
        TableBody::default()
    } else {
        serde_json::from_slice(&body).map_err(|_| AppError::BadRequest("bad table settings".into()))?
    };
    let turn_seconds = settings.turn_seconds.unwrap_or(DEFAULT_TURN_SECONDS);
    {
        let mut conn = state.pool.acquire().await?;
        require_member(&mut conn, club, me).await?;
    }
    if !TURN_SECONDS.contains(&turn_seconds) {
        return Err(AppError::BadRequest("turn_seconds must be 5, 10, 15 or 30".into()));
    }
    let _guard = TABLE_LOCK.lock().await;
    // Membership again under the lock: a removal that landed meanwhile must not start a table.
    {
        let mut conn = state.pool.acquire().await?;
        require_member(&mut conn, club, me).await?;
    }
    let sitting = room_api::summaries(&state)
        .await
        .into_iter()
        .find(|(_, s)| s.tag == GameTag::Club(club) && s.status != RoomStatus::Finished && s.members.contains(&me));
    if let Some((_, s)) = sitting {
        return Ok(ok(TableCreated { room_id: s.id }));
    }
    ratelimit::check(&state.redis, &format!("club:table:{me}"), TABLES_PER_HOUR, 3600).await?;
    let creator = room_api::seat_user(&state, me).await?;
    let cfg = RoomConfig {
        id: Uuid::new_v4(),
        name: "Club game".into(),
        private: true,
        invite_code: None,
        turn_seconds,
        creator,
        tag: GameTag::Club(club),
        quick: false,
    };
    let room_id = cfg.id;
    let handle = spawn_room(cfg, room_api::deps(&state)).await;
    // A removal, leave or delete may have landed since the check above: look again now that the seat is
    // taken, and give the seat up if the caller is no longer a member (or the check itself failed).
    let still_member = match state.pool.acquire().await {
        Ok(mut conn) => q::is_live_member(&mut conn, club, me).await.unwrap_or(false),
        Err(_) => false,
    };
    if !still_member {
        let (reply, rx) = oneshot::channel();
        if handle.tx.send(RoomCmd::Leave { user_id: me, reply }).await.is_ok() {
            let _ = rx.await;
        }
        return Err(not_in_club());
    }
    Ok(ok(TableCreated { room_id }))
}

/// Removes people from this club's `Waiting` / `Starting` tables: `Some(user)` for one person, `None`
/// for everyone (the club is gone). A running game is not touched. Best effort: a table that
/// ended meanwhile is ignored.
async fn evict(state: &AppState, club: Uuid, user: Option<Uuid>) {
    for (handle, s) in room_api::summaries(state).await {
        if s.tag != GameTag::Club(club) || !matches!(s.status, RoomStatus::Waiting | RoomStatus::Starting) {
            continue;
        }
        for member in s.members.iter().filter(|m| user.is_none_or(|u| u == **m)) {
            let (reply, rx) = oneshot::channel();
            if handle.tx.send(RoomCmd::Leave { user_id: *member, reply }).await.is_ok() {
                let _ = rx.await;
            }
        }
    }
}

/// Unfinished tables of the club, the caller's own first.
async fn club_tables(state: &AppState, me: Uuid, club: Uuid) -> Result<Vec<ClubTable>, AppError> {
    let rooms: Vec<_> = room_api::summaries(state)
        .await
        .into_iter()
        .map(|(_, s)| s)
        .filter(|s| s.tag == GameTag::Club(club) && s.status != RoomStatus::Finished)
        .collect();
    let ids: Vec<Uuid> = rooms.iter().flat_map(|s| s.members.iter().copied()).collect();
    let names = q::usernames(&mut *state.pool.acquire().await?, &ids).await?;
    let name_of = |id: &Uuid| names.iter().find(|(u, _)| u == id).map(|(_, n)| n.clone());
    let mut tables: Vec<ClubTable> = rooms
        .into_iter()
        .map(|s| ClubTable {
            room_id: s.id,
            status: s.status,
            players: s.members.iter().filter_map(name_of).collect(),
            open_seats: u8::try_from(s.open_seats).unwrap_or(0),
            mine: s.members.contains(&me),
        })
        .collect();
    tables.sort_by_key(|t| (!t.mine, t.room_id));
    Ok(tables)
}

/// Builds the whole club page for a member.
async fn build_page(state: &AppState, me: Uuid, club: Uuid) -> Result<ClubPage, AppError> {
    let mut conn = state.pool.acquire().await?;
    require_member(&mut conn, club, me).await?;
    let row = q::cards(&mut conn, me, q::Filter::Ids(vec![club])).await?.into_iter().next().ok_or_else(not_in_club)?;
    let owner_id = row.owner_id;
    let card = card_of(me, row)?;
    let (.., code) = q::settings(&mut conn, club).await?.ok_or_else(not_in_club)?;
    let members_raw = q::people(&mut conn, club).await?;
    let requests_raw = if owner_id == me { q::requests(&mut conn, club).await? } else { Vec::new() };
    let rankable = q::rankable_members(&mut conn, club).await?;
    let history = q::history(&mut conn, club, 20).await?;
    drop(conn);
    let rows = results::club_rows(&state.pool, club).await?;
    let ids: Vec<Uuid> = members_raw.iter().chain(requests_raw.iter()).map(|p| p.0).collect();
    let avatars = crate::avatar::lookup(&state.pool, &ids).await?;
    let person = |(user_id, username): (Uuid, String)| ClubPerson {
        is_owner: user_id == owner_id,
        avatar: avatars.get(&user_id).copied().unwrap_or_else(|| crate::avatar::of(&Value::Null, user_id)),
        user_id,
        username,
    };
    let members: Vec<ClubPerson> = members_raw.into_iter().map(person).collect();
    let requests: Vec<ClubPerson> = requests_raw.into_iter().map(person).collect();
    let mut rank = full_board(results::rank(&rows, &CLUB_RULE), rankable);
    results::with_avatars(&state.pool, &mut rank).await?;
    Ok(ClubPage {
        card,
        code,
        members,
        requests,
        tables: club_tables(state, me, club).await?,
        rank,
        history: history.into_iter().map(|(id, at, seats, scores)| game_of(id, at, &seats, &scores)).collect(),
    })
}

/// Adds live members without a counted game at the bottom, below everyone who has played.
fn full_board(mut board: Vec<BoardRow>, members: Vec<(Uuid, String)>) -> Vec<BoardRow> {
    let mut idle: Vec<(Uuid, String)> =
        members.into_iter().filter(|(id, _)| !board.iter().any(|r| r.user_id == *id)).collect();
    idle.sort_by(|a, b| a.1.cmp(&b.1).then(a.0.cmp(&b.0)));
    let idle_rank = u32::try_from(board.len()).unwrap_or(0) + 1;
    board.extend(idle.into_iter().map(|(user_id, username)| BoardRow {
        rank: idle_rank,
        avatar: crate::avatar::of(&Value::Null, user_id),
        user_id,
        username,
        games: 0,
        wins: 0,
        points: 0.0,
        score: 0,
    }));
    board
}

fn game_of(id: Uuid, at: chrono::DateTime<chrono::Utc>, seats: &Value, scores: &Value) -> ClubGame {
    let scores: Vec<i32> =
        scores.as_array().map(|a| a.iter().map(|v| v.as_i64().and_then(|n| i32::try_from(n).ok()).unwrap_or(0)).collect()).unwrap_or_default();
    let empty = Vec::new();
    let seats_arr = seats.as_array().unwrap_or(&empty);
    let humans = seats_arr.iter().filter(|s| s.get("user_id").is_some_and(|u| !u.is_null())).count();
    let out = seats_arr
        .iter()
        .enumerate()
        .map(|(i, s)| {
            let score = scores.get(i).copied().unwrap_or(0);
            // D27: an early leaver is 4th, the same placing the Rank tab uses (results::placings).
            let left_early = s.get("left_early").and_then(Value::as_bool).unwrap_or(false);
            let place = if left_early { 4 } else { 1 + scores.iter().filter(|&&o| o > score).count() };
            ClubGameSeat {
                name: s.get("username").and_then(Value::as_str).unwrap_or("").to_string(),
                score,
                place: u8::try_from(place).unwrap_or(4),
            }
        })
        .collect();
    ClubGame { id, finished_at: at.to_rfc3339(), seats: out, ranked: humans >= 2 }
}

/// `GET /api/clubs/:id`: the club page, members only.
async fn page(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(id): Path<String>) -> Reply {
    let me = live_user(&state, uid).await?;
    let club = parse_id(&id).ok_or_else(not_in_club)?;
    Ok(ok(build_page(&state, me, club).await?))
}

/// `PATCH /api/clubs/:id`: owner edits settings or resets the code.
async fn patch(
    State(state): State<AppState>,
    AuthUser(uid): AuthUser,
    Path(id): Path<String>,
    body: Result<Json<ClubPatch>, JsonRejection>,
) -> Reply {
    let me = live_user(&state, uid).await?;
    let club = parse_id(&id).ok_or_else(not_in_club)?;
    let mut tx = state.pool.begin().await?;
    if !q::lock_club(&mut tx, club).await? {
        return Err(not_in_club());
    }
    require_owner(&mut tx, club, me).await?;
    let Json(p) = body.map_err(|_| AppError::BadRequestCode("BAD_CLUB"))?;
    let (a, b, n, e, mode, _) = q::settings(&mut tx, club).await?.ok_or_else(not_in_club)?;
    let merged = ClubSettings {
        name_a: p.name_a.unwrap_or(small(a)),
        name_b: p.name_b.unwrap_or(small(b)),
        number: p.number.unwrap_or(small(n)),
        emblem: p.emblem.unwrap_or(small(e)),
        join_mode: p.join_mode.map_or_else(|| JoinMode::from_column(&mode), Ok)?,
    };
    validate(&merged)?;
    q::update_settings(&mut tx, club, dims(&merged), merged.join_mode.column()).await?;
    if p.reset_code == Some(true) {
        let mut done = false;
        for _ in 0..8 {
            if q::set_code(&mut tx, club, &random_code()).await? {
                done = true;
                break;
            }
        }
        if !done {
            return Err(AppError::Internal(anyhow::anyhow!("no free club code")));
        }
    }
    tx.commit().await?;
    Ok(ok(build_page(&state, me, club).await?))
}

/// `DELETE /api/clubs/:id`: owner deletes the club.
async fn delete(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(id): Path<String>) -> Reply {
    let me = live_user(&state, uid).await?;
    let club = parse_id(&id).ok_or_else(not_in_club)?;
    let mut tx = state.pool.begin().await?;
    if !q::lock_club(&mut tx, club).await? {
        return Err(not_in_club());
    }
    require_owner(&mut tx, club, me).await?;
    q::delete_club(&mut tx, club).await?;
    tx.commit().await?;
    evict(&state, club, None).await;
    Ok(ok(DeletedReply { deleted: true }))
}

/// `POST /api/clubs/:id/leave`: leave; the last live member's leaving deletes the club.
async fn leave(State(state): State<AppState>, AuthUser(uid): AuthUser, Path(id): Path<String>) -> Reply {
    let me = live_user(&state, uid).await?;
    let club = parse_id(&id).ok_or_else(not_in_club)?;
    let mut tx = state.pool.begin().await?;
    if !q::lock_club(&mut tx, club).await? {
        return Err(not_in_club());
    }
    require_member(&mut tx, club, me).await?;
    let live = q::live_count(&mut tx, club).await?;
    let deleted = if live <= 1 {
        q::delete_club(&mut tx, club).await?;
        true
    } else if q::owner_of(&mut tx, club).await? == Some(me) {
        return Err(AppError::Conflict("OWNER_MUST_HAND_OVER".into()));
    } else {
        q::delete_member(&mut tx, club, me).await?;
        false
    };
    tx.commit().await?;
    evict(&state, club, Some(me)).await;
    Ok(ok(DeletedReply { deleted }))
}

/// `POST /api/clubs/:id/members/:user_id`: the owner approves, declines, removes or hands over.
async fn member_action(
    State(state): State<AppState>,
    AuthUser(uid): AuthUser,
    Path((id, target)): Path<(String, String)>,
    body: Result<Json<MemberActionBody>, JsonRejection>,
) -> Reply {
    let me = live_user(&state, uid).await?;
    let club = parse_id(&id).ok_or_else(not_in_club)?;
    let mut tx = state.pool.begin().await?;
    let target = parse_id(&target);
    // Lock order: the person being added (if any), then the club.
    if let Some(t) = target.filter(|t| *t != me) {
        q::lock_user(&mut tx, t).await?;
    }
    if !q::lock_club(&mut tx, club).await? {
        return Err(not_in_club());
    }
    require_owner(&mut tx, club, me).await?;
    let Json(MemberActionBody { action }) = body.map_err(|e| AppError::BadRequest(e.to_string()))?;
    let target = target.ok_or(AppError::NotFound)?;
    if target == me {
        return Err(AppError::BadRequestCode("NOT_YOURSELF"));
    }
    match action {
        MemberAction::Approve | MemberAction::Decline => {
            let asked = q::requests(&mut tx, club).await?.iter().any(|(u, _)| *u == target);
            if !asked {
                return Err(AppError::NotFound);
            }
            if action == MemberAction::Decline {
                q::set_status(&mut tx, club, target, "declined").await?;
            } else {
                admit(&mut tx, club, target).await?;
            }
        }
        MemberAction::Remove => {
            let status = q::member_row(&mut tx, club, target).await?;
            if !is_member(&status) {
                return Err(AppError::NotFound);
            }
            q::set_status(&mut tx, club, target, "blocked").await?;
        }
        MemberAction::MakeOwner => {
            if !q::people(&mut tx, club).await?.iter().any(|(u, _)| *u == target) {
                return Err(AppError::NotFound);
            }
            if q::owned_count(&mut tx, target).await? >= MAX_OWNED {
                return Err(AppError::Conflict("TOO_MANY_OWNED".into()));
            }
            q::demote_owners(&mut tx, club).await?;
            q::set_status(&mut tx, club, target, "owner").await?;
        }
    }
    tx.commit().await?;
    if action == MemberAction::Remove {
        evict(&state, club, Some(target)).await;
    }
    Ok(ok(build_page(&state, me, club).await?))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn row(name: &str, rank: u32, games: u32, points: f64) -> BoardRow {
        BoardRow { rank, user_id: Uuid::new_v4(), avatar: crate::avatar::Avatar { face: 0, color: 0 }, username: name.into(), games, wins: 0, points, score: 0 }
    }

    #[test]
    fn idle_members_rank_last() {
        let a = row("a", 1, 2, 5.0);
        let z = row("z", 2, 3, 0.0);
        let idle = (Uuid::new_v4(), "idle".to_string());
        let board = full_board(vec![a, z], vec![idle]);
        let order: Vec<_> = board.iter().map(|r| (r.username.as_str(), r.rank)).collect();
        assert_eq!(order, vec![("a", 1), ("z", 2), ("idle", 3)]);
    }

    #[test]
    fn codes_use_the_alphabet() {
        let c = random_code();
        assert_eq!(c.len(), CODE_LEN);
        assert!(c.bytes().all(|b| CODE_ALPHABET.contains(&b)));
    }

    #[test]
    fn history_places_share_on_ties() {
        let seats = json!([{"user_id": "a", "username": "A"}, {"user_id": "b", "username": "B"}, {"user_id": null, "username": "C"}, {"user_id": null, "username": "D"}]);
        let g = game_of(Uuid::new_v4(), chrono::Utc::now(), &seats, &json!([50, 50, 10, 70]));
        let places: Vec<_> = g.seats.iter().map(|s| s.place).collect();
        assert_eq!(places, vec![2, 2, 4, 1]);
        assert!(g.ranked);
    }

    #[test]
    fn history_puts_an_early_leaver_last() {
        let seats = json!([{"user_id": "a", "username": "A", "left_early": true}, {"user_id": "b", "username": "B", "left_early": false}, {"user_id": null, "username": "C"}, {"user_id": null, "username": "D"}]);
        let g = game_of(Uuid::new_v4(), chrono::Utc::now(), &seats, &json!([90, 50, 10, 70]));
        let places: Vec<_> = g.seats.iter().map(|s| s.place).collect();
        assert_eq!(places, vec![4, 3, 4, 2]); // others keep their place, as in results::placings
    }

    #[test]
    fn settings_ranges() {
        let ok = ClubSettings { name_a: 15, name_b: 0, number: 99, emblem: 11, join_mode: JoinMode::Public };
        assert!(validate(&ok).is_ok());
        for bad in [
            ClubSettings { name_a: 16, ..ok.clone() },
            ClubSettings { name_b: 16, ..ok.clone() },
            ClubSettings { number: 100, ..ok.clone() },
            ClubSettings { emblem: 12, ..ok.clone() },
        ] {
            assert!(validate(&bad).is_err());
        }
    }
}
