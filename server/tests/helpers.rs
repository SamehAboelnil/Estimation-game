// Shared test infrastructure for all integration tests.
// Compiled as its own test binary by Cargo (zero test functions) and also
// included as a module by the other test files via `mod helpers;`.
#![allow(dead_code)]

use std::time::Duration;

use futures_util::{SinkExt, StreamExt};
use reqwest::Client;
use serde_json::{json, Value};
use sqlx::PgPool;
use tokio::net::TcpListener;
use tokio_tungstenite::{
    connect_async, tungstenite::Message, MaybeTlsStream, WebSocketStream,
};
use uuid::Uuid;

use jsonwebtoken::{encode, Algorithm, DecodingKey, EncodingKey, Header};
use server::auth::oauth_verify::GoogleVerifier;
use server::{config::Config, create_app, room::{log::spawn_log_writer, recorder::spawn_recorder, RoomTimings}, state::AppState};
use sqlx::Row;

// ── Constants ─────────────────────────────────────────────────────────────────

pub const TEST_JWT_SECRET: &str = "test_secret_32_bytes_padding_xxxx";
/// Legacy fallback DB URL, used only when neither the process env nor
/// `server/.env` provides `DATABASE_URL`.
pub const TEST_DB_URL: &str = "postgres://Sameh@localhost/estimation";
/// Fallback Redis URL.
pub const TEST_REDIS_URL: &str = "redis://127.0.0.1";

fn load_server_env() {
    // dotenvy never overrides variables that are already set, so CI env wins.
    dotenvy::from_path(std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join(".env")).ok();
}

/// The development DB URL: process env, then server/.env, then the legacy constant.
fn dev_database_url() -> String {
    load_server_env();
    std::env::var("DATABASE_URL").unwrap_or_else(|_| TEST_DB_URL.to_string())
}

/// `url` with its database name replaced (query string kept).
fn with_db_name(url: &str, name: &str) -> String {
    let (base, query) = url.split_once('?').map_or((url, ""), |(b, q)| (b, q));
    let cut = base.rfind('/').unwrap_or(base.len());
    let q = if query.is_empty() { String::new() } else { format!("?{query}") };
    format!("{}/{}{}", &base[..cut], name, q)
}

/// Name of the development database (the last path segment of its URL).
fn dev_db_name(url: &str) -> String {
    let base = url.split('?').next().unwrap_or(url);
    base.rsplit('/').next().unwrap_or("estimation").to_string()
}

/// DB URL for tests. Tests leave users, decks and clubs behind, so they run in their own database,
/// `<dev name>_test`, never in the one the dev server and its public boards read (QA #18, #40).
/// `TEST_DATABASE_URL` overrides it exactly; `test_pool` creates the database on first use.
pub fn test_database_url() -> String {
    load_server_env();
    if let Ok(url) = std::env::var("TEST_DATABASE_URL") {
        return url;
    }
    let dev = dev_database_url();
    let name = dev_db_name(&dev);
    if name.ends_with("_test") { dev } else { with_db_name(&dev, &format!("{name}_test")) }
}

/// Creates the test database if it is missing. Parallel creators may race; "already exists" is fine.
async fn ensure_test_database() {
    static DONE: tokio::sync::OnceCell<()> = tokio::sync::OnceCell::const_new();
    DONE.get_or_init(|| async {
        let test_url = test_database_url();
        let dev = dev_database_url();
        if test_url == dev {
            return;
        }
        let name = dev_db_name(&test_url);
        if let Ok(admin) = PgPool::connect(&dev).await {
            let exists: Option<i32> = sqlx::query_scalar("SELECT 1 FROM pg_database WHERE datname = $1")
                .bind(&name)
                .fetch_optional(&admin)
                .await
                .unwrap_or(None);
            if exists.is_none() {
                let _ = sqlx::query(&format!("CREATE DATABASE \"{}\"", name.replace('"', ""))).execute(&admin).await;
            }
            admin.close().await;
        }
    })
    .await;
}

/// Redis URL for tests: process env REDIS_URL, then server/.env, then "redis://127.0.0.1".
pub fn test_redis_url() -> String {
    load_server_env();
    std::env::var("REDIS_URL").unwrap_or_else(|_| TEST_REDIS_URL.to_string())
}

/// Connects to the test DB and applies `sqlx::migrate!("./migrations")` (idempotent).
pub async fn test_pool() -> PgPool {
    ensure_test_database().await;
    let pool = PgPool::connect(&test_database_url())
        .await
        .expect("DB connect failed; check DATABASE_URL (process env or server/.env)");
    sqlx::migrate!("./migrations")
        .run(&pool)
        .await
        .expect("migrations failed");
    pool
}

// ── Type alias ────────────────────────────────────────────────────────────────

pub type WsStream = WebSocketStream<MaybeTlsStream<tokio::net::TcpStream>>;

// ── TestApp ───────────────────────────────────────────────────────────────────

/// A running Axum server bound to a random OS-assigned port.
pub struct TestApp {
    /// e.g. `http://127.0.0.1:54321`
    pub address: String,
    /// e.g. `ws://127.0.0.1:54321`
    pub ws_address: String,
    /// Pool connected to the test database (for assertions).
    pub db: PgPool,
    /// Pre-built HTTP client for REST calls.
    pub http: Client,
    /// The server's state, for tests that call server functions directly (e.g. `auth::end_sessions`).
    pub state: AppState,
}

impl TestApp {
    /// Spins up the full Axum server on a random port.
    /// Requires PostgreSQL (`estimation` DB) and Redis to be running.
    pub async fn spawn() -> Self {
        Self::spawn_with(RoomTimings::instant()).await
    }

    /// Rooms start instantly but bots never move, so started games stay `InProgress`.
    pub async fn spawn_slow() -> Self {
        Self::spawn_with(RoomTimings { bot_move: Duration::from_secs(3600), ..RoomTimings::instant() }).await
    }

    /// Like `spawn`, with explicit room timings.
    pub async fn spawn_with(timings: RoomTimings) -> Self {
        Self::spawn_full(timings, None, None).await
    }

    /// Like `spawn_with`, with an optional metrics handle and bearer token for `/metrics`.
    pub async fn spawn_full(
        timings: RoomTimings,
        metrics: Option<metrics_exporter_prometheus::PrometheusHandle>,
        metrics_token: Option<String>,
    ) -> Self {
        Self::spawn_tuned(timings, metrics, metrics_token, |_| {}).await
    }

    /// Like `spawn_full`, with a hook to change the config (limits, trusted IP header) before start.
    pub async fn spawn_tuned(
        timings: RoomTimings,
        metrics: Option<metrics_exporter_prometheus::PrometheusHandle>,
        metrics_token: Option<String>,
        tune: impl FnOnce(&mut Config),
    ) -> Self {
        let db = test_pool().await;

        let redis_url = test_redis_url();

        let listener = TcpListener::bind("127.0.0.1:0").await.unwrap();
        let port = listener.local_addr().unwrap().port();

        let mut cfg = Config {
                database_url: test_database_url(),
                redis_url,
                jwt_secret: TEST_JWT_SECRET.into(),
                jwt_expiry_seconds: 3600,
                refresh_token_expiry_days: 30,
                revenuecat_api_key: String::new(),
                fcm_server_key: String::new(),
                port,
                metrics_token,
                sameh_history_file: None,
                google_client_id: Some(TEST_GOOGLE_AUD.into()),
                trusted_ip_header: None,
                // Soak and e2e register many accounts from one address: limits off by default.
                register_limit_per_hour: 1_000_000,
                login_limit_per_email: 1_000_000,
                login_limit_per_ip: 1_000_000,
            };
        tune(&mut cfg);
        let redis = redis::Client::open(cfg.redis_url.as_str()).expect("Invalid Redis URL");
        let log = spawn_log_writer(redis.clone());
        let google = std::sync::Arc::new(GoogleVerifier::with_static_keys(
            cfg.google_client_id.clone(),
            vec![(TEST_KID.into(), DecodingKey::from_rsa_pem(GOOD_PUB.as_bytes()).expect("test key"))],
        ));
        let state = AppState {
            pool: db.clone(),
            redis,
            rooms: Default::default(),
            timings,
            recorder: spawn_recorder(db.clone()),
            sameh_history: None,
            log,
            cfg,
            google,
            social: Default::default(),
            metrics,
        };

        let served = state.clone();
        tokio::spawn(async move {
            axum::serve(listener, create_app(served).into_make_service_with_connect_info::<std::net::SocketAddr>())
                .await
                .unwrap();
        });

        // Give the server a moment to bind.
        tokio::time::sleep(Duration::from_millis(10)).await;

        TestApp {
            address: format!("http://127.0.0.1:{port}"),
            ws_address: format!("ws://127.0.0.1:{port}"),
            db,
            http: Client::new(),
            state,
        }
    }
}

// ── Auth helpers ──────────────────────────────────────────────────────────────

/// Registers a fresh user (suffix keeps username/email unique across parallel
/// test runs) and returns `(user_id, access_token)`.
pub async fn register_user(app: &TestApp, base_name: &str) -> (String, String) {
    let suffix = &Uuid::new_v4().to_string()[..8];
    let username = format!("{base_name}_{suffix}");
    let email = format!("{username}@test.example");

    let res = app
        .http
        .post(format!("{}/auth/register", app.address))
        .json(&json!({
            "username": username,
            "email": email,
            "password": "Password123!"
        }))
        .send()
        .await
        .expect("register request failed");

    assert_eq!(res.status().as_u16(), 200, "register should return 200");

    let body: Value = res.json().await.expect("register response not JSON");
    let token = body["data"]["tokens"]["access_token"]
        .as_str()
        .expect("no access_token in register response")
        .to_string();

    // Fetch the user's UUID from the DB (avoids needing to decode the JWT
    // and adds a DB round-trip that validates the row actually exists).
    let row = sqlx::query("SELECT id FROM users WHERE email = $1")
        .bind(&email)
        .fetch_one(&app.db)
        .await
        .expect("user not found in DB after register");
    let user_id: Uuid = row.try_get("id").unwrap();

    (user_id.to_string(), token)
}

/// Issues a JWT that expired 1 hour ago (leeway-safe for testing 401 responses).
pub fn make_expired_token() -> String {
    use jsonwebtoken::{encode, EncodingKey, Header};
    use server::auth::jwt::Claims;

    let exp = std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .unwrap()
        .as_secs()
        .saturating_sub(3600); // 1 hour in the past

    let claims = Claims { sub: Uuid::new_v4(), exp, jti: Uuid::new_v4() };
    encode(
        &Header::default(),
        &claims,
        &EncodingKey::from_secret(TEST_JWT_SECRET.as_bytes()),
    )
    .unwrap()
}

// ── WebSocket helpers ─────────────────────────────────────────────────────────

/// Opens a WebSocket to `/ws?token=TOKEN&room_id=ROOM_ID`.
pub async fn connect_ws(ws_addr: &str, token: &str, room_id: Uuid) -> WsStream {
    let url = format!("{ws_addr}/ws?token={token}&room_id={room_id}");
    let (ws, _) = connect_async(&url).await.expect("WS connect failed");
    ws
}

/// Drains incoming frames until one with `"type" == target_type` arrives,
/// or the total `timeout_ms` budget is exhausted. Returns the matched message.
pub async fn recv_until(
    ws: &mut WsStream,
    target_type: &str,
    timeout_ms: u64,
) -> Option<Value> {
    let deadline =
        tokio::time::Instant::now() + Duration::from_millis(timeout_ms);
    loop {
        let remaining =
            deadline.saturating_duration_since(tokio::time::Instant::now());
        if remaining.is_zero() {
            return None;
        }
        match tokio::time::timeout(remaining, ws.next()).await {
            Ok(Some(Ok(Message::Text(text)))) => {
                let v: Value =
                    serde_json::from_str(&text).unwrap_or(Value::Null);
                if v["type"] == target_type {
                    return Some(v);
                }
            }
            Ok(None) | Err(_) => return None,
            _ => continue,
        }
    }
}

/// Reads the next text frame within `timeout_ms`. Returns `None` on
/// timeout or connection close.
pub async fn recv_next(ws: &mut WsStream, timeout_ms: u64) -> Option<Value> {
    match tokio::time::timeout(
        Duration::from_millis(timeout_ms),
        ws.next(),
    )
    .await
    {
        Ok(Some(Ok(Message::Text(text)))) => {
            serde_json::from_str(&text).ok()
        }
        _ => None,
    }
}

/// Sends a JSON value as a text frame.
pub async fn send_json(ws: &mut WsStream, msg: Value) {
    ws.send(Message::Text(serde_json::to_string(&msg).unwrap()))
        .await
        .expect("WS send failed");
}

// ── Room REST helpers ─────────────────────────────────────────────────────────

/// Sends a request with a bearer token and returns `(status, json body)`.
pub async fn api(
    app: &TestApp,
    method: reqwest::Method,
    path: &str,
    token: &str,
    body: Option<Value>,
) -> (u16, Value) {
    let mut req = app
        .http
        .request(method, format!("{}{path}", app.address))
        .bearer_auth(token);
    if let Some(b) = body {
        req = req.json(&b);
    }
    let res = req.send().await.expect("request failed");
    let status = res.status().as_u16();
    (status, res.json().await.unwrap_or(Value::Null))
}

/// `POST /api/rooms`.
pub async fn create_room(app: &TestApp, token: &str, body: Value) -> (u16, Value) {
    api(app, reqwest::Method::POST, "/api/rooms", token, Some(body)).await
}

/// `POST /api/rooms/:id/join`.
pub async fn join_room(app: &TestApp, token: &str, room_id: &str) -> (u16, Value) {
    api(app, reqwest::Method::POST, &format!("/api/rooms/{room_id}/join"), token, Some(json!({}))).await
}

/// `POST /api/rooms/quick-join`.
pub async fn quick_join(app: &TestApp, token: &str) -> (u16, Value) {
    api(app, reqwest::Method::POST, "/api/rooms/quick-join", token, Some(json!({}))).await
}

/// `GET /api/rooms/:id`.
pub async fn get_room(app: &TestApp, token: &str, room_id: &str) -> (u16, Value) {
    api(app, reqwest::Method::GET, &format!("/api/rooms/{room_id}"), token, None).await
}

/// Grants closed-beta access to a user.
pub async fn set_beta(db: &PgPool, user_id: &str) {
    let id: Uuid = user_id.parse().expect("user id");
    server::db::users::set_beta_access(db, id, true).await.expect("set beta");
}

/// Registers a user with beta access; returns `(user_id, token)`.
pub async fn register_beta_user(app: &TestApp, name: &str) -> (String, String) {
    let (id, token) = register_user(app, name).await;
    set_beta(&app.db, &id).await;
    (id, token)
}

// ── Google test tokens ────────────────────────────────────────────────────────

/// Audience the test server accepts.
pub const TEST_GOOGLE_AUD: &str = "test-client.apps.googleusercontent.com";
/// Key id of the test key the server trusts.
pub const TEST_KID: &str = "test-key-1";
/// Public half of the key the server trusts.
pub const GOOD_PUB: &str = include_str!("fixtures/oauth_test_good.pub.pem");
const GOOD_PRIV: &str = include_str!("fixtures/oauth_test_good.pem");
const OTHER_PRIV: &str = include_str!("fixtures/oauth_test_other.pem");

/// What a minted Google token should look like.
pub struct GoogleToken<'a> {
    pub sub: &'a str,
    pub aud: &'a str,
    pub exp_offset_secs: i64,
    /// Sign with a key the server does not trust.
    pub wrong_key: bool,
    pub email: Option<&'a str>,
    pub email_verified: bool,
    pub name: Option<&'a str>,
}

impl<'a> GoogleToken<'a> {
    /// A valid token for `sub`.
    pub fn valid(sub: &'a str) -> Self {
        Self { sub, aud: TEST_GOOGLE_AUD, exp_offset_secs: 600, wrong_key: false, email: None, email_verified: true, name: None }
    }

    /// Signs the token (RS256).
    pub fn sign(&self) -> String {
        let now = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() as i64;
        let mut h = Header::new(Algorithm::RS256);
        h.kid = Some(TEST_KID.into());
        let mut claims = json!({
            "sub": self.sub, "aud": self.aud, "iss": "https://accounts.google.com",
            "exp": now + self.exp_offset_secs, "email_verified": self.email_verified,
        });
        if let Some(e) = self.email { claims["email"] = json!(e); }
        if let Some(n) = self.name { claims["name"] = json!(n); }
        let pem = if self.wrong_key { OTHER_PRIV } else { GOOD_PRIV };
        encode(&h, &claims, &EncodingKey::from_rsa_pem(pem.as_bytes()).expect("test key")).expect("sign")
    }
}
