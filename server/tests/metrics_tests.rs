//! `/metrics` endpoint and series (AD39). Own binary: installs the global recorder once.
mod helpers;

use helpers::{connect_ws, create_room, register_user, TestApp};
use metrics_exporter_prometheus::{Matcher, PrometheusBuilder, PrometheusHandle};
use serde_json::json;
use server::room::RoomTimings;
use std::sync::OnceLock;
use std::time::Duration;
use uuid::Uuid;

const TOKEN: &str = "metrics-test-token";

fn handle() -> PrometheusHandle {
    static H: OnceLock<PrometheusHandle> = OnceLock::new();
    H.get_or_init(|| {
        PrometheusBuilder::new()
            .set_buckets_for_metric(
                Matcher::Full(server::metrics::DECISION_SECONDS.into()),
                &server::metrics::DECISION_BUCKETS,
            )
            .expect("buckets")
            .install_recorder()
            .expect("recorder")
    })
    .clone()
}

async fn get(app: &TestApp, token: Option<&str>) -> (u16, String) {
    let mut req = app.http.get(format!("{}/metrics", app.address));
    if let Some(t) = token {
        req = req.bearer_auth(t);
    }
    let res = req.send().await.expect("request");
    (res.status().as_u16(), res.text().await.expect("body"))
}

fn value(body: &str, series: &str) -> Option<f64> {
    body.lines()
        .find_map(|l| l.strip_prefix(series).and_then(|r| r.strip_prefix(' ')))
        .and_then(|v| v.trim().parse().ok())
}

#[tokio::test]
async fn metrics_disabled_without_token_config() {
    let app = TestApp::spawn_full(RoomTimings::instant(), Some(handle()), None).await;
    assert_eq!(get(&app, Some(TOKEN)).await.0, 404);
    let app = TestApp::spawn().await;
    assert_eq!(get(&app, Some(TOKEN)).await.0, 404);
}

#[tokio::test]
async fn wrong_or_missing_token_is_401() {
    let app = TestApp::spawn_full(RoomTimings::instant(), Some(handle()), Some(TOKEN.into())).await;
    assert_eq!(get(&app, Some("nope")).await.0, 401);
    assert_eq!(get(&app, None).await.0, 401);
    assert_eq!(get(&app, Some(TOKEN)).await.0, 200);
}

#[tokio::test]
async fn all_bot_game_reports_series() {
    let timings = RoomTimings { bot_fill: Duration::from_millis(50), ..RoomTimings::instant() };
    let app = TestApp::spawn_full(timings, Some(handle()), Some(TOKEN.into())).await;
    let (_, tok) = register_user(&app, "mt_game").await;
    let (_, created) = create_room(&app, &tok, json!({})).await;
    let room_id: Uuid = created["data"]["room_id"].as_str().expect("id").parse().expect("uuid");
    drop(connect_ws(&app.ws_address, &tok, room_id).await);

    let deadline = tokio::time::Instant::now() + Duration::from_secs(30);
    let body = loop {
        let (status, body) = get(&app, Some(TOKEN)).await;
        assert_eq!(status, 200);
        let done = value(&body, "game_games_finished_total") == Some(1.0)
            && value(&body, "game_rooms_active") == Some(0.0);
        if done {
            break body;
        }
        assert!(tokio::time::Instant::now() < deadline, "game did not finish:\n{body}");
        tokio::time::sleep(Duration::from_millis(100)).await;
    };
    assert_eq!(value(&body, "game_games_started_total"), Some(1.0));
    assert_eq!(value(&body, "game_games_abandoned_total").unwrap_or(0.0), 0.0);
    assert_eq!(value(&body, "game_autopilot_seats"), Some(0.0));
    assert!(value(&body, "game_decision_seconds_count{by=\"bot\"}").unwrap_or(0.0) > 0.0, "{body}");
}
