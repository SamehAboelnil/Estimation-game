// GET /leaderboard?limit=50
use axum::{extract::{Query, State}, Json};
use serde::Deserialize;
use serde_json::{json, Value};
use crate::{db::users::get_leaderboard, error::AppError, state::AppState};

#[derive(Deserialize)]
pub struct LeaderboardQuery {
    #[serde(default = "default_limit")]
    limit: i64,
}

fn default_limit() -> i64 { 50 }

/// `GET /api/leaderboard?limit=50` — returns the top users by XP.
pub async fn get_leaderboard_handler(
    State(state): State<AppState>,
    Query(params): Query<LeaderboardQuery>,
) -> Result<Json<Value>, AppError> {
    let limit = params.limit.clamp(1, 100);
    let rows = get_leaderboard(&state.pool, limit).await?;
    let entries: Vec<Value> = rows
        .iter()
        .enumerate()
        .map(|(i, r)| json!({
            "rank":         i + 1,
            "id":           r.id,
            "username":     r.username,
            "xp":           r.xp,
            "level":        r.level,
            "avatar":     crate::avatar::of(&r.avatar_config, r.id),
            "avatar_config": crate::avatar::of(&r.avatar_config, r.id),
        }))
        .collect();
    Ok(Json(json!({ "data": entries, "error": null })))
}
