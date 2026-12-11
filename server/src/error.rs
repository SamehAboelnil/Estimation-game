use axum::{http::StatusCode, response::{IntoResponse, Response}, Json};
use serde_json::json;
use thiserror::Error;

#[derive(Debug, Error)]
pub enum AppError {
    #[error("not found")]
    #[allow(dead_code)]
    NotFound,
    #[error("not found: {0}")]
    NotFoundCode(&'static str),
    #[error("unauthorized")]
    Unauthorized,
    #[error("forbidden: {0}")]
    Forbidden(&'static str),
    #[error("too many requests")]
    TooMany,
    #[error("bad request: {0}")]
    BadRequestCode(&'static str),
    #[error("bad request: {0}")]
    BadRequest(String),
    #[error("conflict: {0}")]
    Conflict(String),
    #[error("internal error")]
    Internal(#[from] anyhow::Error),
    #[error("database error")]
    Db(#[from] sqlx::Error),
}

impl IntoResponse for AppError {
    fn into_response(self) -> Response {
        let (status, code, message) = match &self {
            AppError::NotFound => (StatusCode::NOT_FOUND, "NOT_FOUND", self.to_string()),
            AppError::NotFoundCode(code) => (StatusCode::NOT_FOUND, *code, self.to_string()),
            AppError::Unauthorized => (StatusCode::UNAUTHORIZED, "UNAUTHORIZED", self.to_string()),
            AppError::Forbidden(code) => (StatusCode::FORBIDDEN, *code, self.to_string()),
            AppError::TooMany => (StatusCode::TOO_MANY_REQUESTS, "RATE_LIMITED", self.to_string()),
            AppError::BadRequestCode(code) => (StatusCode::BAD_REQUEST, *code, self.to_string()),
            AppError::BadRequest(m) => (StatusCode::BAD_REQUEST, "BAD_REQUEST", m.clone()),
            AppError::Conflict(m) => (StatusCode::CONFLICT, m.as_str(), m.clone()),
            AppError::Internal(_) | AppError::Db(_) => {
                // The caller only learns "internal server error"; the cause goes to the log. `Display`,
                // not `Debug`: a database error's detail can hold a player's email.
                match &self {
                    AppError::Internal(e) => tracing::error!("internal error: {e}"),
                    AppError::Db(e) => tracing::error!("database error: {e}"),
                    _ => {}
                }
                (StatusCode::INTERNAL_SERVER_ERROR, "INTERNAL_ERROR", "internal server error".into())
            }
        };
        let body = Json(json!({ "data": null, "error": { "code": code, "message": message } }));
        (status, body).into_response()
    }
}
