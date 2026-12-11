//! F2: `POST /api/rooms/:id/start` over HTTP.
mod helpers;

use helpers::{api, create_room, join_room, register_user, TestApp};
use reqwest::Method;
use serde_json::json;
use std::time::Duration;

#[tokio::test]
async fn creator_starts_with_bots_others_are_refused_and_it_is_idempotent_as_409() {
    let app = TestApp::spawn().await;
    let (_, host) = register_user(&app, "sn_host").await;
    let (_, other) = register_user(&app, "sn_other").await;
    let (_, outsider) = register_user(&app, "sn_out").await;
    let (s, v) = create_room(&app, &host, json!({ "is_private": true, "turn_seconds": 10 })).await;
    assert_eq!(s, 200, "{v}");
    let room = v["data"]["room_id"].as_str().unwrap().to_string();
    assert_eq!(join_room(&app, &other, &room).await.0, 200);
    let path = format!("/api/rooms/{room}/start");

    // A seated non-creator and a stranger: 403 NOT_HOST. Unknown room: 404. No token: 401.
    for t in [&other, &outsider] {
        let (s, v) = api(&app, Method::POST, &path, t, None).await;
        assert_eq!((s, v["error"]["code"].as_str()), (403, Some("NOT_HOST")), "{v}");
    }
    let (s, _) = api(&app, Method::POST, &format!("/api/rooms/{}/start", uuid::Uuid::new_v4()), &host, None).await;
    assert_eq!(s, 404);
    let res = app.http.post(format!("{}{path}", app.address)).send().await.unwrap();
    assert_eq!(res.status().as_u16(), 401);
    let (_, still) = api(&app, Method::GET, &format!("/api/rooms/{room}"), &host, None).await;
    assert_eq!(still["data"]["status"], "Waiting");

    let (s, v) = api(&app, Method::POST, &path, &host, None).await;
    assert_eq!((s, v["data"]["started"].as_bool()), (200, Some(true)), "{v}");
    let (s, v) = api(&app, Method::POST, &path, &host, None).await;
    assert_eq!((s, v["error"]["code"].as_str()), (409, Some("GAME_STARTED")));
    // The room is no longer waiting, and joining it now is refused.
    tokio::time::sleep(Duration::from_millis(100)).await;
    let (_, now) = api(&app, Method::GET, &format!("/api/rooms/{room}"), &host, None).await;
    assert_ne!(now["data"]["status"], "Waiting");
    let (_, late) = register_user(&app, "sn_late").await;
    let (s, v) = join_room(&app, &late, &room).await;
    assert_eq!(s, 409, "{v}");
}

#[tokio::test]
async fn a_quick_join_host_gets_409_too_early_but_a_new_game_host_does_not() {
    let timings = server::room::RoomTimings { host_wait: Duration::from_secs(20), ..server::room::RoomTimings::instant() };
    let app = TestApp::spawn_with(timings).await;
    let (_, quick) = helpers::register_beta_user(&app, "sn_quick").await;
    let (s, v) = helpers::quick_join(&app, &quick).await;
    assert_eq!(s, 200, "{v}");
    let room = v["data"]["room_id"].as_str().unwrap().to_string();
    let (s, v) = api(&app, Method::POST, &format!("/api/rooms/{room}/start"), &quick, None).await;
    assert_eq!((s, v["error"]["code"].as_str()), (409, Some("TOO_EARLY")), "{v}");
    let (_, host) = register_user(&app, "sn_new").await;
    let (_, v) = create_room(&app, &host, json!({ "is_private": false, "turn_seconds": 10 })).await;
    let room = v["data"]["room_id"].as_str().unwrap().to_string();
    let (s, v) = api(&app, Method::POST, &format!("/api/rooms/{room}/start"), &host, None).await;
    assert_eq!(s, 200, "{v}");
}
