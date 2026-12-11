//! Weekly tournament endpoints (`/api/weekly`, TOURN1 W1; D51, D53, AD57).
//!
//! No table, job or freeze: the board is [`results::rank`] over [`results::weekly_rows`], computed on
//! each read. A week is Monday 00:00 UTC to the next Monday, by the game's start; a game must be
//! recorded by one hour after the week ends.
use crate::{
    api::rooms as room_api,
    auth::AuthUser,
    db::users,
    error::AppError,
    ratelimit,
    results::{self, BoardRow, GameTag, WEEKLY_RULE},
    room::{spawn_room, RoomCmd, RoomConfig},
    state::AppState,
    ws::protocol::RoomStatus,
};
use axum::{
    extract::State,
    routing::{get, post},
    Json, Router,
};
use chrono::{DateTime, Datelike, Duration, TimeZone, Utc};
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::PgPool;
use tokio::sync::oneshot;
use ts_rs::TS;
use uuid::Uuid;

/// Rows of the public board.
pub const TOP: usize = 20;
/// New weekly games a person may open per hour.
pub const PLAYS_PER_HOUR: u32 = 20;
/// Turn length of a weekly game, in seconds.
pub const TURN_SECONDS: u16 = 15;

/// Everything the Weekly screen shows, in one request.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
pub struct WeeklyPage {
    /// RFC 3339 time the current week ends (next Monday 00:00 UTC).
    pub ends_at: String,
    /// The best [`TOP`] players this week.
    pub top: Vec<BoardRow>,
    /// The caller's row; `None` until their first counted game.
    pub me: Option<BoardRow>,
    /// Last week's rank 1 (several if shared); empty if nobody played or the week is still counting.
    pub champions: Vec<String>,
    /// The caller has an unfinished weekly game.
    pub running: bool,
}

/// Reply of `POST /api/weekly/play`.
#[derive(Serialize, Deserialize, Clone, Debug, TS)]
pub struct WeeklyPlay {
    /// The caller's weekly game (a room id); all seats are taken, the game starts after the usual countdown.
    pub room_id: Uuid,
}

/// Weekly sub-router, nested at `/api/weekly`.
pub fn router() -> Router<AppState> {
    Router::new().route("/", get(page)).route("/play", post(play))
}

/// Monday 00:00 UTC of the week containing `t`.
pub fn week_start(t: DateTime<Utc>) -> DateTime<Utc> {
    let monday = t.date_naive() - Duration::days(i64::from(t.weekday().num_days_from_monday()));
    Utc.from_utc_datetime(&monday.and_time(chrono::NaiveTime::MIN))
}

/// A game must be recorded within this long after its week ends to count.
const GRACE: Duration = Duration::hours(1);

/// The page for `me` at time `now`. `now` is a parameter so tests need no clock.
pub async fn weekly_page(pool: &PgPool, me: Uuid, running: bool, now: DateTime<Utc>) -> sqlx::Result<WeeklyPage> {
    let start = week_start(now);
    let end = start + Duration::weeks(1);
    let rows = results::weekly_rows(pool, start, end, end + GRACE).await?;
    let board = results::rank(&rows, &WEEKLY_RULE);
    let mut me_row = board.iter().find(|r| r.user_id == me).cloned();
    let mut top: Vec<BoardRow> = board.into_iter().take(TOP).collect();
    results::with_avatars(pool, &mut top).await?;
    if let Some(r) = me_row.as_mut() {
        results::with_avatars(pool, std::slice::from_mut(r)).await?;
    }
    // Last week's champion appears one hour after it ended, when nothing can still enter it.
    let champions = if now >= start + GRACE {
        let prev = start - Duration::weeks(1);
        let rows = results::weekly_rows(pool, prev, start, start + GRACE).await?;
        results::rank(&rows, &WEEKLY_RULE).into_iter().take_while(|r| r.rank == 1).map(|r| r.username).collect()
    } else {
        Vec::new()
    };
    Ok(WeeklyPage { ends_at: end.to_rfc3339(), top, me: me_row, champions, running })
}

type Reply = Result<Json<Value>, AppError>;

/// The caller's unfinished weekly room, if any.
async fn running_room(state: &AppState, me: Uuid) -> Option<Uuid> {
    room_api::summaries(state)
        .await
        .into_iter()
        .find(|(_, s)| s.tag == GameTag::Weekly && s.status != RoomStatus::Finished && s.members.contains(&me))
        .map(|(_, s)| s.id)
}

/// `GET /api/weekly`: the board, the caller's row, last week's champion.
async fn page(State(state): State<AppState>, AuthUser(uid): AuthUser) -> Reply {
    let me = users::get_by_id(&state.pool, uid).await?.ok_or(AppError::Unauthorized)?.id;
    let running = running_room(&state, me).await.is_some();
    let page = weekly_page(&state.pool, me, running, Utc::now()).await?;
    Ok(Json(json!({ "data": page, "error": null })))
}

/// Serialises "already playing?" and the spawn, so parallel taps cannot open two games.
static PLAY_LOCK: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());

/// `POST /api/weekly/play`: the caller's unfinished weekly game, else a new one against the same three
/// bots, started at once. One unfinished game per player; leaving frees them (D51).
async fn play(State(state): State<AppState>, AuthUser(uid): AuthUser) -> Reply {
    let me = users::get_by_id(&state.pool, uid).await?.ok_or(AppError::Unauthorized)?.id;
    let _guard = PLAY_LOCK.lock().await;
    // Continue never fails and never counts against the limit.
    if let Some(room_id) = running_room(&state, me).await {
        return Ok(Json(json!({ "data": WeeklyPlay { room_id }, "error": null })));
    }
    ratelimit::check(&state.redis, &format!("weekly:play:{me}"), PLAYS_PER_HOUR, 3600).await?;
    let creator = room_api::seat_user(&state, me).await?;
    let cfg = RoomConfig {
        id: Uuid::new_v4(),
        name: "Weekly".into(),
        private: true,
        invite_code: None,
        turn_seconds: TURN_SECONDS,
        creator,
        tag: GameTag::Weekly,
        quick: false,
    };
    let room_id = cfg.id;
    let handle = spawn_room(cfg, room_api::deps(&state)).await;
    // All seats are taken before the id leaves this function, so nobody else can ever sit there.
    let (reply, rx) = oneshot::channel();
    handle
        .tx
        .send(RoomCmd::StartNow { user_id: me, reply })
        .await
        .map_err(|_| AppError::Internal(anyhow::anyhow!("weekly room closed before start")))?;
    rx.await
        .map_err(|_| AppError::Internal(anyhow::anyhow!("weekly room closed before start")))?
        .map_err(|e| AppError::Internal(anyhow::anyhow!("weekly start failed: {e}")))?;
    Ok(Json(json!({ "data": WeeklyPlay { room_id }, "error": null })))
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(y: i32, m: u32, d: u32, h: u32, mi: u32, s: u32) -> DateTime<Utc> {
        Utc.with_ymd_and_hms(y, m, d, h, mi, s).unwrap()
    }

    #[test]
    fn week_starts_on_monday_utc() {
        let monday = at(2026, 12, 7, 0, 0, 0);
        assert_eq!(week_start(at(2026, 12, 7, 0, 0, 0)), monday);
        assert_eq!(week_start(at(2026, 12, 13, 23, 59, 59)), monday, "Sunday 23:59:59 is still that week");
        assert_eq!(week_start(at(2026, 12, 14, 0, 0, 0)), at(2026, 12, 14, 0, 0, 0));
        assert_eq!(week_start(at(2026, 12, 9, 15, 30, 0)), monday);
    }

    #[test]
    fn week_start_crosses_new_year() {
        // Thursday 1 Jan 2026: the week began Monday 29 Dec 2025.
        assert_eq!(week_start(at(2026, 1, 1, 12, 0, 0)), at(2025, 12, 29, 0, 0, 0));
        // Monday 30 Dec 2024 is a week start in itself; Wednesday 1 Jan 2025 belongs to it.
        assert_eq!(week_start(at(2025, 1, 1, 0, 0, 0)), at(2024, 12, 30, 0, 0, 0));
    }
}
