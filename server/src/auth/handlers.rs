use axum::{extract::{ConnectInfo, State}, http::HeaderMap, Json};
use std::net::SocketAddr;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use uuid::Uuid;
use crate::{auth::AuthUser, error::AppError, state::AppState};

// ── Rate limits ────────────────────────────────────────────────────────────────

/// The client address for rate limiting: the header named by `TRUSTED_IP_HEADER` when set
/// (last comma-separated entry, the one a trusted proxy appends), else the socket address.
/// The header is only read when the operator names it, so a client cannot pick its own bucket by default.
fn client_ip(state: &AppState, headers: &HeaderMap, peer: Option<SocketAddr>) -> String {
    if let Some(name) = state.cfg.trusted_ip_header.as_deref() {
        if let Some(v) = headers.get(name).and_then(|v| v.to_str().ok()) {
            if let Some(last) = v.rsplit(',').next().map(str::trim).filter(|s| !s.is_empty()) {
                return last.chars().take(64).collect();
            }
        }
    }
    peer.map(|p| p.ip().to_string()).unwrap_or_else(|| "unknown".into())
}


// ── Request/response types ────────────────────────────────────────────────────

#[derive(Deserialize)]
pub struct RegisterBody {
    pub username: String,
    pub email: String,
    pub password: String,
    /// Optional avatar URL chosen during sign-up.
    pub avatar_url: Option<String>,
}

#[derive(Deserialize)]
pub struct LoginBody {
    pub email: String,
    pub password: String,
}

#[derive(Deserialize)]
pub struct RefreshBody {
    pub refresh_token: String,
}

#[derive(Deserialize)]
pub struct LogoutBody {
    pub refresh_token: String,
}

#[derive(Deserialize)]
pub struct ChangePasswordBody {
    pub current_password: String,
    pub new_password: String,
}

#[derive(Deserialize)]
pub struct UpdateProfileBody {
    pub username: Option<String>,
    pub avatar_url: Option<String>,
    pub online_status: Option<String>,
}

#[derive(Deserialize)]
pub struct OAuthBody {
    /// Raw ID token from Google / Apple SDK.
    pub id_token: String,
    pub provider: String,      // "google" | "apple"
    pub nickname: Option<String>,
    pub avatar_url: Option<String>,
}

#[derive(Deserialize)]
pub struct LinkProviderBody {
    pub id_token: String,
    pub provider: String,
}

#[derive(Serialize)]
pub struct TokenResponse {
    pub access_token: String,
    pub refresh_token: String,
}

/// Full user payload returned after auth operations.
#[derive(Serialize)]
pub struct UserPayload {
    pub id: String,
    pub username: String,
    pub email: String,
    pub avatar_url: Option<String>,
    /// The avatar picture ids (stored choice or the computed default).
    pub avatar: crate::avatar::Avatar,
    pub tier: String,
    pub online_status: String,
    pub xp: i32,
    pub level: i32,
    pub coins: i32,
    pub games_played: i32,
    pub win_lose_ratio: f64,
    pub best_streak: i32,
    pub linked_providers: Vec<String>,
}

// ── Helpers ───────────────────────────────────────────────────────────────────

/// Stores a refresh token in Redis with the configured TTL.
async fn store_refresh_token(
    client: &redis::Client,
    token: &str,
    user_id: Uuid,
    expiry_days: u64,
) -> Result<(), AppError> {
    let mut con = client
        .get_multiplexed_async_connection()
        .await
        .map_err(|e| AppError::Internal(anyhow::anyhow!("Redis: {e}")))?;
    let key = format!("refresh:{token}");
    let ttl = (expiry_days * 86_400) as i64;
    redis::cmd("SET")
        .arg(&key)
        .arg(user_id.to_string())
        .arg("EX")
        .arg(ttl)
        .query_async::<()>(&mut con)
        .await
        .map_err(|e| AppError::Internal(anyhow::anyhow!("Redis SET: {e}")))?;
    Ok(())
}

/// Rotation script (AD49): returns `{user id, refresh token}` or false.
/// Plain keys rotate to `new` and leave a 30 s `next:` link; linked keys
/// follow the chain to the live token.
const ROTATE_SCRIPT: &str = r#"
local key = KEYS[1]
local v = redis.call('GET', key)
if not v then return false end
if string.sub(v,1,5) ~= 'next:' then
  redis.call('SET', 'refresh:'..ARGV[1], v, 'EX', ARGV[2])
  redis.call('SET', key, 'next:'..ARGV[1], 'EX', 30)
  return {v, ARGV[1]}
end
for i=1,8 do
  local t = string.sub(v,6)
  v = redis.call('GET', 'refresh:'..t)
  if not v then return false end
  if string.sub(v,1,5) ~= 'next:' then return {v, t} end
end
return false
"#;

/// Revocation script (AD49): deletes a token and every successor in its chain.
const REVOKE_SCRIPT: &str = r#"
local key = KEYS[1]
for i=1,9 do
  local v = redis.call('GET', key)
  redis.call('DEL', key)
  if not v or string.sub(v,1,5) ~= 'next:' then return 1 end
  key = 'refresh:'..string.sub(v,6)
end
return 1
"#;

/// Deletes a refresh token and its successor chain from Redis.
async fn delete_refresh_token(client: &redis::Client, token: &str) -> Result<(), AppError> {
    let mut con = client
        .get_multiplexed_async_connection()
        .await
        .map_err(|e| AppError::Internal(anyhow::anyhow!("Redis: {e}")))?;
    redis::Script::new(REVOKE_SCRIPT)
        .key(format!("refresh:{token}"))
        .invoke_async::<i64>(&mut con)
        .await
        .map_err(|e| AppError::Internal(anyhow::anyhow!("Redis EVAL: {e}")))?;
    Ok(())
}

/// Issues both tokens and stores the refresh token in Redis.
async fn issue_tokens(state: &AppState, user_id: Uuid) -> Result<TokenResponse, AppError> {
    let access_token = crate::auth::jwt::issue(
        user_id,
        state.cfg.jwt_expiry_seconds,
        &state.cfg.jwt_secret,
    )
    .map_err(|e| AppError::Internal(anyhow::anyhow!("JWT issue: {e}")))?;

    let refresh_token = Uuid::new_v4().to_string();
    store_refresh_token(
        &state.redis,
        &refresh_token,
        user_id,
        state.cfg.refresh_token_expiry_days,
    )
    .await?;

    Ok(TokenResponse { access_token, refresh_token })
}

/// Loads the linked OAuth providers for a user.
async fn linked_providers(pool: &sqlx::PgPool, user_id: Uuid) -> Vec<String> {
    sqlx::query_scalar!(
        "SELECT provider FROM user_oauth_providers WHERE user_id = $1",
        user_id
    )
    .fetch_all(pool)
    .await
    .unwrap_or_default()
}

/// Builds the UserPayload for a given user row.
async fn build_user_payload(pool: &sqlx::PgPool, user_id: Uuid) -> Result<UserPayload, AppError> {
    let row = sqlx::query!(
        r#"SELECT id, username, email, avatar_url, avatar_config, tier, online_status,
                  xp, level, coins, games_played, games_won, best_streak
           FROM users WHERE id = $1 AND deleted_at IS NULL"#,
        user_id
    )
    .fetch_optional(pool)
    .await
    .map_err(AppError::Db)?
    .ok_or(AppError::Unauthorized)?;

    let providers = linked_providers(pool, user_id).await;
    let win_lose_ratio = if row.games_played == 0 {
        0.0
    } else {
        row.games_won as f64 / row.games_played as f64
    };

    Ok(UserPayload {
        id: row.id.to_string(),
        username: row.username,
        email: row.email,
        avatar_url: row.avatar_url,
        avatar: crate::avatar::of(&row.avatar_config, row.id),
        tier: row.tier,
        online_status: row.online_status,
        xp: row.xp,
        level: row.level,
        coins: row.coins,
        games_played: row.games_played,
        win_lose_ratio,
        best_streak: row.best_streak,
        linked_providers: providers,
    })
}

// ── Handlers ──────────────────────────────────────────────────────────────────

/// Hashes a password (bcrypt cost 12) off the async worker threads.
async fn hash_password(password: String) -> Result<String, AppError> {
    tokio::task::spawn_blocking(move || bcrypt::hash(password, 12))
        .await
        .map_err(|e| AppError::Internal(anyhow::anyhow!("bcrypt join: {e}")))?
        .map_err(|e| AppError::Internal(anyhow::anyhow!("bcrypt: {e}")))
}

/// Checks a password off the async worker threads. A Google-only account has an empty hash:
/// that is a wrong password (false), never an error.
async fn verify_password(password: String, hash: String) -> Result<bool, AppError> {
    if hash.is_empty() {
        return Ok(false);
    }
    tokio::task::spawn_blocking(move || bcrypt::verify(password, &hash))
        .await
        .map_err(|e| AppError::Internal(anyhow::anyhow!("bcrypt join: {e}")))?
        .map_err(|e| AppError::Internal(anyhow::anyhow!("bcrypt: {e}")))
}

/// Checks the provider name and verifies the ID token. Fails closed: Apple, a missing client id,
/// and every bad token are refused.
async fn verify_provider(
    state: &AppState,
    provider: &str,
    id_token: &str,
) -> Result<crate::auth::oauth_verify::GoogleIdentity, AppError> {
    use crate::auth::oauth_verify::VerifyError;
    match provider {
        "google" => state.google.verify(id_token).await.map_err(|e| match e {
            VerifyError::NotConfigured => AppError::BadRequestCode("PROVIDER_UNAVAILABLE"),
            VerifyError::Invalid | VerifyError::KeysUnavailable => AppError::Unauthorized,
        }),
        "apple" => Err(AppError::BadRequestCode("PROVIDER_UNAVAILABLE")),
        _ => Err(AppError::BadRequest("Unsupported OAuth provider".into())),
    }
}

/// `POST /auth/register` — creates a new user account and returns tokens + user.
pub async fn register(
    State(state): State<AppState>,
    headers: HeaderMap,
    peer: Option<ConnectInfo<SocketAddr>>,
    Json(body): Json<RegisterBody>,
) -> Result<Json<Value>, AppError> {
    let ip = client_ip(&state, &headers, peer.map(|c| c.0));
    crate::ratelimit::check_closed(&state.redis, &format!("register:ip:{ip}"), state.cfg.register_limit_per_hour, 3600).await?;
    if super::is_reserved_username(&body.username) {
        return Err(AppError::BadRequestCode("RESERVED_NAME"));
    }
    let hash = hash_password(body.password.clone()).await?;

    let id: Uuid = sqlx::query_scalar!(
        "INSERT INTO users (username, email, password_hash, avatar_url)
         VALUES ($1, $2, $3, $4) RETURNING id",
        body.username,
        body.email,
        hash,
        body.avatar_url,
    )
    .fetch_one(&state.pool)
    .await
    .map_err(|e| match &e {
        sqlx::Error::Database(db) if db.constraint() == Some("users_email_key") => {
            AppError::BadRequest("Email already registered".into())
        }
        sqlx::Error::Database(db) if db.constraint() == Some("users_username_key") => {
            AppError::BadRequest("Username already taken".into())
        }
        _ => AppError::Db(e),
    })?;

    let tokens = issue_tokens(&state, id).await?;
    let user = build_user_payload(&state.pool, id).await?;
    Ok(Json(json!({ "data": { "tokens": tokens, "user": user }, "error": null })))
}

/// A real bcrypt hash that matches nothing, so unknown, deleted and Google-only accounts cost the
/// same time as a wrong password.
async fn dummy_hash() -> Result<String, AppError> {
    static DUMMY: tokio::sync::OnceCell<String> = tokio::sync::OnceCell::const_new();
    DUMMY
        .get_or_try_init(|| hash_password(Uuid::new_v4().to_string()))
        .await
        .cloned()
}

/// `POST /auth/login` — verifies credentials and returns tokens + user.
///
/// Limits: per-IP on every attempt; per email+IP on wrong passwords only, so a stranger on another
/// address cannot lock a player out and good logins are never counted.
pub async fn login(
    State(state): State<AppState>,
    headers: HeaderMap,
    peer: Option<ConnectInfo<SocketAddr>>,
    Json(body): Json<LoginBody>,
) -> Result<Json<Value>, AppError> {
    let ip = client_ip(&state, &headers, peer.map(|c| c.0));
    crate::ratelimit::check_closed(&state.redis, &format!("login:ip:{ip}"), state.cfg.login_limit_per_ip, 900).await?;
    let email_key: String = body.email.trim().to_lowercase().chars().take(254).collect();
    let fail_key = format!("login:fail:{ip}:{email_key}");
    crate::ratelimit::peek_closed(&state.redis, &fail_key, state.cfg.login_limit_per_email).await?;

    let user = crate::db::users::get_by_email(&state.pool, &body.email).await?;
    let usable = match user {
        Some(u) => {
            let deleted: Option<chrono::DateTime<chrono::Utc>> =
                sqlx::query_scalar!("SELECT deleted_at FROM users WHERE id = $1", u.id)
                    .fetch_one(&state.pool)
                    .await
                    .map_err(AppError::Db)?;
            (deleted.is_none() && !u.password_hash.is_empty()).then_some(u)
        }
        None => None,
    };
    let hash = match &usable {
        Some(u) => u.password_hash.clone(),
        None => dummy_hash().await?,
    };
    let valid = verify_password(body.password.clone(), hash).await?;
    let Some(user) = usable.filter(|_| valid) else {
        crate::ratelimit::check_closed(&state.redis, &fail_key, state.cfg.login_limit_per_email, 900).await?;
        return Err(AppError::Unauthorized);
    };

    crate::auth::gate(&state.pool, user.id).await?;
    let tokens = issue_tokens(&state, user.id).await?;
    let payload = build_user_payload(&state.pool, user.id).await?;
    Ok(Json(json!({ "data": { "tokens": tokens, "user": payload }, "error": null })))
}

/// `POST /auth/logout` — revokes the refresh token.
pub async fn logout(
    State(state): State<AppState>,
    Json(body): Json<LogoutBody>,
) -> Result<Json<Value>, AppError> {
    delete_refresh_token(&state.redis, &body.refresh_token).await?;
    Ok(Json(json!({ "data": null, "error": null })))
}

/// `POST /auth/refresh` — exchanges a refresh token for a new JWT pair.
pub async fn refresh(
    State(state): State<AppState>,
    Json(body): Json<RefreshBody>,
) -> Result<Json<Value>, AppError> {
    let mut con = state
        .redis
        .get_multiplexed_async_connection()
        .await
        .map_err(|e| AppError::Internal(anyhow::anyhow!("Redis: {e}")))?;

    let new_token = Uuid::new_v4().to_string();
    let term_secs = (state.cfg.refresh_token_expiry_days * 86_400) as i64;

    let rotated: Option<(String, String)> = redis::Script::new(ROTATE_SCRIPT)
        .key(format!("refresh:{}", body.refresh_token))
        .arg(&new_token)
        .arg(term_secs)
        .invoke_async(&mut con)
        .await
        .map_err(|e| AppError::Internal(anyhow::anyhow!("Redis EVAL: {e}")))?;
    let (user_id_str, refresh_token) = rotated.ok_or(AppError::Unauthorized)?;
    let user_id: Uuid = user_id_str.parse().map_err(|_| AppError::Unauthorized)?;

    // Reject deleted or purged accounts and revoke the chain.
    if crate::db::users::get_by_id(&state.pool, user_id)
        .await
        .map_err(AppError::Db)?
        .is_none() {
        delete_refresh_token(&state.redis, &body.refresh_token).await?;
        return Err(AppError::Unauthorized);
    }

    if let Err(e) = crate::auth::gate(&state.pool, user_id).await {
        if matches!(e, AppError::Forbidden(_)) {
            delete_refresh_token(&state.redis, &body.refresh_token).await?;
        }
        return Err(e);
    }

    let access_token = crate::auth::jwt::issue(
        user_id,
        state.cfg.jwt_expiry_seconds,
        &state.cfg.jwt_secret,
    )
    .map_err(|e| AppError::Internal(anyhow::anyhow!("JWT issue: {e}")))?;
    let tokens = TokenResponse { access_token, refresh_token };
    Ok(Json(json!({ "data": tokens, "error": null })))
}

/// `DELETE /auth/account` — soft-deletes the authenticated user's account.
pub async fn delete_account(
    State(state): State<AppState>,
    AuthUser(user_id): AuthUser,
    Json(body): Json<LogoutBody>,
) -> Result<Json<Value>, AppError> {
    sqlx::query!(
        "UPDATE users SET deleted_at = now() WHERE id = $1",
        user_id
    )
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;

    // Revoke token best-effort.
    let _ = delete_refresh_token(&state.redis, &body.refresh_token).await;
    Ok(Json(json!({ "data": null, "error": null })))
}

/// `POST /auth/change-password` — changes the authenticated user's password.
pub async fn change_password(
    State(state): State<AppState>,
    AuthUser(user_id): AuthUser,
    Json(body): Json<ChangePasswordBody>,
) -> Result<Json<Value>, AppError> {
    let row = sqlx::query!(
        "SELECT password_hash FROM users WHERE id = $1 AND deleted_at IS NULL",
        user_id
    )
    .fetch_optional(&state.pool)
    .await
    .map_err(AppError::Db)?
    .ok_or(AppError::Unauthorized)?;

    let valid = verify_password(body.current_password.clone(), row.password_hash.clone()).await?;
    if !valid {
        return Err(AppError::BadRequest("Current password is incorrect".into()));
    }

    let new_hash = hash_password(body.new_password.clone()).await?;

    sqlx::query!(
        "UPDATE users SET password_hash = $2 WHERE id = $1",
        user_id,
        new_hash
    )
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;

    Ok(Json(json!({ "data": null, "error": null })))
}

/// `PATCH /auth/profile` — updates username, avatar_url, or online_status.
pub async fn update_profile(
    State(state): State<AppState>,
    AuthUser(user_id): AuthUser,
    Json(body): Json<UpdateProfileBody>,
) -> Result<Json<Value>, AppError> {
    if let Some(name) = body.username.as_deref().filter(|n| super::is_reserved_username(n)) {
        let current: Option<String> = sqlx::query_scalar!("SELECT username FROM users WHERE id = $1", user_id)
            .fetch_optional(&state.pool)
            .await
            .map_err(AppError::Db)?;
        if current.as_deref() != Some(name) {
            return Err(AppError::BadRequestCode("RESERVED_NAME"));
        }
    }
    sqlx::query!(
        r#"UPDATE users
           SET username      = COALESCE($2, username),
               avatar_url    = COALESCE($3, avatar_url),
               online_status = COALESCE($4, online_status)
           WHERE id = $1 AND deleted_at IS NULL"#,
        user_id,
        body.username,
        body.avatar_url,
        body.online_status,
    )
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;

    let payload = build_user_payload(&state.pool, user_id).await?;
    Ok(Json(json!({ "data": payload, "error": null })))
}

/// `GET /auth/me` — returns the authenticated user's profile.
pub async fn me(
    State(state): State<AppState>,
    AuthUser(user_id): AuthUser,
) -> Result<Json<Value>, AppError> {
    let payload = build_user_payload(&state.pool, user_id).await?;
    Ok(Json(json!({ "data": payload, "error": null })))
}

/// `POST /auth/oauth` — sign-in or sign-up via Google / Apple ID token.
///
/// The ID token is verified (RS256 against Google's cached keys, issuer, audience =
/// `GOOGLE_CLIENT_ID`, expiry) and its `sub` is the durable `provider_id`. Apple is refused
/// until it is set up; with no client id configured Google is refused too. No raw-token fallback.
pub async fn oauth(
    State(state): State<AppState>,
    headers: HeaderMap,
    peer: Option<ConnectInfo<SocketAddr>>,
    Json(body): Json<OAuthBody>,
) -> Result<Json<Value>, AppError> {
    // Same door as login/register: per-IP limit on every call (fail closed), and the register
    // limit again below when the call creates an account.
    let ip = client_ip(&state, &headers, peer.map(|c| c.0));
    crate::ratelimit::check_closed(&state.redis, &format!("login:ip:{ip}"), state.cfg.login_limit_per_ip, 900).await?;
    let ident = verify_provider(&state, &body.provider, &body.id_token).await?;
    let provider_id = ident.sub.clone();
    let jwt_name = ident.name;
    let jwt_email = ident.email;
    let jwt_picture = ident.picture;

    // Look up existing link.
    let existing_user_id: Option<Uuid> = sqlx::query_scalar!(
        "SELECT user_id FROM user_oauth_providers WHERE provider = $1 AND provider_id = $2",
        body.provider,
        provider_id
    )
    .fetch_optional(&state.pool)
    .await
    .map_err(AppError::Db)?;

    let user_id = if let Some(uid) = existing_user_id {
        // A deleted or purged account must not sign back in (same rule as login).
        let live: Option<bool> = sqlx::query_scalar("SELECT deleted_at IS NULL FROM users WHERE id = $1")
            .bind(uid)
            .fetch_optional(&state.pool)
            .await
            .map_err(AppError::Db)?;
        if live != Some(true) {
            return Err(AppError::Unauthorized);
        }
        uid
    } else {
        crate::ratelimit::check_closed(&state.redis, &format!("register:ip:{ip}"), state.cfg.register_limit_per_hour, 3600).await?;
        // Create a new user inside a transaction so both INSERTs are atomic.
        // Prefer the name from the JWT, then the body field, then "Player".
        let raw_nickname = jwt_name
            .as_deref()
            .or(body.nickname.as_deref())
            .unwrap_or("Player");
        // Replace spaces with underscores so the username is a single word.
        let raw_nickname = if super::is_reserved_username(raw_nickname) { "Player" } else { raw_nickname };
        let base_nickname = raw_nickname.replace(' ', "_");

        let nickname = {
            let taken: bool = sqlx::query_scalar!(
                "SELECT EXISTS(SELECT 1 FROM users WHERE username = $1)",
                base_nickname
            )
            .fetch_one(&state.pool)
            .await
            .map_err(AppError::Db)?
            .unwrap_or(false);

            if taken {
                format!("{}_{}", base_nickname, &Uuid::new_v4().to_string()[..6])
            } else {
                base_nickname.to_string()
            }
        };

        // Prefer: body.avatar_url → JWT picture → None
        let avatar = body.avatar_url.as_deref().or(jwt_picture.as_deref());
        // Prefer: JWT email (real address) → synthetic address
        let email = jwt_email
            .unwrap_or_else(|| format!("{}@oauth.local", Uuid::new_v4()));

        let mut tx = state.pool.begin().await.map_err(AppError::Db)?;

        let uid: Uuid = sqlx::query_scalar!(
            "INSERT INTO users (username, email, password_hash, avatar_url)
             VALUES ($1, $2, '', $3) RETURNING id",
            nickname,
            email,
            avatar,
        )
        .fetch_one(&mut *tx)
        .await
        .map_err(|e| match &e {
            // A taken email is a refusal, never a link to that account (AD62 c).
            sqlx::Error::Database(db) if db.constraint() == Some("users_email_key") => {
                AppError::Conflict("EMAIL_TAKEN".into())
            }
            _ => AppError::Db(e),
        })?;

        sqlx::query!(
            "INSERT INTO user_oauth_providers (user_id, provider, provider_id)
             VALUES ($1, $2, $3)",
            uid,
            body.provider,
            provider_id
        )
        .execute(&mut *tx)
        .await
        .map_err(AppError::Db)?;

        tx.commit().await.map_err(AppError::Db)?;
        uid
    };

    crate::auth::gate(&state.pool, user_id).await?;
    let tokens = issue_tokens(&state, user_id).await?;
    let user = build_user_payload(&state.pool, user_id).await?;
    Ok(Json(json!({ "data": { "tokens": tokens, "user": user }, "error": null })))
}

/// `POST /auth/link-provider` — links an OAuth provider to the authenticated user.
pub async fn link_provider(
    State(state): State<AppState>,
    AuthUser(user_id): AuthUser,
    Json(body): Json<LinkProviderBody>,
) -> Result<Json<Value>, AppError> {
    let ident = verify_provider(&state, &body.provider, &body.id_token).await?;

    let inserted = sqlx::query(
        "INSERT INTO user_oauth_providers (user_id, provider, provider_id)
         VALUES ($1, $2, $3) ON CONFLICT DO NOTHING",
    )
    .bind(user_id)
    .bind(&body.provider)
    .bind(&ident.sub)
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?
    .rows_affected();
    if inserted == 0 {
        // Already stored: fine when it is this player's own link, a refusal when it is someone else's.
        let owner: Option<Uuid> = sqlx::query_scalar(
            "SELECT user_id FROM user_oauth_providers WHERE provider = $1 AND provider_id = $2",
        )
        .bind(&body.provider)
        .bind(&ident.sub)
        .fetch_optional(&state.pool)
        .await
        .map_err(AppError::Db)?;
        if owner != Some(user_id) {
            return Err(AppError::Conflict("PROVIDER_ALREADY_LINKED".into()));
        }
    }

    let payload = build_user_payload(&state.pool, user_id).await?;
    Ok(Json(json!({ "data": payload, "error": null })))
}

/// `DELETE /auth/unlink-provider` — removes an OAuth provider link.
pub async fn unlink_provider(
    State(state): State<AppState>,
    AuthUser(user_id): AuthUser,
    Json(body): Json<LinkProviderBody>,
) -> Result<Json<Value>, AppError> {
    // A Google-only account (no password) must keep its only way in.
    let hash: Option<String> = sqlx::query_scalar("SELECT password_hash FROM users WHERE id = $1")
        .bind(user_id)
        .fetch_optional(&state.pool)
        .await
        .map_err(AppError::Db)?;
    if hash.as_deref() == Some("") {
        let others: i64 = sqlx::query_scalar(
            "SELECT COUNT(*) FROM user_oauth_providers WHERE user_id = $1 AND provider <> $2",
        )
        .bind(user_id)
        .bind(&body.provider)
        .fetch_one(&state.pool)
        .await
        .map_err(AppError::Db)?;
        if others == 0 {
            return Err(AppError::Conflict("LAST_SIGN_IN_METHOD".into()));
        }
    }
    sqlx::query!(
        "DELETE FROM user_oauth_providers WHERE user_id = $1 AND provider = $2",
        user_id,
        body.provider
    )
    .execute(&state.pool)
    .await
    .map_err(AppError::Db)?;

    let payload = build_user_payload(&state.pool, user_id).await?;
    Ok(Json(json!({ "data": payload, "error": null })))
}
