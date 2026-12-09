//! Quick Join over real REST + bearer auth (AD22). Quick Join is beta-gated (D23), so every
//! user here has `beta_access`; the gate itself is tested in `room_ws_tests.rs`.
mod helpers;

use helpers::{api, create_room, quick_join, register_beta_user, TestApp};
use reqwest::Method;
use serde_json::json;

#[tokio::test]
async fn quick_join_creates_room_when_none_available() {
    let app = TestApp::spawn().await;
    let (_, tok) = register_beta_user(&app, "qj_a").await;
    let (status, body) = quick_join(&app, &tok).await;
    assert_eq!(status, 200);
    assert_eq!(body["data"]["slot"], 0);
    assert!(body["data"]["room_id"].is_string());
}

#[tokio::test]
async fn quick_join_joins_existing_waiting_room() {
    let app = TestApp::spawn().await;
    let (_, alice) = register_beta_user(&app, "qj_alice").await;
    let (_, bob) = register_beta_user(&app, "qj_bob").await;
    let (_, a) = quick_join(&app, &alice).await;
    let (status, b) = quick_join(&app, &bob).await;
    assert_eq!(status, 200);
    assert_eq!(b["data"]["room_id"], a["data"]["room_id"]);
    assert_eq!(b["data"]["slot"], 1);
}

#[tokio::test]
async fn quick_join_four_players_fill_slots_0_to_3() {
    let app = TestApp::spawn().await;
    let mut slots = Vec::new();
    for i in 0..4 {
        let (_, tok) = register_beta_user(&app, &format!("qj_p{i}")).await;
        let (status, res) = quick_join(&app, &tok).await;
        assert_eq!(status, 200);
        slots.push(res["data"]["slot"].as_u64().unwrap());
    }
    slots.sort();
    assert_eq!(slots, vec![0, 1, 2, 3]);
}

#[tokio::test]
async fn public_room_appears_in_quick_join_pool() {
    let app = TestApp::spawn().await;
    let (_, creator) = register_beta_user(&app, "qj_creator").await;
    let (_, joiner) = register_beta_user(&app, "qj_joiner").await;
    let (_, created) = create_room(&app, &creator, json!({ "is_private": false })).await;
    let (status, joined) = quick_join(&app, &joiner).await;
    assert_eq!(status, 200);
    assert_eq!(joined["data"]["room_id"], created["data"]["room_id"]);
    assert_eq!(joined["data"]["slot"], 1);
}

#[tokio::test]
async fn private_room_not_in_quick_join_pool() {
    let app = TestApp::spawn().await;
    let (_, creator) = register_beta_user(&app, "qj_priv").await;
    let (_, joiner) = register_beta_user(&app, "qj_stranger").await;
    let (_, created) = create_room(&app, &creator, json!({ "is_private": true })).await;
    let (status, joined) = quick_join(&app, &joiner).await;
    assert_eq!(status, 200);
    assert_ne!(joined["data"]["room_id"], created["data"]["room_id"]);
}

#[tokio::test]
async fn quick_join_requires_auth() {
    let app = TestApp::spawn().await;
    let res = app
        .http
        .post(format!("{}/api/rooms/quick-join", app.address))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), 401);
}

#[tokio::test]
async fn leave_room_frees_the_seat() {
    let app = TestApp::spawn().await;
    let (_, alice) = register_beta_user(&app, "qj_leave_a").await;
    let (_, bob) = register_beta_user(&app, "qj_leave_b").await;
    let (_, a) = quick_join(&app, &alice).await;
    quick_join(&app, &bob).await;
    let room_id = a["data"]["room_id"].as_str().unwrap();

    let (status, body) =
        api(&app, Method::DELETE, &format!("/api/rooms/{room_id}/leave"), &alice, None).await;
    assert_eq!(status, 200);
    assert_eq!(body["data"]["left"], true);

    let (_, room) = helpers::get_room(&app, &bob, room_id).await;
    assert_eq!(room["data"]["player_count"], 1);

    // Leaving again: no seat any more.
    let (status, _) =
        api(&app, Method::DELETE, &format!("/api/rooms/{room_id}/leave"), &alice, None).await;
    assert_eq!(status, 404);
}

#[tokio::test]
async fn same_user_never_matched_into_own_room_twice() {
    let app = TestApp::spawn().await;
    let (_, alice) = register_beta_user(&app, "qj_twice").await;
    let (_, r1) = quick_join(&app, &alice).await;
    let (status, r2) = quick_join(&app, &alice).await;
    assert_eq!(status, 200);
    assert_ne!(r1["data"]["room_id"], r2["data"]["room_id"]);
    assert_eq!(r2["data"]["slot"], 0);
}
