mod helpers;

use serde_json::{json, Value};
use sqlx::Row;

// ── register_creates_user_in_db ───────────────────────────────────────────────

#[tokio::test]
async fn register_creates_user_in_db() {
    let app = helpers::TestApp::spawn().await;

    let suffix = uuid::Uuid::new_v4().to_string()[..8].to_string();
    let username = format!("regtest_{suffix}");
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
        .unwrap();

    assert_eq!(res.status().as_u16(), 200);

    let body: Value = res.json().await.unwrap();
    assert!(body["error"].is_null(), "error should be null on success");
    assert!(
        body["data"]["tokens"]["access_token"].is_string(),
        "data.tokens.access_token should be a string"
    );
    assert!(
        body["data"]["tokens"]["refresh_token"].is_string(),
        "data.tokens.refresh_token should be a string"
    );

    // Verify the row was written to the database.
    let row = sqlx::query("SELECT username, email, password_hash FROM users WHERE email = $1")
        .bind(&email)
        .fetch_one(&app.db)
        .await
        .expect("user row not found after register");

    let db_username: String = row.try_get("username").unwrap();
    let db_email: String = row.try_get("email").unwrap();
    let db_hash: String = row.try_get("password_hash").unwrap();

    assert_eq!(db_username, username);
    assert_eq!(db_email, email);
    // Password must NOT be stored in plain text.
    assert_ne!(db_hash, "Password123!", "password stored as plain text!");
    // bcrypt hashes start with "$2"
    assert!(db_hash.starts_with("$2"), "expected bcrypt hash, got: {db_hash}");
}

// ── login_returns_valid_jwt ───────────────────────────────────────────────────

#[tokio::test]
async fn login_returns_valid_jwt() {
    let app = helpers::TestApp::spawn().await;
    let (user_id, _) = helpers::register_user(&app, "logintest").await;

    // Derive the email that register_user created (format: name_XXXXXXXX@test.example).
    // Re-register with a known email instead.
    let suffix = uuid::Uuid::new_v4().to_string()[..8].to_string();
    let email = format!("logintest2_{suffix}@test.example");
    app.http
        .post(format!("{}/auth/register", app.address))
        .json(&json!({
            "username": format!("logintest2_{suffix}"),
            "email": email,
            "password": "Password123!"
        }))
        .send()
        .await
        .unwrap();

    let res = app
        .http
        .post(format!("{}/auth/login", app.address))
        .json(&json!({ "email": email, "password": "Password123!" }))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 200);
    let body: Value = res.json().await.unwrap();
    let token = body["data"]["tokens"]["access_token"].as_str().unwrap();

    // Validate the JWT: decode it and check exp and sub.
    use jsonwebtoken::{decode, Algorithm, DecodingKey, Validation};
    use server::auth::jwt::Claims;
    let data = decode::<Claims>(
        token,
        &DecodingKey::from_secret(helpers::TEST_JWT_SECRET.as_bytes()),
        &Validation::new(Algorithm::HS256),
    )
    .expect("JWT decode failed");

    assert!(data.claims.exp > 0, "exp should be set");
    // Look up the user in DB to verify the sub matches.
    let row = sqlx::query("SELECT id FROM users WHERE email = $1")
        .bind(&email)
        .fetch_one(&app.db)
        .await
        .unwrap();
    let db_id: uuid::Uuid = row.try_get("id").unwrap();
    assert_eq!(data.claims.sub, db_id, "JWT sub should equal user's DB id");
    let _ = user_id; // suppress unused warning
}

// ── login_wrong_password_returns_401 ─────────────────────────────────────────

#[tokio::test]
async fn login_wrong_password_returns_401() {
    let app = helpers::TestApp::spawn().await;

    let suffix = uuid::Uuid::new_v4().to_string()[..8].to_string();
    let email = format!("wrongpw_{suffix}@test.example");
    app.http
        .post(format!("{}/auth/register", app.address))
        .json(&json!({
            "username": format!("wrongpw_{suffix}"),
            "email": email,
            "password": "CorrectPassword!"
        }))
        .send()
        .await
        .unwrap();

    let res = app
        .http
        .post(format!("{}/auth/login", app.address))
        .json(&json!({ "email": email, "password": "WrongPassword!" }))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 401);
    let body: Value = res.json().await.unwrap();
    assert!(body["data"].is_null());
    // Server returns "UNAUTHORIZED" — update when server uses "INVALID_CREDENTIALS".
    assert_eq!(body["error"]["code"].as_str().unwrap(), "UNAUTHORIZED");
}

// ── protected_route_requires_auth ─────────────────────────────────────────────
// NOTE: /api/users/:id is not yet auth-protected (Phase 3).
// This test verifies the WebSocket endpoint rejects connections with
// a bogus token, which exercises the same JWT verification path.

#[tokio::test]
async fn protected_route_requires_valid_token() {
    let app = helpers::TestApp::spawn().await;
    let room_id = uuid::Uuid::new_v4();

    let res = reqwest::get(
        format!("{}/ws?token=not_a_valid_jwt&room_id={room_id}", app.address)
    )
    .await
    .unwrap();

    assert_eq!(
        res.status().as_u16(),
        401,
        "WebSocket endpoint should reject invalid JWT with 401"
    );
}

// ── expired_token_returns_401 ─────────────────────────────────────────────────

#[tokio::test]
async fn expired_token_returns_401() {
    let app = helpers::TestApp::spawn().await;
    let room_id = uuid::Uuid::new_v4();
    let expired = helpers::make_expired_token();

    let res = reqwest::get(
        format!("{}/ws?token={expired}&room_id={room_id}", app.address)
    )
    .await
    .unwrap();

    assert_eq!(res.status().as_u16(), 401, "expired token should return 401");
}

// ── refresh_token_issues_new_jwt ──────────────────────────────────────────────

#[tokio::test]
async fn refresh_token_issues_new_jwt() {
    let app = helpers::TestApp::spawn().await;

    let suffix = uuid::Uuid::new_v4().to_string()[..8].to_string();
    let email = format!("refresh_{suffix}@test.example");
    let reg = app
        .http
        .post(format!("{}/auth/register", app.address))
        .json(&json!({
            "username": format!("refresh_{suffix}"),
            "email": email,
            "password": "Password123!"
        }))
        .send()
        .await
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();

    let original_token = reg["data"]["tokens"]["access_token"].as_str().unwrap().to_string();
    let refresh_token = reg["data"]["tokens"]["refresh_token"].as_str().unwrap().to_string();

    // Small delay so the new JWT has a different iat/exp if the server
    // includes sub-second precision — mostly for safety.
    tokio::time::sleep(std::time::Duration::from_millis(100)).await;

    let res = app
        .http
        .post(format!("{}/auth/refresh", app.address))
        .json(&json!({ "refresh_token": refresh_token }))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 200);
    let body: Value = res.json().await.unwrap();
    let new_token = body["data"]["access_token"].as_str()
        .or_else(|| body["data"]["tokens"]["access_token"].as_str())
        .unwrap().to_string();

    assert_ne!(new_token, original_token, "new token should differ from original");

    // Validate the new token is a well-formed JWT.
    use jsonwebtoken::{decode, Algorithm, DecodingKey, Validation};
    use server::auth::jwt::Claims;
    decode::<Claims>(
        &new_token,
        &DecodingKey::from_secret(helpers::TEST_JWT_SECRET.as_bytes()),
        &Validation::new(Algorithm::HS256),
    )
    .expect("new JWT should be valid");
}

// ── refresh_token_cannot_be_reused ────────────────────────────────────────────

#[tokio::test]
async fn refresh_token_cannot_be_reused() {
    let app = helpers::TestApp::spawn().await;

    let suffix = uuid::Uuid::new_v4().to_string()[..8].to_string();
    let email = format!("reuse_{suffix}@test.example");
    let reg = app
        .http
        .post(format!("{}/auth/register", app.address))
        .json(&json!({
            "username": format!("reuse_{suffix}"),
            "email": email,
            "password": "Password123!"
        }))
        .send()
        .await
        .unwrap()
        .json::<Value>()
        .await
        .unwrap();

    let refresh_token = reg["data"]["tokens"]["refresh_token"].as_str().unwrap().to_string();

    // First use — should succeed.
    let first = app
        .http
        .post(format!("{}/auth/refresh", app.address))
        .json(&json!({ "refresh_token": refresh_token }))
        .send()
        .await
        .unwrap();
    assert_eq!(first.status().as_u16(), 200, "first refresh should succeed");

    // Second use of the SAME token — must fail (token rotation).
    let second = app
        .http
        .post(format!("{}/auth/refresh", app.address))
        .json(&json!({ "refresh_token": refresh_token }))
        .send()
        .await
        .unwrap();
    assert_eq!(second.status().as_u16(), 401, "reused refresh token should return 401");
}
