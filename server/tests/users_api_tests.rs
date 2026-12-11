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
    assert!(data.get("coins").is_none(), "the public profile must not carry the balance");
    let (face, color) = (data["avatar"]["face"].as_u64().unwrap(), data["avatar"]["color"].as_u64().unwrap());
    assert!(face < 24 && color < 12, "the computed default is in range");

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

// ── 4. PATCH /api/users/:id avatar rules (PLAY2 P2.2) ────────────────────────

async fn patch_avatar(app: &TestApp, id: &str, token: &str, cfg: Value) -> (u16, Value) {
    let res = app
        .http
        .patch(format!("{}/api/users/{}", app.address, id))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "avatar_config": cfg }))
        .send()
        .await
        .unwrap();
    (res.status().as_u16(), res.json().await.unwrap())
}

async fn get_avatar(app: &TestApp, id: &str) -> Value {
    let body: Value = app.http.get(format!("{}/api/users/{}", app.address, id)).send().await.unwrap().json().await.unwrap();
    body["data"]["avatar"].clone()
}

#[tokio::test]
async fn patch_user_stores_a_valid_avatar_and_reads_it_back() {
    let app = TestApp::spawn().await;
    let (user_id, token) = register_user(&app, "patch_avatar").await;
    let (status, body) = patch_avatar(&app, &user_id, &token, json!({ "face": 23, "color": 11 })).await;
    assert_eq!(status, 200, "{body}");
    assert_eq!(body["data"]["avatar"], json!({ "face": 23, "color": 11 }));
    assert_eq!(get_avatar(&app, &user_id).await, json!({ "face": 23, "color": 11 }));
}

#[tokio::test]
async fn patch_user_refuses_every_bad_avatar_and_stores_nothing() {
    let app = TestApp::spawn().await;
    let (user_id, token) = register_user(&app, "bad_avatar").await;
    let before = get_avatar(&app, &user_id).await;
    for bad in [
        json!({ "face": 24, "color": 0 }),
        json!({ "face": 0, "color": 12 }),
        json!({ "face": -1, "color": 0 }),
        json!({ "face": 0 }),
        json!({ "face": 0, "color": 0, "frame": 1 }),
        json!({ "color": "#ff0000" }),
        json!("x"),
        json!({}),
    ] {
        let (status, body) = patch_avatar(&app, &user_id, &token, bad.clone()).await;
        assert_eq!(status, 400, "{bad}");
        assert_eq!(body["error"]["code"], "BAD_AVATAR", "{bad}");
    }
    assert_eq!(get_avatar(&app, &user_id).await, before, "nothing stored");
}

#[tokio::test]
async fn the_default_avatar_is_stable_computed_and_never_stored() {
    let app = TestApp::spawn().await;
    let (user_id, token) = register_user(&app, "default_avatar").await;
    let first = get_avatar(&app, &user_id).await;
    assert_eq!(first, get_avatar(&app, &user_id).await);
    let stored: Value = sqlx::query_scalar("SELECT avatar_config FROM users WHERE id = $1::uuid")
        .bind(&user_id)
        .fetch_one(&app.db)
        .await
        .unwrap();
    assert_eq!(stored, json!({}), "the default is not stored");
    // A rename keeps the picture.
    let res = app
        .http
        .patch(format!("{}/api/users/{}", app.address, user_id))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "username": format!("renamed_{}", &user_id[..8]) }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), 200);
    assert_eq!(get_avatar(&app, &user_id).await, first);
}

#[tokio::test]
async fn reserved_names_are_refused_on_register_and_rename_but_botros_is_fine() {
    let app = TestApp::spawn().await;
    for name in ["samehthebot", "Bot 2", "bot_2"] {
        let res = app
            .http
            .post(format!("{}/auth/register", app.address))
            .json(&json!({ "username": name, "email": format!("{}@test.example", Uuid::new_v4()), "password": "Password123!" }))
            .send()
            .await
            .unwrap();
        assert_eq!(res.status().as_u16(), 400, "{name}");
        let body: Value = res.json().await.unwrap();
        assert_eq!(body["error"]["code"], "RESERVED_NAME", "{name}");
    }
    let (user_id, token) = register_user(&app, "renamer").await;
    for (method_path, key) in [(format!("{}/api/users/{}", app.address, user_id), "users"), (format!("{}/auth/profile", app.address), "profile")] {
        let res = app
            .http
            .patch(method_path.clone())
            .header("Authorization", format!("Bearer {}", token))
            .json(&json!({ "username": "Bot 7" }))
            .send()
            .await
            .unwrap();
        assert_eq!(res.status().as_u16(), 400, "{key}");
        let body: Value = res.json().await.unwrap();
        assert_eq!(body["error"]["code"], "RESERVED_NAME", "{key}");
    }
    let ok = format!("Botros{}", &Uuid::new_v4().to_string()[..6]);
    let res = app
        .http
        .patch(format!("{}/api/users/{}", app.address, user_id))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "username": ok }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), 200);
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
        assert!(entry["avatar"]["face"].as_u64().unwrap() < 24, "avatar.face in range: {:?}", entry);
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
    let (user_id, token) = register_user(&app, "defaults_check").await;
    let me: Value = app.http.get(format!("{}/auth/me", app.address)).bearer_auth(&token).send().await.unwrap().json().await.unwrap();
    assert_eq!(me["data"]["coins"].as_i64(), Some(500), "the signed-in profile still shows the balance");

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
    assert!(data.get("coins").is_none(), "no balance on the public profile");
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

#[tokio::test]
async fn an_account_already_named_like_a_bot_may_still_change_its_avatar() {
    let app = TestApp::spawn().await;
    let (user_id, token) = register_user(&app, "legacy").await;
    let legacy = "Bot7".to_string();
    // Simulate an account that existed before the rule.
    let taken = sqlx::query("UPDATE users SET username = $2 WHERE id = $1::uuid AND NOT EXISTS (SELECT 1 FROM users WHERE username = $2)")
        .bind(&user_id)
        .bind(&legacy)
        .execute(&app.db)
        .await
        .unwrap();
    if taken.rows_affected() == 0 {
        return; // that name belongs to someone else on this shared test database
    }
    let res = app
        .http
        .patch(format!("{}/api/users/{}", app.address, user_id))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "username": legacy, "avatar_config": { "face": 1, "color": 2 } }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), 200, "same name is not a rename");
    let res = app
        .http
        .patch(format!("{}/auth/profile", app.address))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "username": legacy }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), 200);
    let res = app
        .http
        .patch(format!("{}/api/users/{}", app.address, user_id))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "username": "Bot8" }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), 400, "a new reserved name is still refused");
    sqlx::query("UPDATE users SET username = $2 WHERE id = $1::uuid").bind(&user_id).bind(format!("legacy_{}", &user_id[..8])).execute(&app.db).await.unwrap();
}
