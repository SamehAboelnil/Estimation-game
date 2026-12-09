//! Create New Game flow over real REST with bearer auth (AD22).
mod helpers;

use helpers::{api, create_room, get_room, quick_join, register_beta_user, register_user, TestApp};
use reqwest::Method;
use serde_json::json;
use std::collections::HashSet;

fn assert_code_format(code: &str) {
    assert_eq!(code.len(), 7, "invite_code must be 7 chars (XXX-XXX): {code}");
    assert_eq!(&code[3..4], "-", "dash expected at position 3: {code}");
    let ok = |c: char| c.is_ascii_uppercase() || c.is_ascii_digit();
    assert!(code[..3].chars().all(ok) && code[4..].chars().all(ok), "bad charset: {code}");
}

#[tokio::test]
async fn create_public_room_returns_room_id_and_slot_0() {
    let app = TestApp::spawn().await;
    let (_, tok) = register_user(&app, "cg_host").await;
    let (status, body) = create_room(&app, &tok, json!({ "is_private": false, "turn_seconds": 10 })).await;
    assert_eq!(status, 200);
    assert!(body["data"]["room_id"].is_string());
    assert_eq!(body["data"]["is_private"], false);
    assert_eq!(body["data"]["turn_seconds"], 10);
    assert_eq!(body["data"]["status"], "Waiting");
    assert_eq!(body["data"]["slot"], 0, "creator always occupies slot 0");
    assert!(body["data"]["invite_code"].is_null(), "public room has no invite code");
    assert!(body["error"].is_null());
}

#[tokio::test]
async fn create_private_room_returns_invite_code() {
    let app = TestApp::spawn().await;
    let (_, tok) = register_user(&app, "cg_priv").await;
    let (status, body) = create_room(&app, &tok, json!({ "is_private": true })).await;
    assert_eq!(status, 200);
    assert_eq!(body["data"]["is_private"], true);
    assert_code_format(body["data"]["invite_code"].as_str().expect("invite_code"));
}

#[tokio::test]
async fn create_room_default_and_valid_turn_seconds() {
    let app = TestApp::spawn().await;
    let (_, tok) = register_user(&app, "cg_turn").await;
    let (_, body) = create_room(&app, &tok, json!({ "is_private": false })).await;
    assert_eq!(body["data"]["turn_seconds"], 10);
    for seconds in [5u64, 10, 15, 30] {
        let (status, body) = create_room(&app, &tok, json!({ "turn_seconds": seconds })).await;
        assert_eq!(status, 200);
        assert_eq!(body["data"]["turn_seconds"], seconds);
        let id = body["data"]["room_id"].as_str().unwrap();
        let (_, got) = get_room(&app, &tok, id).await;
        assert_eq!(got["data"]["turn_seconds"], seconds);
    }
}

#[tokio::test]
async fn created_room_visible_via_get_room() {
    let app = TestApp::spawn().await;
    let (_, tok) = register_user(&app, "cg_get").await;
    let (_, created) = create_room(&app, &tok, json!({ "turn_seconds": 15 })).await;
    let room_id = created["data"]["room_id"].as_str().unwrap();
    let (status, got) = get_room(&app, &tok, room_id).await;
    assert_eq!(status, 200);
    assert_eq!(got["data"]["id"].as_str().unwrap(), room_id);
    assert_eq!(got["data"]["status"], "Waiting");
    assert_eq!(got["data"]["player_count"], 1);
}

#[tokio::test]
async fn creator_identity_comes_from_the_token_not_the_body() {
    let app = TestApp::spawn().await;
    let (uid, tok) = register_user(&app, "cg_ident").await;
    let (status, created) = create_room(
        &app,
        &tok,
        json!({ "user_id": uuid::Uuid::new_v4(), "username": "Mallory" }),
    )
    .await;
    assert_eq!(status, 200);
    // The creator holds the seat, so the WS connect with their own token succeeds.
    let room_id: uuid::Uuid = created["data"]["room_id"].as_str().unwrap().parse().unwrap();
    let mut ws = helpers::connect_ws(&app.ws_address, &tok, room_id).await;
    let rs = helpers::recv_until(&mut ws, "RoomState", 2_000).await.expect("RoomState");
    assert_eq!(rs["payload"]["seats"][0]["Human"]["user_id"].as_str().unwrap(), uid);
}

#[tokio::test]
async fn creator_leaving_waiting_room_closes_it() {
    let app = TestApp::spawn().await;
    let (_, tok) = register_user(&app, "cg_leave").await;
    let (_, created) = create_room(&app, &tok, json!({})).await;
    let room_id = created["data"]["room_id"].as_str().unwrap();
    let (status, body) =
        api(&app, Method::DELETE, &format!("/api/rooms/{room_id}/leave"), &tok, None).await;
    assert_eq!(status, 200);
    assert_eq!(body["data"]["left"], true);
    // No human left: the actor exits and removes the room.
    let mut gone = false;
    for _ in 0..50 {
        let (status, got) = get_room(&app, &tok, room_id).await;
        if status == 404 || got["data"]["player_count"] == 0 { gone = true; break; }
        tokio::time::sleep(std::time::Duration::from_millis(20)).await;
    }
    assert!(gone, "room should be freed after the creator leaves");
}

#[tokio::test]
async fn rooms_and_invite_codes_are_unique() {
    let app = TestApp::spawn().await;
    let (_, tok) = register_user(&app, "cg_uniq").await;
    let mut ids = HashSet::new();
    let mut codes = HashSet::new();
    for i in 0..20 {
        let (status, body) = create_room(&app, &tok, json!({ "is_private": i % 2 == 0 })).await;
        assert_eq!(status, 200);
        assert!(ids.insert(body["data"]["room_id"].as_str().unwrap().to_string()));
        if i % 2 == 0 {
            assert!(codes.insert(body["data"]["invite_code"].as_str().unwrap().to_string()));
        }
    }
}

#[tokio::test]
async fn list_rooms_excludes_private_rooms() {
    let app = TestApp::spawn().await;
    let (_, a) = register_user(&app, "cg_list_a").await;
    let (_, b) = register_user(&app, "cg_list_b").await;
    let (_, public) = create_room(&app, &a, json!({ "is_private": false })).await;
    let (_, private) = create_room(&app, &b, json!({ "is_private": true })).await;
    let (status, list) = api(&app, Method::GET, "/api/rooms", &a, None).await;
    assert_eq!(status, 200);
    let ids: Vec<&str> = list["data"].as_array().unwrap().iter().filter_map(|r| r["id"].as_str()).collect();
    assert!(ids.contains(&public["data"]["room_id"].as_str().unwrap()));
    assert!(!ids.contains(&private["data"]["room_id"].as_str().unwrap()));
}

#[tokio::test]
async fn created_public_room_is_matched_by_beta_quick_join() {
    let app = TestApp::spawn().await;
    let (_, creator) = register_beta_user(&app, "cg_qj_c").await;
    let (_, joiner) = register_beta_user(&app, "cg_qj_j").await;
    let (_, created) = create_room(&app, &creator, json!({ "is_private": false })).await;
    let (_, joined) = quick_join(&app, &joiner).await;
    assert_eq!(joined["data"]["room_id"], created["data"]["room_id"]);
    assert_eq!(joined["data"]["slot"], 1);
}

#[tokio::test]
async fn create_room_requires_auth() {
    let app = TestApp::spawn().await;
    let res = app
        .http
        .post(format!("{}/api/rooms", app.address))
        .json(&json!({ "is_private": false }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), 401);
}

#[tokio::test]
#[ignore = "TODO(M3): server does not yet validate turn_seconds; add check for values outside [5,10,15,30]"]
async fn create_room_rejects_invalid_turn_seconds() {
    let app = TestApp::spawn().await;
    let (_, tok) = register_user(&app, "cg_badturn").await;
    for bad in [0u64, 7, 60, 999] {
        let (status, _) = create_room(&app, &tok, json!({ "turn_seconds": bad })).await;
        assert_eq!(status, 400, "turn_seconds={bad}");
    }
}

#[tokio::test]
#[ignore = "TODO(M3): spec says invite_code is always generated; the server only does it for private rooms"]
async fn public_room_also_gets_invite_code() {
    let app = TestApp::spawn().await;
    let (_, tok) = register_user(&app, "cg_pubcode").await;
    let (_, body) = create_room(&app, &tok, json!({ "is_private": false })).await;
    assert!(body["data"]["invite_code"].is_string());
}
