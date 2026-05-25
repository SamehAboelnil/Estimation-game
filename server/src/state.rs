use std::collections::HashMap;
use std::sync::Arc;
use sqlx::PgPool;
use tokio::sync::RwLock;
use uuid::Uuid;
use crate::config::Config;
use crate::ws::room::Room;

/// Shared application state injected into all Axum handlers.
#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub redis: redis::Client,
    pub rooms: Arc<RwLock<HashMap<Uuid, Room>>>,
    pub cfg: Config,
}

#[cfg(test)]
impl AppState {
    /// Constructs a test AppState without live DB/Redis connections.
    /// Connections are lazy — they will only fail if a handler actually
    /// tries to query the DB/Redis (room-only routes are safe to test).
    pub fn new_test(cfg: Config) -> Self {
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(1)
            .connect_lazy(&cfg.database_url)
            .expect("Failed to build test pool");
        let redis = redis::Client::open(cfg.redis_url.as_str())
            .expect("Invalid Redis URL");
        Self {
            pool,
            redis,
            rooms: Arc::new(RwLock::new(HashMap::new())),
            cfg,
        }
    }
}
