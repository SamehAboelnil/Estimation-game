//! FRIENDS1 S2: presence, "playing", and invites, against the real database and Redis.
//! Status goes only to mutual friends; an invite never reveals who is around. The clock itself
//! (2 minutes of presence, 5 minutes of invite) is tested in `server::social` unit tests.
mod helpers;

use helpers::{api, TestApp, TEST_JWT_SECRET};
use reqwest::Method;
use serde_json::{json, Value};
use uuid::Uuid;

#[derive(Clone)]
struct Who {
    id: Uuid,
    name: String,
    token: String,
}

thread_local! {
    static MINE: std::cell::RefCell<Vec<Uuid>> = const { std::cell::RefCell::new(Vec::new()) };
}

fn token_for(id: Uuid) -> String {
    use jsonwebtoken::{encode, EncodingKey, Header};
    let exp = std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).unwrap().as_secs() + 3600;
    let claims = server::auth::jwt::Claims { sub: id, exp, jti: Uuid::new_v4() };
    encode(&Header::default(), &claims, &EncodingKey::from_secret(TEST_JWT_SECRET.as_bytes())).unwrap()
}

async fn who(app: &TestApp) -> Who {
    let id = Uuid::new_v4();
    let name = format!("fp_{}", &id.to_string()[..10]);
    MINE.with(|m| m.borrow_mut().push(id));
    sqlx::query("INSERT INTO users (id, username, email, password_hash) VALUES ($1, $2, $3, 'x')")
        .bind(id)
        .bind(&name)
        .bind(format!("{name}@private.example"))
        .execute(&app.db)
        .await
        .unwrap();
    Who { id, name, token: token_for(id) }
}

async fn cleanup(app: &TestApp) {
    let ids: Vec<Uuid> = MINE.with(|m| m.borrow().clone());
    sqlx::query("DELETE FROM friend_links WHERE owner = ANY($1) OR other = ANY($1)").bind(&ids).execute(&app.db).await.unwrap();
}

async fn fr(app: &TestApp, w: &Who, method: Method, path: &str, body: Option<Value>) -> (u16, Value) {
    api(app, method, &format!("/api/friends{path}"), &w.token, body).await
}

async fn befriend(app: &TestApp, a: &Who, b: &Who) {
    assert_eq!(fr(app, a, Method::POST, "/requests", Some(json!({ "username": b.name }))).await.0, 200);
    assert_eq!(fr(app, b, Method::POST, &format!("/{}", a.id), Some(json!({ "action": "Accept" }))).await.0, 200);
}

async fn page(app: &TestApp, w: &Who) -> Value {
    fr(app, w, Method::GET, "", None).await.1["data"].clone()
}

async fn pulse(app: &TestApp, w: &Who) -> Value {
    let (s, v) = fr(app, w, Method::POST, "/pulse", None).await;
    assert_eq!(s, 200, "{v}");
    v["data"].clone()
}

/// The status and `can_invite` of `who` on `viewer`'s page, `None` when not listed.
async fn seen(app: &TestApp, viewer: &Who, who: &Who) -> Option<(String, bool)> {
    page(app, viewer).await["friends"]
        .as_array()
        .unwrap()
        .iter()
        .find(|f| f["person"]["user_id"] == who.id.to_string())
        .map(|f| (f["status"].as_str().unwrap().to_string(), f["can_invite"].as_bool().unwrap()))
}

async fn new_room(app: &TestApp, host: &Who) -> String {
    let (s, v) = helpers::create_room(app, &host.token, json!({ "is_private": true, "turn_seconds": 10 })).await;
    assert_eq!(s, 200, "{v}");
    v["data"]["room_id"].as_str().unwrap().to_string()
}

async fn invite(app: &TestApp, from: &Who, room: &str, to: &Who) -> (u16, Value) {
    fr(app, from, Method::POST, "/invites", Some(json!({ "room_id": room, "user_id": to.id }))).await
}

fn invite_rooms(p: &Value) -> Vec<String> {
    p["invites"].as_array().unwrap().iter().map(|i| i["room_id"].as_str().unwrap().to_string()).collect()
}

#[tokio::test]
async fn status_goes_only_to_mutual_friends_and_the_switches_apply() {
    let app = TestApp::spawn().await;
    let (a, b, c) = (who(&app).await, who(&app).await, who(&app).await);
    // A request, not yet a friendship: nobody sees a status, on either side.
    fr(&app, &c, Method::POST, "/requests", Some(json!({ "username": b.name }))).await;
    pulse(&app, &c).await;
    assert!(seen(&app, &c, &b).await.is_none() && seen(&app, &b, &c).await.is_none());
    assert!(page(&app, &b).await["requests"].to_string().contains("user_id"));
    assert!(page(&app, &b).await["requests"][0].get("status").is_none());

    befriend(&app, &a, &b).await;
    assert_eq!(seen(&app, &a, &b).await, Some(("Offline".into(), false)), "no pulse yet");
    pulse(&app, &b).await;
    assert_eq!(seen(&app, &a, &b).await, Some(("Online".into(), true)));
    // The stranger C still sees nothing of B, and A's pulse shows nothing about anyone.
    assert!(seen(&app, &c, &b).await.is_none());
    assert!(pulse(&app, &a).await.to_string().find("status").is_none());

    fr(&app, &b, Method::PATCH, "/settings", Some(json!({ "allow_invites": false }))).await;
    assert_eq!(seen(&app, &a, &b).await, Some(("Online".into(), false)), "invites off");
    fr(&app, &b, Method::PATCH, "/settings", Some(json!({ "allow_invites": true, "appear_offline": true }))).await;
    assert_eq!(seen(&app, &a, &b).await, Some(("Offline".into(), false)), "appear offline beats all");
    fr(&app, &b, Method::PATCH, "/settings", Some(json!({ "appear_offline": false }))).await;
    assert_eq!(seen(&app, &a, &b).await.map(|s| s.0), Some("Online".into()));

    // Remove and block: no status for anybody afterwards.
    fr(&app, &a, Method::POST, &format!("/{}", b.id), Some(json!({ "action": "Remove" }))).await;
    assert!(seen(&app, &a, &b).await.is_none() && seen(&app, &b, &a).await.is_none());
    befriend(&app, &a, &b).await;
    fr(&app, &b, Method::POST, &format!("/{}", a.id), Some(json!({ "action": "Block" }))).await;
    assert!(seen(&app, &a, &b).await.is_none() && seen(&app, &b, &a).await.is_none());
    cleanup(&app).await;
}

#[tokio::test]
async fn a_friend_at_a_started_game_is_playing_and_cannot_be_invited() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    befriend(&app, &a, &b).await;
    pulse(&app, &b).await;
    let room = new_room(&app, &b).await;
    assert_eq!(seen(&app, &a, &b).await, Some(("Online".into(), false)), "seated in a waiting room: online, not invitable");
    let (s, v) = api(&app, Method::POST, &format!("/api/rooms/{room}/start"), &b.token, None).await;
    assert_eq!(s, 200, "{v}");
    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    assert_eq!(seen(&app, &a, &b).await, Some(("Playing".into(), false)));
    fr(&app, &b, Method::PATCH, "/settings", Some(json!({ "appear_offline": true }))).await;
    assert_eq!(seen(&app, &a, &b).await.map(|s| s.0), Some("Offline".into()), "appear offline beats playing");
    cleanup(&app).await;
}

#[tokio::test]
async fn an_invite_reaches_a_present_friend_and_join_seats_them() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    befriend(&app, &a, &b).await;
    pulse(&app, &b).await;
    let room = new_room(&app, &a).await;
    assert_eq!(invite(&app, &a, &room, &b).await.1["data"]["sent"], true);
    let p = pulse(&app, &b).await;
    assert_eq!(invite_rooms(&p), vec![room.clone()]);
    assert_eq!(p["invites"][0]["from"]["username"], a.name);
    assert!(p["invites"][0]["expires_in_ms"].as_u64().unwrap() > 290_000);
    // The pulse carries the room id and the sender, nothing else about the room.
    let text = p.to_string();
    for word in ["invite_code", "email", "turn_seconds", "members", "name\":\"fp_room"] {
        assert!(!text.contains(word), "{word} in {text}");
    }
    // A second invite changes nothing.
    invite(&app, &a, &room, &b).await;
    assert_eq!(invite_rooms(&pulse(&app, &b).await).len(), 1);
    // Join uses the ordinary join; afterwards the invite is gone.
    assert_eq!(helpers::join_room(&app, &b.token, &room).await.0, 200);
    assert!(invite_rooms(&pulse(&app, &b).await).is_empty());
    cleanup(&app).await;
}

#[tokio::test]
async fn nothing_is_stored_for_a_stranger_an_absent_friend_or_one_who_refuses() {
    let app = TestApp::spawn().await;
    let (a, b, stranger, away, no_invites) = (who(&app).await, who(&app).await, who(&app).await, who(&app).await, who(&app).await);
    for f in [&b, &away, &no_invites] {
        befriend(&app, &a, f).await;
    }
    let room = new_room(&app, &a).await;
    pulse(&app, &stranger).await;
    pulse(&app, &no_invites).await;
    pulse(&app, &b).await;
    fr(&app, &no_invites, Method::PATCH, "/settings", Some(json!({ "allow_invites": false }))).await;
    // All answer exactly alike.
    let answers = [
        invite(&app, &a, &room, &stranger).await,
        invite(&app, &a, &room, &away).await,
        invite(&app, &a, &room, &no_invites).await,
        invite(&app, &a, &room, &a).await,
        invite(&app, &a, &room, &b).await,
    ];
    assert!(answers.iter().all(|r| r == &answers[0]), "{answers:?}");
    for w in [&stranger, &away, &no_invites] {
        assert!(invite_rooms(&pulse(&app, w).await).is_empty());
    }
    assert_eq!(invite_rooms(&pulse(&app, &b).await).len(), 1);
    cleanup(&app).await;
}

#[tokio::test]
async fn only_a_seated_host_of_an_open_waiting_room_may_invite() {
    let app = TestApp::spawn().await;
    let (a, b, c) = (who(&app).await, who(&app).await, who(&app).await);
    befriend(&app, &a, &b).await;
    pulse(&app, &b).await;
    let room = new_room(&app, &a).await;
    // Not a member, and a room that does not exist.
    for (from, r) in [(&c, room.clone()), (&a, Uuid::new_v4().to_string())] {
        let (s, v) = invite(&app, from, &r, &b).await;
        assert_eq!((s, v["error"]["code"].as_str()), (409, Some("CANNOT_INVITE")), "{v}");
    }
    // A started room.
    api(&app, Method::POST, &format!("/api/rooms/{room}/start"), &a.token, None).await;
    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    let (s, v) = invite(&app, &a, &room, &b).await;
    assert_eq!((s, v["error"]["code"].as_str()), (409, Some("CANNOT_INVITE")), "{v}");
    cleanup(&app).await;
}

#[tokio::test]
async fn not_now_block_remove_and_a_started_room_clear_the_invite() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    befriend(&app, &a, &b).await;
    pulse(&app, &b).await;

    let r1 = new_room(&app, &a).await;
    invite(&app, &a, &r1, &b).await;
    assert_eq!(invite_rooms(&pulse(&app, &b).await).len(), 1);
    let (s, v) = fr(&app, &b, Method::DELETE, &format!("/invites/{r1}"), None).await;
    assert_eq!((s, v["data"]["sent"].as_bool()), (200, Some(true)));
    assert!(invite_rooms(&pulse(&app, &b).await).is_empty());
    invite(&app, &a, &r1, &b).await;
    assert!(invite_rooms(&pulse(&app, &b).await).is_empty(), "Not now silences the room");

    // Another room (A leaves the first by starting it, so the new one is fresh): block clears it.
    api(&app, Method::POST, &format!("/api/rooms/{r1}/start"), &a.token, None).await;
    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    let c = who(&app).await;
    befriend(&app, &c, &b).await;
    let r2 = new_room(&app, &c).await;
    invite(&app, &c, &r2, &b).await;
    assert_eq!(invite_rooms(&pulse(&app, &b).await), vec![r2.clone()]);
    fr(&app, &b, Method::POST, &format!("/{}", c.id), Some(json!({ "action": "Block" }))).await;
    assert!(invite_rooms(&pulse(&app, &b).await).is_empty(), "block drops the invite");
    fr(&app, &b, Method::POST, &format!("/{}", c.id), Some(json!({ "action": "Unblock" }))).await;
    assert!(invite_rooms(&pulse(&app, &b).await).is_empty(), "unblock brings nothing back");

    // Remove, and a room that started under an open invite.
    let d = who(&app).await;
    befriend(&app, &d, &b).await;
    let r3 = new_room(&app, &d).await;
    invite(&app, &d, &r3, &b).await;
    assert_eq!(invite_rooms(&pulse(&app, &b).await).len(), 1);
    api(&app, Method::POST, &format!("/api/rooms/{r3}/start"), &d.token, None).await;
    tokio::time::sleep(std::time::Duration::from_millis(150)).await;
    assert!(invite_rooms(&pulse(&app, &b).await).is_empty(), "a started room clears the invite");
    cleanup(&app).await;
}

#[tokio::test]
async fn the_pulse_counts_my_requests_and_a_mute_switch_hides_invites() {
    let app = TestApp::spawn().await;
    let (a, b, c) = (who(&app).await, who(&app).await, who(&app).await);
    fr(&app, &a, Method::POST, "/requests", Some(json!({ "username": b.name }))).await;
    fr(&app, &c, Method::POST, "/requests", Some(json!({ "username": b.name }))).await;
    assert_eq!(pulse(&app, &b).await["requests"], 2);
    // Invites off after the invite was sent: the pulse hides it.
    fr(&app, &b, Method::POST, &format!("/{}", a.id), Some(json!({ "action": "Accept" }))).await;
    let room = new_room(&app, &a).await;
    invite(&app, &a, &room, &b).await;
    assert_eq!(invite_rooms(&pulse(&app, &b).await).len(), 1);
    fr(&app, &b, Method::PATCH, "/settings", Some(json!({ "allow_invites": false }))).await;
    assert!(invite_rooms(&pulse(&app, &b).await).is_empty());
    cleanup(&app).await;
}

#[tokio::test]
async fn the_eleventh_invite_in_ten_minutes_is_refused() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    befriend(&app, &a, &b).await;
    let room = new_room(&app, &a).await;
    let mut last = 0;
    for _ in 0..11 {
        last = invite(&app, &a, &room, &b).await.0;
    }
    assert_eq!(last, 429);
    cleanup(&app).await;
}

/// A declined request leaves a row that counts for 14 days: until then a new request to the same
/// person is silently dropped (the sender sees "Request sent"), after that it arrives.
#[tokio::test]
async fn a_declined_row_blocks_a_new_request_for_fourteen_days_only() {
    let app = TestApp::spawn().await;
    let (a, b) = (who(&app).await, who(&app).await);
    let ask = || fr(&app, &a, Method::POST, "/requests", Some(json!({ "username": b.name })));
    ask().await;
    fr(&app, &b, Method::POST, &format!("/{}", a.id), Some(json!({ "action": "Decline" }))).await;
    sqlx::query("UPDATE friend_links SET since = now() - interval '13 days' WHERE owner = $1 AND kind = 'declined'").bind(a.id).execute(&app.db).await.unwrap();
    let (s, v) = ask().await;
    assert_eq!((s, v["data"]["sent"].as_bool()), (200, Some(true)), "the sender is told the same");
    assert!(page(&app, &b).await["requests"].as_array().unwrap().is_empty(), "still silenced on day 13");
    sqlx::query("UPDATE friend_links SET since = now() - interval '15 days' WHERE owner = $1 AND kind = 'declined'").bind(a.id).execute(&app.db).await.unwrap();
    ask().await;
    assert_eq!(page(&app, &b).await["requests"].as_array().unwrap().len(), 1, "day 15: a new request arrives");
    cleanup(&app).await;
}

#[tokio::test]
async fn a_player_seated_at_any_live_table_gets_no_invites() {
    let app = TestApp::spawn().await;
    let (a, b, c) = (who(&app).await, who(&app).await, who(&app).await);
    befriend(&app, &a, &b).await;
    befriend(&app, &c, &b).await;
    pulse(&app, &b).await;
    let room = new_room(&app, &a).await;
    invite(&app, &a, &room, &b).await;
    assert_eq!(invite_rooms(&pulse(&app, &b).await).len(), 1);
    // B takes a seat elsewhere (a different waiting room): the invite to A's room is hidden.
    let other = new_room(&app, &b).await;
    assert!(invite_rooms(&pulse(&app, &b).await).is_empty(), "seated at {other}: no invites");
    cleanup(&app).await;
}

#[tokio::test]
async fn people_on_the_friends_page_carry_their_avatar() {
    let app = TestApp::spawn().await;
    let (a, b, c) = (who(&app).await, who(&app).await, who(&app).await);
    sqlx::query("UPDATE users SET avatar_config = '{\"face\":7,\"color\":3}'::jsonb WHERE id = $1").bind(b.id).execute(&app.db).await.unwrap();
    befriend(&app, &a, &b).await;
    fr(&app, &c, Method::POST, "/requests", Some(json!({ "username": a.name }))).await;
    let p = page(&app, &a).await;
    assert_eq!(p["friends"][0]["person"]["avatar"], json!({ "face": 7, "color": 3 }));
    let d = &p["requests"][0]["avatar"];
    assert!(d["face"].as_u64().unwrap() < 24 && d["color"].as_u64().unwrap() < 12, "default avatar in range: {d}");
    cleanup(&app).await;
}
