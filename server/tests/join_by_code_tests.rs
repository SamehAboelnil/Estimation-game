//! Integration tests for POST /api/rooms/join-by-code (code only) with bearer auth.
mod helpers;

use helpers::{api, create_room, register_user, TestApp};
use reqwest::Method;
use serde_json::json;

async fn join_code(app: &TestApp, token: &str, code: &str) -> (u16, serde_json::Value) {
    api(app, Method::POST, "/api/rooms/join-by-code", token, Some(json!({ "invite_code": code }))).await
}

async fn private_room(app: &TestApp) -> (String, String) {
    let (_, host) = register_user(app, "jbc_host").await;
    let (_, created) = create_room(app, &host, json!({ "is_private": true })).await;
    (
        created["data"]["room_id"].as_str().unwrap().to_string(),
        created["data"]["invite_code"].as_str().unwrap().to_string(),
    )
}

#[tokio::test]
async fn valid_code_joins_room_in_slot_1() {
    let app = TestApp::spawn_slow().await;
    let (room_id, code) = private_room(&app).await;
    let (_, tok) = register_user(&app, "jbc_alice").await;
    let (status, body) = join_code(&app, &tok, &code).await;
    assert_eq!(status, 200);
    assert_eq!(body["data"]["room_id"].as_str().unwrap(), room_id);
    assert_eq!(body["data"]["slot"], 1);
    assert_eq!(body["data"]["invite_code"].as_str().unwrap(), code);
}

#[tokio::test]
async fn invalid_code_returns_400() {
    let app = TestApp::spawn_slow().await;
    let (_, tok) = register_user(&app, "jbc_bad").await;
    let (status, _) = join_code(&app, &tok, "BAD-000").await;
    assert_eq!(status, 400);
}

#[tokio::test]
async fn full_room_returns_400() {
    let app = TestApp::spawn_slow().await;
    let (_, code) = private_room(&app).await;
    for i in 0..3 {
        let (_, tok) = register_user(&app, &format!("jbc_p{i}")).await;
        let (status, _) = join_code(&app, &tok, &code).await;
        assert_eq!(status, 200);
    }
    let (_, extra) = register_user(&app, "jbc_extra").await;
    let (status, _) = join_code(&app, &extra, &code).await;
    // Full rooms start their game, so the fifth caller sees either condition.
    assert_eq!(status, 400);
}

#[tokio::test]
async fn started_game_returns_400() {
    let app = TestApp::spawn_slow().await;
    let (room_id, code) = private_room(&app).await;
    for i in 0..3 {
        let (_, tok) = register_user(&app, &format!("jbc_s{i}")).await;
        join_code(&app, &tok, &code).await;
    }
    // Four seats filled and instant timings: the game starts.
    let (_, tok) = register_user(&app, "jbc_late").await;
    let (_, host) = register_user(&app, "jbc_poll").await;
    let mut started = false;
    for _ in 0..50 {
        let (_, r) = helpers::get_room(&app, &host, &room_id).await;
        if r["data"]["status"] == "InProgress" { started = true; break; }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    assert!(started, "room should be InProgress");
    let (status, body) = join_code(&app, &tok, &code).await;
    assert_eq!(status, 400);
    assert_eq!(body["error"]["message"], "GAME_STARTED");
}

#[tokio::test]
async fn join_by_code_requires_auth() {
    let app = TestApp::spawn_slow().await;
    let res = app
        .http
        .post(format!("{}/api/rooms/join-by-code", app.address))
        .json(&json!({ "invite_code": "ABC-123" }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), 401);
}

#[tokio::test]
async fn join_by_id_and_code_variants() {
    let app = TestApp::spawn_slow().await;
    let (room_id, code) = private_room(&app).await;
    let (_, a) = register_user(&app, "jbc_id").await;
    let (status, body) = helpers::join_room(&app, &a, &room_id).await;
    assert_eq!(status, 200);
    assert_eq!(body["data"]["slot"], 1);

    let (_, b) = register_user(&app, "jbc_idcode").await;
    let (status, body) = api(
        &app,
        Method::POST,
        &format!("/api/rooms/{room_id}/join-by-code"),
        &b,
        Some(json!({ "invite_code": code })),
    )
    .await;
    assert_eq!(status, 200);
    assert_eq!(body["data"]["slot"], 2);

    let (_, c) = register_user(&app, "jbc_wrong").await;
    let (status, _) = api(
        &app,
        Method::POST,
        &format!("/api/rooms/{room_id}/join-by-code"),
        &c,
        Some(json!({ "invite_code": "WRN-G12" })),
    )
    .await;
    assert_eq!(status, 400);
}

#[tokio::test]
async fn join_by_room_id_errors() {
    let app = TestApp::spawn_slow().await;
    let (_, tok) = register_user(&app, "jbc_err").await;
    let (status, _) = helpers::join_room(&app, &tok, "00000000-0000-0000-0000-000000000000").await;
    assert_eq!(status, 404);

    let (_, host) = register_user(&app, "jbc_errhost").await;
    let (_, created) = create_room(&app, &host, json!({ "is_private": false })).await;
    let room_id = created["data"]["room_id"].as_str().unwrap().to_string();
    for i in 0..3 {
        let (_, t) = register_user(&app, &format!("jbc_f{i}")).await;
        assert_eq!(helpers::join_room(&app, &t, &room_id).await.0, 200);
    }
    // The room is now full and started.
    let (status, body) = helpers::join_room(&app, &tok, &room_id).await;
    assert_eq!(status, 409);
    let code = body["error"]["code"].as_str().unwrap();
    assert!(code == "ROOM_FULL" || code == "GAME_STARTED", "got {code}");
}
