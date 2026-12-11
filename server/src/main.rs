use std::net::SocketAddr;
use tracing_subscriber::{layer::SubscriberExt, util::SubscriberInitExt};
use server::{
    config, create_app, db,
    room::{log::spawn_log_writer, recorder::spawn_recorder, RoomTimings},
    state::AppState,
};

#[tokio::main]
async fn main() {
    let _ = dotenvy::dotenv();

    tracing_subscriber::registry()
        .with(tracing_subscriber::EnvFilter::try_from_default_env()
            .unwrap_or_else(|_| "server=debug,tower_http=debug".into()))
        .with(tracing_subscriber::fmt::layer())
        .init();

    let cfg = config::Config::from_env();
    if std::env::var("FLY_APP_NAME").is_ok() && cfg.trusted_ip_header.is_none() {
        tracing::warn!("TRUSTED_IP_HEADER is unset on fly.io: every client shares the proxy address, so the per-IP limits will lock everyone out together (set it to Fly-Client-IP)");
    }

    let pool = db::connect(&cfg.database_url)
        .await
        .expect("Failed to connect to PostgreSQL");
    tracing::info!("Connected to PostgreSQL");

    let redis = redis::Client::open(cfg.redis_url.as_str())
        .expect("Invalid Redis URL");
    let mut con = redis
        .get_multiplexed_async_connection()
        .await
        .expect("Failed to connect to Redis");
    redis::cmd("PING")
        .query_async::<String>(&mut con)
        .await
        .expect("Redis PING failed");
    tracing::info!("Connected to Redis");

    let metrics = cfg.metrics_token.as_ref().map(|_| {
        use metrics_exporter_prometheus::{Matcher, PrometheusBuilder};
        PrometheusBuilder::new()
            .set_buckets_for_metric(
                Matcher::Full(server::metrics::DECISION_SECONDS.into()),
                &server::metrics::DECISION_BUCKETS,
            )
            .expect("valid histogram buckets")
            .install_recorder()
            .expect("Failed to install metrics recorder")
    });

    let recorder = spawn_recorder(pool.clone());
    let log = spawn_log_writer(redis.clone());
    let sameh_history = cfg
        .sameh_history_file
        .as_deref()
        .map(|p| server::room::sameh_history::spawn_history_writer(p.into()));
    server::jobs::spawn_purge_job(pool.clone());
    let state = AppState {
        pool,
        redis,
        rooms: Default::default(),
        timings: RoomTimings::from_env(),
        recorder,
        sameh_history,
        log,
        cfg: cfg.clone(),
        google: std::sync::Arc::new(server::auth::oauth_verify::GoogleVerifier::new(cfg.google_client_id.clone())),
        social: Default::default(),
        metrics,
    };

    let app = create_app(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], cfg.port));
    tracing::info!("Listening on {addr}");
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app.into_make_service_with_connect_info::<SocketAddr>()).await.unwrap();
}
