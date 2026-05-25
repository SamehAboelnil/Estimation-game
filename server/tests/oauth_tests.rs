/// Integration tests for OAuth sign-in / sign-up (`POST /auth/oauth`).
///
/// These hit a real PostgreSQL DB via `TestApp::spawn()`.
/// Each test uses a unique `id_token` so runs are fully isolated.
mod helpers;

use serde_json::{json, Value};
use sqlx::Row;
use uuid::Uuid;

// ── helpers ───────────────────────────────────────────────────────────────────

/// Call `POST /auth/oauth` and return (status, body).
async fn oauth_login(
    app: &helpers::TestApp,
    provider: &str,
    id_token: &str,
    nickname: Option<&str>,
) -> (u16, Value) {
    let mut payload = json!({ "provider": provider, "id_token": id_token });
    if let Some(n) = nickname {
        payload["nickname"] = json!(n);
    }
    let res = app
        .http
        .post(format!("{}/auth/oauth", app.address))
        .json(&payload)
        .send()
        .await
        .expect("request failed");
    let status = res.status().as_u16();
    let body: Value = res.json().await.expect("response not JSON");
    (status, body)
}

// ── 1. Google OAuth creates a new user ────────────────────────────────────────

#[tokio::test]
async fn oauth_google_creates_user_and_returns_tokens() {
    let app = helpers::TestApp::spawn().await;
    let suffix = &Uuid::new_v4().to_string()[..8];
    let id_token = format!("google-test-{suffix}");
    let nickname = format!("GoogleUser_{suffix}");

    let (status, body) = oauth_login(&app, "google", &id_token, Some(&nickname)).await;

    assert_eq!(status, 200, "body: {body}");
    assert!(body["error"].is_null(), "error should be null");
    assert!(body["data"]["tokens"]["access_token"].is_string(), "access_token missing");
    assert!(body["data"]["tokens"]["refresh_token"].is_string(), "refresh_token missing");
    assert!(body["data"]["user"]["id"].is_string(), "user.id missing");
    assert_eq!(body["data"]["user"]["username"].as_str().unwrap(), &nickname);
    // Provider should be listed in linked_providers.
    let providers = body["data"]["user"]["linked_providers"].as_array().unwrap();
    assert!(providers.iter().any(|p| p == "google"), "google not in linked_providers");
}

// ── 2. Apple OAuth creates a new user ─────────────────────────────────────────

#[tokio::test]
async fn oauth_apple_creates_user_and_returns_tokens() {
    let app = helpers::TestApp::spawn().await;
    let id_token = format!("apple-test-{}", Uuid::new_v4());

    let (status, body) = oauth_login(&app, "apple", &id_token, Some("AppleUser")).await;

    assert_eq!(status, 200, "body: {body}");
    assert!(body["error"].is_null());
    let providers = body["data"]["user"]["linked_providers"].as_array().unwrap();
    assert!(providers.iter().any(|p| p == "apple"), "apple not in linked_providers");
}

// ── 3. OAuth creates a DB row in users and user_oauth_providers ───────────────

#[tokio::test]
async fn oauth_user_written_to_db() {
    let app = helpers::TestApp::spawn().await;
    let suffix = &Uuid::new_v4().to_string()[..8];
    let id_token = format!("db-check-{suffix}");
    let nickname = format!("DbCheckUser_{suffix}");

    let (_, body) = oauth_login(&app, "google", &id_token, Some(&nickname)).await;
    let user_id = body["data"]["user"]["id"].as_str().unwrap();

    // Verify users table row exists.
    let user_row = sqlx::query("SELECT username FROM users WHERE id = $1")
        .bind(uuid::Uuid::parse_str(user_id).unwrap())
        .fetch_one(&app.db)
        .await
        .expect("user row not found in DB");
    let db_username: String = user_row.try_get("username").unwrap();
    assert_eq!(db_username, nickname);

    // Verify user_oauth_providers row exists.
    let link_row = sqlx::query(
        "SELECT provider_id FROM user_oauth_providers WHERE user_id = $1 AND provider = 'google'",
    )
    .bind(uuid::Uuid::parse_str(user_id).unwrap())
    .fetch_one(&app.db)
    .await
    .expect("oauth_providers row not found in DB");
    let db_provider_id: String = link_row.try_get("provider_id").unwrap();
    assert_eq!(db_provider_id, id_token);
}

// ── 4. Second call with same id_token returns the same user (idempotent) ──────

#[tokio::test]
async fn oauth_same_id_token_returns_existing_user() {
    let app = helpers::TestApp::spawn().await;
    let id_token = format!("idempotent-{}", Uuid::new_v4());

    let (_, first) = oauth_login(&app, "google", &id_token, Some("SameUser")).await;
    let (status, second) = oauth_login(&app, "google", &id_token, Some("SameUser")).await;

    assert_eq!(status, 200);
    // Both calls must return the same user_id.
    assert_eq!(
        first["data"]["user"]["id"],
        second["data"]["user"]["id"],
        "second call should return same user"
    );
    // Only one user row should exist for this id_token.
    let count: i64 = sqlx::query_scalar(
        "SELECT COUNT(*) FROM user_oauth_providers WHERE provider = 'google' AND provider_id = $1",
    )
    .bind(&id_token)
    .fetch_one(&app.db)
    .await
    .unwrap();
    assert_eq!(count, 1, "expected exactly one oauth_providers row");
}

// ── 5. Nickname collision gets a unique suffix, not a 500 ────────────────────

#[tokio::test]
async fn oauth_duplicate_nickname_gets_unique_suffix() {
    let app = helpers::TestApp::spawn().await;
    let suffix = &Uuid::new_v4().to_string()[..8];
    let shared_name = format!("DupUser_{suffix}");

    // First user takes the nickname.
    let (s1, b1) = oauth_login(&app, "google", &format!("dup-1-{suffix}"), Some(&shared_name)).await;
    assert_eq!(s1, 200, "first oauth failed: {b1}");

    // Second user requests the same nickname — must not get a 500.
    let (s2, b2) = oauth_login(&app, "google", &format!("dup-2-{suffix}"), Some(&shared_name)).await;
    assert_eq!(s2, 200, "second oauth with duplicate nickname failed: {b2}");

    let name1 = b1["data"]["user"]["username"].as_str().unwrap();
    let name2 = b2["data"]["user"]["username"].as_str().unwrap();
    // The second username must differ from the first (suffix appended).
    assert_ne!(name1, name2, "duplicate nickname should be disambiguated");
}

// ── 6. Invalid provider returns 400 ──────────────────────────────────────────

#[tokio::test]
async fn oauth_invalid_provider_returns_400() {
    let app = helpers::TestApp::spawn().await;

    let (status, body) = oauth_login(&app, "facebook", "some-fb-token", Some("FBUser")).await;

    assert_eq!(status, 400, "body: {body}");
    assert!(body["data"].is_null());
    assert!(body["error"]["code"].is_string());
}

// ── 7. OAuth without nickname falls back to "Player" ─────────────────────────

#[tokio::test]
async fn oauth_without_nickname_defaults_to_player() {
    let app = helpers::TestApp::spawn().await;
    let id_token = format!("no-nickname-{}", Uuid::new_v4());

    let (status, body) = oauth_login(&app, "google", &id_token, None).await;

    assert_eq!(status, 200, "body: {body}");
    let username = body["data"]["user"]["username"].as_str().unwrap();
    assert!(
        username.starts_with("Player"),
        "expected username starting with 'Player', got '{username}'"
    );
}

// ── 8. OAuth access token is a valid JWT ──────────────────────────────────────

#[tokio::test]
async fn oauth_access_token_is_valid_jwt() {
    let app = helpers::TestApp::spawn().await;
    let id_token = format!("jwt-check-{}", Uuid::new_v4());

    let (_, body) = oauth_login(&app, "apple", &id_token, Some("JwtUser")).await;
    let token = body["data"]["tokens"]["access_token"].as_str().unwrap();

    use jsonwebtoken::{decode, Algorithm, DecodingKey, Validation};
    use server::auth::jwt::Claims;
    let data = decode::<Claims>(
        token,
        &DecodingKey::from_secret(helpers::TEST_JWT_SECRET.as_bytes()),
        &Validation::new(Algorithm::HS256),
    )
    .expect("JWT decode failed");
    assert!(data.claims.exp > 0, "exp must be set");

    // Verify JWT sub matches the returned user id.
    let user_id = uuid::Uuid::parse_str(body["data"]["user"]["id"].as_str().unwrap()).unwrap();
    assert_eq!(data.claims.sub, user_id, "JWT sub must equal user id");
}

// ── 9. OAuth refresh token can be exchanged for a new access token ────────────

#[tokio::test]
async fn oauth_refresh_token_works() {
    let app = helpers::TestApp::spawn().await;
    let id_token = format!("refresh-check-{}", Uuid::new_v4());

    let (_, body) = oauth_login(&app, "google", &id_token, Some("RefreshUser")).await;
    let refresh_token = body["data"]["tokens"]["refresh_token"].as_str().unwrap();

    let res = app
        .http
        .post(format!("{}/auth/refresh", app.address))
        .json(&json!({ "refresh_token": refresh_token }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), 200);
    let refresh_body: Value = res.json().await.unwrap();
    assert!(
        refresh_body["data"]["access_token"].is_string()
            || refresh_body["data"]["tokens"]["access_token"].is_string(),
        "refresh should return a new access token"
    );
}

// ── 10. OAuth response shape matches auth response contract ───────────────────

#[tokio::test]
async fn oauth_response_shape() {
    let app = helpers::TestApp::spawn().await;
    let id_token = format!("shape-check-{}", Uuid::new_v4());

    let (status, body) = oauth_login(&app, "google", &id_token, Some("ShapeUser")).await;
    assert_eq!(status, 200);

    // Envelope
    assert!(body["error"].is_null());
    assert!(body["data"].is_object());

    // Tokens
    assert!(body["data"]["tokens"]["access_token"].is_string());
    assert!(body["data"]["tokens"]["refresh_token"].is_string());

    // User object fields
    let user = &body["data"]["user"];
    assert!(user["id"].is_string());
    assert!(user["username"].is_string());
    assert!(user["email"].is_string());
    assert!(user["level"].is_number());
    assert!(user["xp"].is_number());
    assert!(user["coins"].is_number());
    assert!(user["linked_providers"].is_array());

    // Security: password_hash must not appear
    let raw = serde_json::to_string(&body).unwrap();
    assert!(!raw.contains("password_hash"), "password_hash must not appear in response");
}
