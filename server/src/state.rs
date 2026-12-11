use crate::config::Config;
use crate::room::{log::LogSender, FinishedGame, Registry, RoomTimings};
use game_core::ai::sameh_record::GameRecord;
use sqlx::PgPool;
use tokio::sync::mpsc;

/// Shared application state injected into all Axum handlers.
#[derive(Clone)]
pub struct AppState {
    pub pool: PgPool,
    pub redis: redis::Client,
    /// Live room actors by id.
    pub rooms: Registry,
    /// Timings handed to every spawned room.
    pub timings: RoomTimings,
    /// Where finished games are sent.
    pub recorder: mpsc::UnboundedSender<FinishedGame>,
    /// SamehTheBot's game records, when `SAMEH_HISTORY_FILE` is set.
    pub sameh_history: Option<mpsc::UnboundedSender<GameRecord>>,
    /// Action log writer handed to every spawned room.
    pub log: LogSender,
    pub cfg: Config,
    /// Google ID-token verifier (cached keys).
    pub google: std::sync::Arc<crate::auth::oauth_verify::GoogleVerifier>,
    /// Presence and game invites (FRIENDS1).
    pub social: std::sync::Arc<crate::social::Social>,
    /// Prometheus handle; `None` when no recorder is installed.
    pub metrics: Option<metrics_exporter_prometheus::PrometheusHandle>,
}

#[cfg(test)]
impl AppState {
    /// Constructs a test AppState without live DB/Redis connections.
    /// Connections are lazy — they will only fail if a handler actually
    /// tries to query the DB/Redis.
    pub fn new_test(cfg: Config) -> Self {
        let pool = sqlx::postgres::PgPoolOptions::new()
            .max_connections(1)
            .connect_lazy(&cfg.database_url)
            .expect("Failed to build test pool");
        let redis = redis::Client::open(cfg.redis_url.as_str())
            .expect("Invalid Redis URL");
        let (recorder, _rx) = mpsc::unbounded_channel();
        let (log, _log_rx) = mpsc::unbounded_channel();
        Self {
            pool,
            redis,
            rooms: Default::default(),
            timings: RoomTimings::instant(),
            recorder,
            sameh_history: None,
            log,
            google: std::sync::Arc::new(crate::auth::oauth_verify::GoogleVerifier::new(cfg.google_client_id.clone())),
            cfg,
            social: Default::default(),
            metrics: None,
        }
    }
}
