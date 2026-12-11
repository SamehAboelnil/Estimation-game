pub mod handlers;
pub mod jwt;
pub mod oauth_verify;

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

/// True for names nobody may register: `samehthebot` and `bot` plus digits only (PLAY2, D55).
/// Case, spaces and underscores are ignored, so `Bot 2` and `bot_2` are refused and `Botros` is not.
pub fn is_reserved_username(name: &str) -> bool {
    let n: String = name.chars().filter(|c| *c != ' ' && *c != '_').flat_map(char::to_lowercase).collect();
    if n == "samehthebot" {
        return true;
    }
    n.strip_prefix("bot").is_some_and(|rest| !rest.is_empty() && rest.chars().all(|c| c.is_ascii_digit()))
}

#[cfg(test)]
mod reserved_tests {
    use super::is_reserved_username;

    #[test]
    fn reserved_names() {
        for n in ["samehthebot", "SamehTheBot", "Sameh The Bot", "sameh_the_bot", "Bot 2", "bot_2", "BOT12"] {
            assert!(is_reserved_username(n), "{n}");
        }
        for n in ["Botros", "bot", "Sameh", "robot2", "bot2x", ""] {
            assert!(!is_reserved_username(n), "{n}");
        }
    }
}
