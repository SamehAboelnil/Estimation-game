// GET /api/users/:id, PATCH /api/users/:id
use axum::{extract::{Path, State}, Json};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;
use crate::{auth::AuthUser, db::users, error::AppError, state::AppState};

#[derive(Deserialize)]
pub struct UpdateUserBody {
    pub username: Option<String>,
    pub avatar_config: Option<Value>,
}

/// `GET /api/users/:id` — returns a public user profile. No auth required.
pub async fn get_user(
    State(state): State<AppState>,
    Path(id): Path<Uuid>,
) -> Result<Json<Value>, AppError> {
    let row = users::get_by_id(&state.pool, id)
        .await?
        .ok_or(AppError::NotFound)?;

    Ok(Json(json!({
        "data": {
            "id":           row.id,
            "username":     row.username,
            "xp":           row.xp,
            "level":        row.level,
            "coins":        row.coins,
            "avatar":      crate::avatar::of(&row.avatar_config, row.id),
            // Same object under the old key, so clients that still read it keep working.
            "avatar_config": crate::avatar::of(&row.avatar_config, row.id),
        },
        "error": null
    })))
}

/// `PATCH /api/users/:id` — update username and/or avatar_config.
/// Requires valid JWT; users may only update their own profile.
pub async fn update_user(
    State(state): State<AppState>,
    auth: AuthUser,
    Path(id): Path<Uuid>,
    Json(body): Json<UpdateUserBody>,
) -> Result<Json<Value>, AppError> {
    if auth.0 != id {
        return Err(AppError::Unauthorized);
    }

    if let Some(cfg) = body.avatar_config.as_ref() {
        if crate::avatar::parse(cfg).is_none() {
            return Err(AppError::BadRequestCode("BAD_AVATAR"));
        }
    }
    // Only a name change is checked: an existing "Bot2" may still change its avatar.
    if let Some(name) = body.username.as_deref().filter(|n| crate::auth::is_reserved_username(n)) {
        let current = users::get_by_id(&state.pool, id).await?.ok_or(AppError::NotFound)?;
        if current.username != name {
            return Err(AppError::BadRequestCode("RESERVED_NAME"));
        }
    }

    let updated = users::update_user(
        &state.pool,
        id,
        body.username.as_deref(),
        body.avatar_config.as_ref(),
    )
    .await
    .map_err(|e| match &e {
        sqlx::Error::Database(db) if db.constraint() == Some("users_username_key") => {
            AppError::BadRequest("Username already taken".into())
        }
        _ => AppError::Db(e),
    })?
    .ok_or(AppError::NotFound)?;

    Ok(Json(json!({
        "data": {
            "id":           updated.id,
            "username":     updated.username,
            "xp":           updated.xp,
            "level":        updated.level,
            "coins":        updated.coins,
            "avatar":      crate::avatar::of(&updated.avatar_config, updated.id),
            "avatar_config": crate::avatar::of(&updated.avatar_config, updated.id),
        },
        "error": null
    })))
}
