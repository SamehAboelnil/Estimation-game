pub mod api;
pub mod auth;
pub mod avatar;
pub mod config;
pub mod db;
pub mod error;
pub mod jobs;
pub mod metrics;
pub mod notifications;
pub mod ratelimit;
pub mod results;
pub mod social;
pub mod room;
pub mod state;
pub mod ws;

use axum::{
    extract::State,
    http::{header, HeaderMap, StatusCode},
    middleware,
    response::IntoResponse,
    routing::get,
    Router,
};
use tower_http::cors::{Any, CorsLayer};
use crate::state::AppState;

/// Builds the Axum application router with all routes and middleware.
/// Extracted from `main` so integration tests can construct the app
/// without spinning up a real server.
pub fn create_app(state: AppState) -> Router {
    let cors = CorsLayer::new()
        .allow_origin(Any)
        .allow_methods(Any)
        .allow_headers(Any);

    Router::new()
        .route("/metrics", get(metrics_handler))
        .route("/health", get(|| async { "OK" }))
        .route(
            "/ws",
            get(ws::handler::ws_handler).route_layer(
                middleware::from_fn_with_state(state.clone(), ws::handler::jwt_auth_middleware),
            ),
        )
        .nest("/auth", auth::router())
        .nest("/api", api::router())
        .layer(cors)
        .with_state(state)
}

/// `GET /metrics`: 404 unless a recorder and `METRICS_TOKEN` are configured; 401 without the
/// matching bearer token; otherwise the Prometheus text exposition.
async fn metrics_handler(State(state): State<AppState>, headers: HeaderMap) -> impl IntoResponse {
    let (Some(handle), Some(token)) = (&state.metrics, &state.cfg.metrics_token) else {
        return StatusCode::NOT_FOUND.into_response();
    };
    let given = headers
        .get(header::AUTHORIZATION)
        .and_then(|v| v.to_str().ok())
        .and_then(|v| v.strip_prefix("Bearer "));
    if given != Some(token.as_str()) {
        return StatusCode::UNAUTHORIZED.into_response();
    }
    (
        [(header::CONTENT_TYPE, "text/plain; version=0.0.4")],
        handle.render(),
    )
        .into_response()
}
