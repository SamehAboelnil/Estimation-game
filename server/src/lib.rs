pub mod api;
pub mod auth;
pub mod config;
pub mod db;
pub mod error;
pub mod jobs;
pub mod notifications;
pub mod room;
pub mod state;
pub mod ws;

use axum::{middleware, routing::get, Router};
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
