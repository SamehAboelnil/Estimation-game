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

    let recorder = spawn_recorder(pool.clone());
    let log = spawn_log_writer(redis.clone());
    server::jobs::spawn_purge_job(pool.clone());
    let state = AppState {
        pool,
        redis,
        rooms: Default::default(),
        timings: RoomTimings::from_env(),
        recorder,
        log,
        cfg: cfg.clone(),
    };

    let app = create_app(state);

    let addr = SocketAddr::from(([0, 0, 0, 0], cfg.port));
    tracing::info!("Listening on {addr}");
    let listener = tokio::net::TcpListener::bind(addr).await.unwrap();
    axum::serve(listener, app).await.unwrap();
}
