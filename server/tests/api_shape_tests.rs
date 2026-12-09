/// Contract tests: parse raw JSON and assert field names / shapes.
/// These tests fail when the server changes its wire format, protecting the
/// TypeScript frontend types from silent breakage.
mod helpers;

use helpers::{connect_ws, create_room, join_room, recv_until, register_user};
use serde_json::{json, Value};

// ── auth_response_shape ───────────────────────────────────────────────────────

#[tokio::test]
async fn auth_response_shape() {
    let app = helpers::TestApp::spawn().await;

    let suffix = uuid::Uuid::new_v4().to_string()[..8].to_string();
    let email = format!("shape_auth_{suffix}@test.example");

    let raw = app
        .http
        .post(format!("{}/auth/register", app.address))
        .json(&json!({
            "username": format!("shape_auth_{suffix}"),
            "email": email,
            "password": "Password123!"
        }))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();

    let body: Value = serde_json::from_str(&raw).expect("response should be JSON");

    // Success envelope
    assert!(body["error"].is_null(), "error should be null on success");
    assert!(body["data"].is_object(), "data should be an object");

    // Token fields are nested under data.tokens
    assert!(
        body["data"]["tokens"]["access_token"].is_string(),
        "data.tokens.access_token should be a string"
    );
    assert!(
        body["data"]["tokens"]["refresh_token"].is_string(),
        "data.tokens.refresh_token should be a string"
    );

    // User object is returned
    assert!(body["data"]["user"].is_object(), "data.user should be an object");
    assert!(body["data"]["user"]["id"].is_string(), "user.id should be a string");
    assert!(body["data"]["user"]["username"].is_string(), "user.username should be a string");
    assert!(body["data"]["user"]["email"].is_string(), "user.email should be a string");

    // Security: password_hash must NOT appear anywhere in the response.
    assert!(
        !raw.contains("password_hash"),
        "password_hash must never appear in API responses"
    );
}

// ── error_response_shape ──────────────────────────────────────────────────────

#[tokio::test]
async fn error_response_shape() {
    let app = helpers::TestApp::spawn().await;

    // Trigger an error: login with an email that doesn't exist.
    let err_raw = app
        .http
        .post(format!("{}/auth/login", app.address))
        .json(&json!({ "email": "nobody@nowhere.invalid", "password": "x" }))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();

    let err_body: Value =
        serde_json::from_str(&err_raw).expect("error response should be JSON");

    // Error envelope shape
    assert!(err_body["data"].is_null(), "data must be null on error");
    assert!(err_body["error"].is_object(), "error must be an object");
    assert!(
        err_body["error"]["code"].is_string(),
        "error.code should be a string"
    );
    assert!(
        err_body["error"]["message"].is_string(),
        "error.message should be a string"
    );

    // Success envelope shape (re-use register to get a 200).
    let suffix = uuid::Uuid::new_v4().to_string()[..8].to_string();
    let ok_raw = app
        .http
        .post(format!("{}/auth/register", app.address))
        .json(&json!({
            "username": format!("errshape_{suffix}"),
            "email": format!("errshape_{suffix}@test.example"),
            "password": "Password123!"
        }))
        .send()
        .await
        .unwrap()
        .text()
        .await
        .unwrap();

    let ok_body: Value =
        serde_json::from_str(&ok_raw).expect("success response should be JSON");

    assert!(!ok_body["data"].is_null(), "data should not be null on success");
    assert!(ok_body["error"].is_null(), "error should be null on success");
}

// ── ws_room_state_and_view_shape ──────────────────────────────────────────────

#[tokio::test]
async fn ws_room_state_and_view_shape() {
    let app = helpers::TestApp::spawn_slow().await;
    let (_, host) = register_user(&app, "shape_ws").await;
    let (_, created) = create_room(&app, &host, json!({ "is_private": true })).await;
    let room_id_s = created["data"]["room_id"].as_str().unwrap().to_string();
    let room_id: uuid::Uuid = room_id_s.parse().unwrap();
    let mut ws = connect_ws(&app.ws_address, &host, room_id).await;

    let rs = recv_until(&mut ws, "RoomState", 2_000).await.expect("RoomState");
    let p = &rs["payload"];
    assert_eq!(p["room_id"].as_str().unwrap(), room_id_s);
    assert_eq!(p["status"], "Waiting");
    assert_eq!(p["seats"].as_array().unwrap().len(), 4);
    assert_eq!(p["private"], true);
    assert!(p["invite_code"].is_string());
    assert_eq!(p["turn_seconds"], 10);
    assert!(p["starts_in_ms"].is_null());

    for i in 1..4 {
        let (_, t) = register_user(&app, &format!("shape_ws{i}")).await;
        join_room(&app, &t, &room_id_s).await;
    }
    let view = recv_until(&mut ws, "View", 5_000).await.expect("View");
    assert!(view["payload"]["events"].is_array());
    assert_eq!(view["payload"]["view"]["seat"], 0);
    assert!(view["payload"]["view"]["hand"].is_array());
}

// ── ws_bad_message ────────────────────────────────────────────────────────────

#[tokio::test]
async fn ws_bad_message_gets_error_reply() {
    let app = helpers::TestApp::spawn().await;
    let (_, host) = register_user(&app, "shape_bad").await;
    let (_, created) = create_room(&app, &host, json!({})).await;
    let room_id: uuid::Uuid = created["data"]["room_id"].as_str().unwrap().parse().unwrap();
    let mut ws = connect_ws(&app.ws_address, &host, room_id).await;
    helpers::send_json(&mut ws, json!({ "type": "Nonsense" })).await;
    let err = recv_until(&mut ws, "Error", 2_000).await.expect("Error");
    assert_eq!(err["payload"]["code"], "BAD_MESSAGE");
    assert!(err["payload"]["message"].is_string());
}
