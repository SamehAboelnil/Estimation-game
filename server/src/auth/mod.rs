pub mod handlers;
pub mod jwt;

use axum::{
    async_trait,
    extract::FromRequestParts,
    http::{request::Parts, StatusCode},
    routing::{delete, get, patch, post},
    Router,
};
use uuid::Uuid;
use crate::state::AppState;

/// Auth sub-router (`/auth/*`).
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/register",        post(handlers::register))
        .route("/login",           post(handlers::login))
        .route("/logout",          post(handlers::logout))
        .route("/refresh",         post(handlers::refresh))
        .route("/me",              get(handlers::me))
        .route("/oauth",           post(handlers::oauth))
        .route("/link-provider",   post(handlers::link_provider))
        .route("/unlink-provider", delete(handlers::unlink_provider))
        .route("/change-password", post(handlers::change_password))
        .route("/profile",         patch(handlers::update_profile))
        .route("/account",         delete(handlers::delete_account))
}

/// Axum extractor: validates `Authorization: Bearer <jwt>` header.
/// Returns 401 if missing or invalid.
pub struct AuthUser(pub Uuid);

#[async_trait]
impl FromRequestParts<AppState> for AuthUser {
    type Rejection = (StatusCode, &'static str);

    async fn from_request_parts(
        parts: &mut Parts,
        state: &AppState,
    ) -> Result<Self, Self::Rejection> {
        let header = parts
            .headers
            .get(axum::http::header::AUTHORIZATION)
            .and_then(|v| v.to_str().ok())
            .ok_or((StatusCode::UNAUTHORIZED, "Missing Authorization header"))?;

        let token = header
            .strip_prefix("Bearer ")
            .ok_or((StatusCode::UNAUTHORIZED, "Invalid Authorization format"))?;

        let claims = jwt::verify(token, &state.cfg.jwt_secret)
            .map_err(|_| (StatusCode::UNAUTHORIZED, "Invalid or expired token"))?;

        Ok(AuthUser(claims.sub))
    }
}
