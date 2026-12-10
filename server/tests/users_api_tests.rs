mod helpers;

use helpers::{register_user, TestApp};
use serde_json::{json, Value};
use uuid::Uuid;


// ── 1. GET /api/users/:id returns a public profile ────────────────────────────

#[tokio::test]
async fn get_user_returns_public_profile() {
    let app = TestApp::spawn().await;
    let (user_id, _token) = register_user(&app, "get_profile").await;

    let res = app
        .http
        .get(format!("{}/api/users/{}", app.address, user_id))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 200);

    let body: Value = res.json().await.unwrap();

    // Envelope shape
    assert!(body["error"].is_null(), "error should be null: {:?}", body);
    let data = &body["data"];

    // Required fields present
    assert_eq!(data["id"].as_str().unwrap(), user_id);
    assert!(data["username"].is_string(), "username should be a string");
    assert!(data["xp"].is_number(), "xp should be a number");
    assert!(data["level"].is_number(), "level should be a number");
    assert!(data["coins"].is_number(), "coins should be a number");
    assert!(data["avatar_config"].is_object(), "avatar_config should be an object");

    // Sensitive field must NOT be present
    assert!(
        data.get("password_hash").is_none(),
        "password_hash must not appear in the public profile"
    );
}

// ── 2. GET /api/users/<unknown-uuid> returns 404 ─────────────────────────────

#[tokio::test]
async fn get_unknown_user_returns_404() {
    let app = TestApp::spawn().await;
    let random_id = Uuid::new_v4();

    let res = app
        .http
        .get(format!("{}/api/users/{}", app.address, random_id))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 404);
}

// ── 3. PATCH /api/users/:id updates username ──────────────────────────────────

#[tokio::test]
async fn patch_user_updates_username() {
    let app = TestApp::spawn().await;
    let (user_id, token) = register_user(&app, "patch_username").await;

    // Generate a unique new username so parallel tests don't collide.
    let new_username = format!("new_name_{}", &Uuid::new_v4().to_string()[..8]);

    let res = app
        .http
        .patch(format!("{}/api/users/{}", app.address, user_id))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "username": new_username }))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 200);

    let body: Value = res.json().await.unwrap();
    assert!(body["error"].is_null(), "error should be null: {:?}", body);
    assert_eq!(
        body["data"]["username"].as_str().unwrap(),
        new_username,
        "returned username should match the patched value"
    );
}

// ── 4. PATCH /api/users/:id updates avatar_config ────────────────────────────

#[tokio::test]
async fn patch_user_updates_avatar_config() {
    let app = TestApp::spawn().await;
    let (user_id, token) = register_user(&app, "patch_avatar").await;

    let res = app
        .http
        .patch(format!("{}/api/users/{}", app.address, user_id))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "avatar_config": { "color": "#ff0000" } }))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 200);

    let body: Value = res.json().await.unwrap();
    assert!(body["error"].is_null(), "error should be null: {:?}", body);
    assert_eq!(
        body["data"]["avatar_config"]["color"].as_str().unwrap(),
        "#ff0000",
        "avatar_config.color should reflect the patched value"
    );
}

// ── 5. PATCH without Authorization header returns 401 ────────────────────────

#[tokio::test]
async fn patch_user_requires_auth() {
    let app = TestApp::spawn().await;
    let (user_id, _token) = register_user(&app, "patch_no_auth").await;

    let res = app
        .http
        .patch(format!("{}/api/users/{}", app.address, user_id))
        // No Authorization header
        .json(&json!({ "username": "should_not_matter" }))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 401);
}

// ── 6. User A cannot PATCH user B's profile ───────────────────────────────────

#[tokio::test]
async fn patch_user_cannot_update_other_profile() {
    let app = TestApp::spawn().await;
    let (_user_a_id, token_a) = register_user(&app, "patch_other_a").await;
    let (user_b_id, _token_b) = register_user(&app, "patch_other_b").await;

    // User A tries to PATCH user B's profile using user A's token
    let res = app
        .http
        .patch(format!("{}/api/users/{}", app.address, user_b_id))
        .header("Authorization", format!("Bearer {}", token_a))
        .json(&json!({ "username": "hacked_username" }))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 401);
}

// ── 7. Duplicate username on PATCH returns 400 ───────────────────────────────

#[tokio::test]
async fn patch_user_duplicate_username_returns_400() {
    let app = TestApp::spawn().await;
    let (user_a_id, token_a) = register_user(&app, "dup_user_a").await;
    let (_user_b_id, _token_b) = register_user(&app, "dup_user_b").await;

    // First, discover what username user B was registered with by looking up the
    // DB row (register_user uses a suffix, so we can't guess it).  We fetch
    // user B's profile via the API instead.
    let profile_res = app
        .http
        .get(format!("{}/api/users/{}", app.address, _user_b_id))
        .send()
        .await
        .unwrap();
    assert_eq!(profile_res.status().as_u16(), 200);
    let profile_body: Value = profile_res.json().await.unwrap();
    let user_b_username = profile_body["data"]["username"]
        .as_str()
        .expect("user B profile must have a username")
        .to_string();

    // User A tries to PATCH its own username to user B's existing username
    let res = app
        .http
        .patch(format!("{}/api/users/{}", app.address, user_a_id))
        .header("Authorization", format!("Bearer {}", token_a))
        .json(&json!({ "username": user_b_username }))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 400);
}

// ── 8. GET /api/leaderboard returns an array ──────────────────────────────────

#[tokio::test]
async fn leaderboard_returns_array() {
    let app = TestApp::spawn().await;

    let res = app
        .http
        .get(format!("{}/api/leaderboard", app.address))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 200);

    let body: Value = res.json().await.unwrap();
    assert!(body["error"].is_null(), "error should be null: {:?}", body);

    let data = body["data"].as_array().expect("data should be an array");

    // If there are any entries, validate each entry's shape.
    for entry in data {
        assert!(entry["rank"].is_number(), "rank should be a number: {:?}", entry);
        assert!(entry["id"].is_string(), "id should be a string: {:?}", entry);
        assert!(entry["username"].is_string(), "username should be a string: {:?}", entry);
        assert!(entry["xp"].is_number(), "xp should be a number: {:?}", entry);
        assert!(entry["level"].is_number(), "level should be a number: {:?}", entry);
        assert!(entry["avatar_config"].is_object(), "avatar_config should be an object: {:?}", entry);
    }
}

// ── 9. GET /api/leaderboard?limit=1 returns at most 1 entry ──────────────────

#[tokio::test]
async fn leaderboard_respects_limit() {
    let app = TestApp::spawn().await;

    let res = app
        .http
        .get(format!("{}/api/leaderboard?limit=1", app.address))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 200);

    let body: Value = res.json().await.unwrap();
    assert!(body["error"].is_null(), "error should be null: {:?}", body);

    let data = body["data"].as_array().expect("data should be an array");
    assert!(
        data.len() <= 1,
        "leaderboard with limit=1 should return at most 1 entry, got {}",
        data.len()
    );
}

// ── 10. New user starts with default xp=0, level=1, coins=500 ────────────────

#[tokio::test]
async fn new_user_starts_with_default_xp_and_coins() {
    let app = TestApp::spawn().await;
    let (user_id, _token) = register_user(&app, "defaults_check").await;

    let res = app
        .http
        .get(format!("{}/api/users/{}", app.address, user_id))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 200);

    let body: Value = res.json().await.unwrap();
    assert!(body["error"].is_null(), "error should be null: {:?}", body);

    let data = &body["data"];

    assert_eq!(
        data["xp"].as_i64().unwrap(),
        0,
        "new user xp should be 0"
    );
    assert_eq!(
        data["level"].as_i64().unwrap(),
        1,
        "new user level should be 1"
    );
    assert_eq!(
        data["coins"].as_i64().unwrap(),
        500,
        "new user coins should be 500"
    );
}

// ── D44: sim_* test accounts never appear on the leaderboard ──────────────────

#[tokio::test]
async fn leaderboard_excludes_sim_accounts() {
    let app = TestApp::spawn().await;
    let (sim_id, _) = register_user(&app, "sim_zed").await;
    let (real_id, _) = register_user(&app, "simple").await;
    for id in [&sim_id, &real_id] {
        sqlx::query("UPDATE users SET xp = 2000000000 WHERE id = $1::uuid")
            .bind(id)
            .execute(&app.db)
            .await
            .expect("xp");
    }
    let body: Value = app.http.get(format!("{}/api/leaderboard?limit=200", app.address)).send().await.unwrap().json().await.unwrap();
    let ids: Vec<&str> = body["data"].as_array().expect("array").iter().filter_map(|e| e["id"].as_str()).collect();
    let sim_listed = ids.contains(&sim_id.as_str());
    let real_listed = ids.contains(&real_id.as_str());
    // Remove this run's 2,000,000,000 XP users before asserting, so a failure leaves nothing behind.
    for id in [&sim_id, &real_id] {
        sqlx::query("DELETE FROM users WHERE id = $1::uuid").bind(id).execute(&app.db).await.expect("cleanup");
    }
    assert!(!sim_listed, "sim_ account on the leaderboard");
    assert!(real_listed, "ordinary account missing (the filter is too wide)");
}
