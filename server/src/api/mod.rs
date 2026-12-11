pub mod clubs;
pub mod friends;
pub mod leaderboard;
pub mod rooms;
pub mod store;
pub mod users;
pub mod weekly;

use axum::{routing::{delete, get, post}, Router};
use crate::state::AppState;

/// REST API sub-router (`/api/*`).
pub fn router() -> Router<AppState> {
    Router::new()
        .route("/users/:id", get(users::get_user).patch(users::update_user))
        .route("/leaderboard", get(leaderboard::get_leaderboard_handler))
        .route("/rooms", get(rooms::list_rooms).post(rooms::create_room))
        .route("/rooms/quick-join", post(rooms::quick_join))
        .route("/rooms/join-by-code", post(rooms::join_by_code_only))
        .route("/rooms/:id", get(rooms::get_room))
        .route("/rooms/:id/join", post(rooms::join_by_room_id))
        .route("/rooms/:id/join-by-code", post(rooms::join_by_code))
        .route("/rooms/:id/leave", delete(rooms::leave_room))
        .route("/rooms/:id/start", post(rooms::start_now))
        .route("/store/items", get(store::list_items))
        .route("/store/purchase", post(store::purchase))
        .nest("/clubs", clubs::router())
        .nest("/weekly", weekly::router())
        .nest("/friends", friends::router())
}
