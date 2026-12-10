//! Weekly tournament endpoints (`/api/weekly`); filled in by TOURN1 W1.
use crate::state::AppState;
use axum::Router;

/// Weekly sub-router, nested at `/api/weekly`.
pub fn router() -> Router<AppState> {
    Router::new()
}
