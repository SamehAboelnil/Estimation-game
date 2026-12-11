/// Integration tests for OAuth sign-in / sign-up (`POST /auth/oauth`).
///
/// These hit a real PostgreSQL DB via `TestApp::spawn()`.
/// Each test uses a unique `id_token` so runs are fully isolated.
mod helpers;

use serde_json::{json, Value};
use sqlx::Row;
use uuid::Uuid;

/// A valid signed Google token for `sub`.
fn google(sub: &str) -> String {
    helpers::GoogleToken::valid(sub).sign()
}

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
    let id_token = google(&format!("google-test-{suffix}"));
    let nickname = format!("GoogleUser_{suffix}");

    let (status, body) = oauth_login(&app, "google", &id_token, Some(&nickname)).await;

    assert_eq!(status, 200, "body: {body}");
    assert!(body["error"].is_null(), "error should be null");
    assert!(body["data"]["tokens"]["access_token"].is_string(), "access_token missing");
    assert!(body["data"]["tokens"]["refresh_token"].is_string(), "refresh_token missing");
    assert_eq!(body["data"]["user"]["username"].as_str().unwrap(), &nickname);
    let providers = body["data"]["user"]["linked_providers"].as_array().unwrap();
    assert!(providers.iter().any(|p| p == "google"), "google not in linked_providers");
}

// ── 2. Apple is refused until it is set up ────────────────────────────────────

#[tokio::test]
async fn oauth_apple_is_refused() {
    let app = helpers::TestApp::spawn().await;
    let (status, body) = oauth_login(&app, "apple", &google("apple-sub"), Some("AppleUser")).await;
    assert_eq!(status, 400, "body: {body}");
    assert_eq!(body["error"]["code"], "PROVIDER_UNAVAILABLE");
}

// ── 3. OAuth creates a DB row in users and user_oauth_providers ───────────────

#[tokio::test]
async fn oauth_user_written_to_db() {
    let app = helpers::TestApp::spawn().await;
    let suffix = &Uuid::new_v4().to_string()[..8];
    let sub = format!("db-check-{suffix}");
    let id_token = google(&sub);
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
    assert_eq!(db_provider_id, sub);
}

// ── 4. Second call with same id_token returns the same user (idempotent) ──────

#[tokio::test]
async fn oauth_same_id_token_returns_existing_user() {
    let app = helpers::TestApp::spawn().await;
    let sub = format!("idempotent-{}", Uuid::new_v4());
    let id_token = google(&sub);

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
    .bind(&sub)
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
    let (s1, b1) = oauth_login(&app, "google", &google(&format!("dup-1-{suffix}")), Some(&shared_name)).await;
    assert_eq!(s1, 200, "first oauth failed: {b1}");

    // Second user requests the same nickname — must not get a 500.
    let (s2, b2) = oauth_login(&app, "google", &google(&format!("dup-2-{suffix}")), Some(&shared_name)).await;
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
    let id_token = google(&format!("no-nickname-{}", Uuid::new_v4()));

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
    let id_token = google(&format!("jwt-check-{}", Uuid::new_v4()));

    let (_, body) = oauth_login(&app, "google", &id_token, Some("JwtUser")).await;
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
    let id_token = google(&format!("refresh-check-{}", Uuid::new_v4()));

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
    let id_token = google(&format!("shape-check-{}", Uuid::new_v4()));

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

// ── 11. Forged and bad tokens are refused (A1) ────────────────────────────────

#[tokio::test]
async fn oauth_refuses_forged_tokens() {
    use base64::Engine as _;
    let app = helpers::TestApp::spawn().await;
    let sub = format!("victim-{}", Uuid::new_v4());
    // Victim signs in properly first, so a forged token would hit an existing account.
    let (s, victim) = oauth_login(&app, "google", &google(&sub), Some("Victim")).await;
    assert_eq!(s, 200);
    let b64 = |s: &str| base64::engine::general_purpose::URL_SAFE_NO_PAD.encode(s);
    let unsigned = format!("{}.{}.", b64(r#"{"alg":"none"}"#), b64(&format!(r#"{{"sub":"{sub}"}}"#)));
    let bad_sig = {
        let t = google(&sub);
        let mut parts: Vec<&str> = t.split('.').collect();
        parts[2] = "AAAA";
        parts.join(".")
    };
    let mut wrong_aud = helpers::GoogleToken::valid(&sub);
    wrong_aud.aud = "someone-elses-app";
    let mut expired = helpers::GoogleToken::valid(&sub);
    expired.exp_offset_secs = -3600;
    let mut wrong_key = helpers::GoogleToken::valid(&sub);
    wrong_key.wrong_key = true;
    let cases = [
        sub.clone(), // raw sub as token (old fallback)
        unsigned,
        bad_sig,
        wrong_aud.sign(),
        expired.sign(),
        wrong_key.sign(),
    ];
    for t in cases {
        let (status, body) = oauth_login(&app, "google", &t, None).await;
        assert_eq!(status, 401, "token must be refused: {body}");
        assert!(body["data"].is_null());
    }
    // Still exactly one account for the victim.
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM user_oauth_providers WHERE provider='google' AND provider_id=$1")
        .bind(&sub).fetch_one(&app.db).await.unwrap();
    assert_eq!(n, 1);
    assert!(victim["data"]["user"]["id"].is_string());
}

// ── 12. Email is used only when Google marks it verified ──────────────────────

#[tokio::test]
async fn oauth_uses_email_only_when_verified() {
    let app = helpers::TestApp::spawn().await;
    let u = Uuid::new_v4().to_string();
    let sub_v = format!("ev-{u}");
    let mut t = helpers::GoogleToken::valid(&sub_v);
    let verified = format!("ok-{}@test.example", &u[..8]);
    t.email = Some(&verified);
    let (_, b) = oauth_login(&app, "google", &t.sign(), Some("EmailOk")).await;
    assert_eq!(b["data"]["user"]["email"], verified.as_str());

    let sub_u = format!("eu-{u}");
    let mut t = helpers::GoogleToken::valid(&sub_u);
    let unverified = format!("no-{}@test.example", &u[..8]);
    t.email = Some(&unverified);
    t.email_verified = false;
    let (_, b) = oauth_login(&app, "google", &t.sign(), Some("EmailNo")).await;
    assert!(b["data"]["user"]["email"].as_str().unwrap().ends_with("@oauth.local"));
}

// ── 13. No client id configured: Google is refused ───────────────────────────

#[tokio::test]
async fn oauth_without_client_id_is_refused() {
    use server::room::RoomTimings;
    let app = helpers::TestApp::spawn_tuned(RoomTimings::instant(), None, None, |c| c.google_client_id = None).await;
    let (status, body) = oauth_login(&app, "google", &google("x"), None).await;
    assert_eq!(status, 400, "body: {body}");
    assert_eq!(body["error"]["code"], "PROVIDER_UNAVAILABLE");
}

// ── 14. link-provider verifies and stores sub ─────────────────────────────────

#[tokio::test]
async fn link_provider_verifies_and_stores_sub() {
    let app = helpers::TestApp::spawn().await;
    let (user_id, token) = helpers::register_user(&app, "linker").await;
    let sub = format!("link-{}", Uuid::new_v4());
    let post = |t: String| {
        let (http, url, auth) = (app.http.clone(), format!("{}/auth/link-provider", app.address), token.clone());
        async move {
            http.post(url).bearer_auth(auth).json(&json!({"provider":"google","id_token":t})).send().await.unwrap()
        }
    };
    assert_eq!(post("raw-token".into()).await.status().as_u16(), 401);
    assert_eq!(post(google(&sub)).await.status().as_u16(), 200);
    let stored: String = sqlx::query_scalar("SELECT provider_id FROM user_oauth_providers WHERE user_id=$1 AND provider='google'")
        .bind(Uuid::parse_str(&user_id).unwrap()).fetch_one(&app.db).await.unwrap();
    assert_eq!(stored, sub);
}

// ── AD62 cases (#47, #48) ─────────────────────────────────────────────────────

fn verified(sub: &str, email: &str) -> String {
    let mut t = helpers::GoogleToken::valid(sub);
    t.email = Some(email);
    t.sign()
}

async fn count_users_with_email(app: &helpers::TestApp, email: &str) -> i64 {
    sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE email = $1").bind(email).fetch_one(&app.db).await.unwrap()
}

async fn user_email(app: &helpers::TestApp, user_id: &str) -> String {
    sqlx::query_scalar("SELECT email FROM users WHERE id = $1").bind(Uuid::parse_str(user_id).unwrap()).fetch_one(&app.db).await.unwrap()
}

#[tokio::test]
async fn new_google_account_with_a_taken_email_is_refused_not_linked_not_500() {
    let app = helpers::TestApp::spawn().await;
    let (uid, _) = helpers::register_user(&app, "owner").await;
    let email = user_email(&app, &uid).await;
    let sub = format!("taken-{}", Uuid::new_v4());
    let (status, body) = oauth_login(&app, "google", &verified(&sub, &email), None).await;
    assert_eq!(status, 409, "{body}");
    assert_eq!(body["error"]["code"], "EMAIL_TAKEN");
    assert_eq!(count_users_with_email(&app, &email).await, 1);
    let linked: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM user_oauth_providers WHERE provider_id = $1")
        .bind(&sub).fetch_one(&app.db).await.unwrap();
    assert_eq!(linked, 0, "no link was made");
}

#[tokio::test]
async fn google_only_account_password_login_is_401_not_500() {
    let app = helpers::TestApp::spawn().await;
    let email = format!("g-{}@test.example", Uuid::new_v4());
    let (s, _) = oauth_login(&app, "google", &verified(&format!("go-{}", Uuid::new_v4()), &email), None).await;
    assert_eq!(s, 200);
    for pw in ["", "anything"] {
        let res = app.http.post(format!("{}/auth/login", app.address))
            .json(&json!({"email": email, "password": pw})).send().await.unwrap();
        assert_eq!(res.status().as_u16(), 401);
    }
}

#[tokio::test]
async fn oauth_creating_accounts_uses_the_register_limit() {
    use server::room::RoomTimings;
    let app = helpers::TestApp::spawn_tuned(RoomTimings::instant(), None, None, |c| {
        c.trusted_ip_header = Some("x-test-ip".into());
        c.register_limit_per_hour = 1;
    }).await;
    let ip = Uuid::new_v4().to_string();
    let go = |sub: String| {
        let (http, url, ip) = (app.http.clone(), format!("{}/auth/oauth", app.address), ip.clone());
        async move {
            http.post(url).header("x-test-ip", ip)
                .json(&json!({"provider":"google","id_token":google(&sub)})).send().await.unwrap().status().as_u16()
        }
    };
    let a = format!("lim-a-{}", Uuid::new_v4());
    assert_eq!(go(a.clone()).await, 200);
    assert_eq!(go(format!("lim-b-{}", Uuid::new_v4())).await, 429);
    // Signing in again to an existing account is not a registration.
    assert_eq!(go(a).await, 200);
}

#[tokio::test]
async fn link_provider_refuses_an_account_linked_to_someone_else() {
    let app = helpers::TestApp::spawn().await;
    let sub = format!("shared-{}", Uuid::new_v4());
    let (s, _) = oauth_login(&app, "google", &google(&sub), Some("First")).await;
    assert_eq!(s, 200);
    let (_, token) = helpers::register_user(&app, "second").await;
    let res = app.http.post(format!("{}/auth/link-provider", app.address)).bearer_auth(&token)
        .json(&json!({"provider":"google","id_token":google(&sub)})).send().await.unwrap();
    assert_eq!(res.status().as_u16(), 409);
    let body: Value = res.json().await.unwrap();
    assert_eq!(body["error"]["code"], "PROVIDER_ALREADY_LINKED");
}

#[tokio::test]
async fn relinking_your_own_google_account_is_fine() {
    let app = helpers::TestApp::spawn().await;
    let (_, token) = helpers::register_user(&app, "relinker").await;
    let sub = format!("own-{}", Uuid::new_v4());
    for _ in 0..2 {
        let res = app.http.post(format!("{}/auth/link-provider", app.address)).bearer_auth(&token)
            .json(&json!({"provider":"google","id_token":google(&sub)})).send().await.unwrap();
        assert_eq!(res.status().as_u16(), 200);
    }
}

#[tokio::test]
async fn unlink_keeps_the_only_way_in_and_a_returning_google_login_is_refused_cleanly() {
    let app = helpers::TestApp::spawn().await;
    // Google-only: unlink is refused.
    let sub = format!("only-{}", Uuid::new_v4());
    let (_, b) = oauth_login(&app, "google", &google(&sub), Some("OnlyGoogle")).await;
    let token = b["data"]["tokens"]["access_token"].as_str().unwrap().to_string();
    let unlink = |t: String| {
        let (http, url) = (app.http.clone(), format!("{}/auth/unlink-provider", app.address));
        async move { http.delete(url).bearer_auth(t).json(&json!({"provider":"google","id_token":""})).send().await.unwrap() }
    };
    let res = unlink(token).await;
    assert_eq!(res.status().as_u16(), 409);
    assert_eq!(res.json::<Value>().await.unwrap()["error"]["code"], "LAST_SIGN_IN_METHOD");

    // Password account links, unlinks, then Google sign-in with its own email: no 500, no second user.
    let (uid, token) = helpers::register_user(&app, "unlinker").await;
    let email = user_email(&app, &uid).await;
    let sub = format!("back-{}", Uuid::new_v4());
    let res = app.http.post(format!("{}/auth/link-provider", app.address)).bearer_auth(&token)
        .json(&json!({"provider":"google","id_token":google(&sub)})).send().await.unwrap();
    assert_eq!(res.status().as_u16(), 200);
    assert_eq!(unlink(token).await.status().as_u16(), 200);
    let (status, body) = oauth_login(&app, "google", &verified(&sub, &email), None).await;
    assert_eq!(status, 409, "{body}");
    assert_eq!(body["error"]["code"], "EMAIL_TAKEN");
    assert_eq!(count_users_with_email(&app, &email).await, 1);
}

#[tokio::test]
async fn register_login_and_oauth_are_refused_when_redis_is_down() {
    use server::room::RoomTimings;
    let app = helpers::TestApp::spawn_tuned(RoomTimings::instant(), None, None, |c| {
        c.redis_url = "redis://127.0.0.1:1".into();
    }).await;
    let r = app.http.post(format!("{}/auth/register", app.address))
        .json(&json!({"username":"nr_x","email":"nr_x@test.example","password":"Password123!"})).send().await.unwrap();
    assert_eq!(r.status().as_u16(), 500);
    let l = app.http.post(format!("{}/auth/login", app.address))
        .json(&json!({"email":"nr_x@test.example","password":"Password123!"})).send().await.unwrap();
    assert_eq!(l.status().as_u16(), 500);
    let (s, _) = oauth_login(&app, "google", &google("down-sub"), None).await;
    assert_eq!(s, 500);
    let made: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM users WHERE email = 'nr_x@test.example'")
        .fetch_one(&app.db).await.unwrap();
    assert_eq!(made, 0, "refused before creating anything");
}

#[tokio::test]
async fn a_deleted_account_cannot_sign_back_in_with_google() {
    let app = helpers::TestApp::spawn().await;
    let sub = format!("del-{}", Uuid::new_v4());
    let (s, b) = oauth_login(&app, "google", &google(&sub), Some("Doomed")).await;
    assert_eq!(s, 200);
    let token = b["data"]["tokens"]["access_token"].as_str().unwrap();
    let refresh = b["data"]["tokens"]["refresh_token"].as_str().unwrap();
    let res = app.http.delete(format!("{}/auth/account", app.address)).bearer_auth(token)
        .json(&json!({"refresh_token": refresh})).send().await.unwrap();
    assert_eq!(res.status().as_u16(), 200);
    let (status, _) = oauth_login(&app, "google", &google(&sub), None).await;
    assert_eq!(status, 401);
}
