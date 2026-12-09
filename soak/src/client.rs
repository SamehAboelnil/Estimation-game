//! Network side of the soak harness: REST setup, one WebSocket client per seat, and the
//! persistence check. All verdicts come from [`crate::checks`].
use crate::checks::{Check, Clock, Failure, FairnessTracker, ScoreTracker, StallDetector, SystemClock};
use crate::report::GameReport;
use anyhow::{anyhow, bail, Context};
use futures_util::{SinkExt, StreamExt};
use game_core::ai;
use game_core::{Action, Event, FinalResult, PlayerView};
use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha20Rng;
use serde::Deserialize;
use serde_json::{json, Value};
use sqlx::{PgPool, Row};
use std::time::{Duration, Instant};
use tokio::time::timeout;
use tokio_tungstenite::{connect_async, tungstenite::Message};
use uuid::Uuid;

/// Settings shared by every game of a run.
#[derive(Clone)]
pub struct Opts {
    /// Server base URL, e.g. `http://localhost:8080`.
    pub base_url: String,
    /// Milliseconds without a view before a game is declared stalled.
    pub stall_ms: u64,
    /// Seconds a whole game may take.
    pub game_timeout_s: u64,
    /// Soak clients per game (1-4); the rest of the seats are server bots.
    pub clients: usize,
    /// Base RNG seed.
    pub seed: u64,
    /// Database for the persistence check, if configured.
    pub db: Option<PgPool>,
}

#[derive(Deserialize)]
#[serde(tag = "type", content = "payload")]
#[allow(clippy::large_enum_variant)] // one short-lived value per frame
enum In {
    View(ViewIn),
    Error(ErrorIn),
}

/// Parses a server frame; frames other than `View` and `Error` are ignored (`None`).
fn parse_in(text: &str) -> Result<Option<In>, serde_json::Error> {
    let v: Value = serde_json::from_str(text)?;
    match v["type"].as_str() {
        Some("View" | "Error") => serde_json::from_value(v).map(Some),
        _ => Ok(None),
    }
}

#[derive(Deserialize)]
struct ViewIn {
    view: PlayerView,
    events: Vec<Event>,
}

#[derive(Deserialize)]
struct ErrorIn {
    code: String,
    message: String,
}

/// What one client saw.
struct ClientOutcome {
    failures: Vec<Failure>,
    final_result: Option<FinalResult>,
    audits: u32,
    server_errors: u32,
}

fn ws_url(base: &str, token: &str, room: Uuid) -> String {
    let base = base.trim_end_matches('/');
    let ws = if let Some(rest) = base.strip_prefix("https://") {
        format!("wss://{rest}")
    } else if let Some(rest) = base.strip_prefix("http://") {
        format!("ws://{rest}")
    } else {
        base.to_string()
    };
    format!("{ws}/ws?token={token}&room_id={room}")
}

async fn data_of(resp: reqwest::Response, what: &str) -> anyhow::Result<Value> {
    let status = resp.status();
    let body: Value = resp.json().await.with_context(|| format!("{what}: bad JSON"))?;
    if !status.is_success() {
        bail!("{what}: HTTP {status}: {}", body["error"]);
    }
    Ok(body["data"].clone())
}

async fn register(http: &reqwest::Client, o: &Opts) -> anyhow::Result<String> {
    let tag = format!("{:08x}", rand::thread_rng().gen::<u32>());
    let body = json!({
        "username": format!("soak_{tag}"),
        "email": format!("soak_{tag}@example.com"),
        "password": format!("pw-{tag}-soak"),
    });
    let resp = http.post(format!("{}/auth/register", o.base_url)).json(&body).send().await?;
    let data = data_of(resp, "register").await?;
    data["tokens"]["access_token"]
        .as_str()
        .map(str::to_string)
        .ok_or_else(|| anyhow!("register: no access_token"))
}

async fn setup(http: &reqwest::Client, o: &Opts) -> anyhow::Result<(Uuid, Vec<String>)> {
    let mut tokens = Vec::new();
    for _ in 0..o.clients {
        tokens.push(register(http, o).await?);
    }
    let resp = http
        .post(format!("{}/api/rooms", o.base_url))
        .bearer_auth(&tokens[0])
        .json(&json!({"is_private": true, "turn_seconds": 5}))
        .send()
        .await?;
    let data = data_of(resp, "create room").await?;
    let room: Uuid = data["room_id"].as_str().and_then(|s| s.parse().ok()).ok_or_else(|| anyhow!("no room_id"))?;
    let code = data["invite_code"].as_str().ok_or_else(|| anyhow!("no invite_code"))?.to_string();
    for t in &tokens[1..] {
        let resp = http
            .post(format!("{}/api/rooms/{room}/join-by-code", o.base_url))
            .bearer_auth(t)
            .json(&json!({"invite_code": code}))
            .send()
            .await?;
        data_of(resp, "join room").await?;
    }
    Ok((room, tokens))
}

async fn play_client(url: String, seed: u64, stall_ms: u64) -> ClientOutcome {
    let mut out = ClientOutcome { failures: vec![], final_result: None, audits: 0, server_errors: 0 };
    let mut ws = match connect_async(&url).await {
        Ok((ws, _)) => ws,
        Err(e) => {
            out.failures.push(Failure::new(Check::Setup, format!("ws connect: {e}")));
            return out;
        }
    };
    let clock = SystemClock::new();
    let mut stall = StallDetector::new(stall_ms);
    let mut rng = ChaCha20Rng::seed_from_u64(seed);
    let mut scores = ScoreTracker::default();
    let mut fair: Option<FairnessTracker> = None;
    let mut ticker = tokio::time::interval(Duration::from_millis(200));
    let mut ticks = 0u32;
    loop {
        tokio::select! {
            _ = ticker.tick() => {
                if stall.stalled(clock.now_ms()) {
                    out.failures.push(Failure::new(Check::Stall, format!("no view for more than {stall_ms} ms")));
                    return out;
                }
                ticks += 1;
                if ticks.is_multiple_of(10) {
                    let _ = ws.send(Message::Text(json!({"type": "Ping"}).to_string())).await;
                }
            }
            msg = ws.next() => {
                let text = match msg {
                    Some(Ok(Message::Text(t))) => t,
                    Some(Ok(Message::Close(_))) | None => {
                        out.failures.push(Failure::new(Check::Stall, "connection closed before GameOver"));
                        return out;
                    }
                    Some(Ok(_)) => continue,
                    Some(Err(e)) => {
                        out.failures.push(Failure::new(Check::Stall, format!("websocket error: {e}")));
                        return out;
                    }
                };
                match parse_in(&text) {
                    Ok(Some(In::View(vm))) => {
                        stall.on_view(clock.now_ms());
                        let f = fair.get_or_insert_with(|| FairnessTracker::new(vm.view.seat));
                        f.anchor(&vm.view);
                        let mut over = false;
                        for ev in &vm.events {
                            out.failures.extend(f.on_event(ev));
                            match ev {
                                Event::RoundScored { result } => out.failures.extend(scores.on_round_scored(result)),
                                Event::GameOver { result } => {
                                    out.failures.extend(scores.on_game_over(result));
                                    out.final_result = Some(result.clone());
                                    over = true;
                                }
                                _ => {}
                            }
                        }
                        out.failures.extend(f.on_view(&vm.view));
                        out.failures.extend(scores.check_view(&vm.view));
                        if over {
                            out.failures.extend(f.finish());
                            if vm.view.final_result != out.final_result {
                                out.failures.push(Failure::new(Check::Scores, "view.final_result differs from GameOver event"));
                            }
                            out.audits = f.reveals();
                            return out;
                        }
                        if let Some(action) = ai::decide(&vm.view, &mut rng) {
                            if let Err(e) = send_act(&mut ws, &action).await {
                                out.failures.push(Failure::new(Check::Stall, format!("send failed: {e}")));
                                return out;
                            }
                        }
                    }
                    Ok(Some(In::Error(e))) => {
                        out.server_errors += 1;
                        eprintln!("server error {}: {}", e.code, e.message);
                    }
                    Ok(None) => {}
                    Err(e) => out.failures.push(Failure::new(Check::Setup, format!("unparseable server message: {e}"))),
                }
            }
        }
    }
}

async fn send_act<S>(ws: &mut S, action: &Action) -> anyhow::Result<()>
where
    S: futures_util::Sink<Message> + Unpin,
    S::Error: std::error::Error + Send + Sync + 'static,
{
    let msg = json!({"type": "Act", "payload": {"action": action}});
    ws.send(Message::Text(msg.to_string())).await?;
    Ok(())
}

/// Check 5: exactly one `games` row for the room, with the final scores.
async fn check_persistence(pool: &PgPool, room: Uuid, fr: &FinalResult) -> Vec<Failure> {
    let fail = |d: String| vec![Failure::new(Check::Persistence, d)];
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        let rows = sqlx::query("SELECT seats, scores FROM games WHERE room_id = $1").bind(room).fetch_all(pool).await;
        match rows {
            Err(e) => return fail(format!("db query: {e}")),
            Ok(rows) if rows.len() == 1 => {
                let scores: Result<Value, _> = rows[0].try_get("scores");
                let seats: Result<Value, _> = rows[0].try_get("seats");
                return match (scores, seats) {
                    (Ok(s), Ok(seats)) => {
                        let mut out = Vec::new();
                        if s != json!(fr.scores) {
                            out.push(Failure::new(Check::Persistence, format!("row scores {s} != final {:?}", fr.scores)));
                        }
                        if seats.as_array().map(Vec::len) != Some(4) {
                            out.push(Failure::new(Check::Persistence, "row seats is not a 4-element array"));
                        }
                        out
                    }
                    _ => fail("row columns unreadable".into()),
                };
            }
            Ok(rows) if rows.len() > 1 => return fail(format!("{} rows for one room", rows.len())),
            Ok(_) => {
                if Instant::now() > deadline {
                    return fail("no games row within 5 s".into());
                }
                tokio::time::sleep(Duration::from_millis(250)).await;
            }
        }
    }
}

/// Plays one full game (one private room) and returns its report.
pub async fn run_game(o: &Opts, index: u64) -> GameReport {
    let start = Instant::now();
    let mut rep = GameReport { room_id: None, finished: false, failures: vec![], duration_s: 0.0, audits: 0, server_errors: 0 };
    let http = reqwest::Client::new();
    let (room, tokens) = match setup(&http, o).await {
        Ok(x) => x,
        Err(e) => {
            rep.failures.push(Failure::new(Check::Setup, format!("{e:#}")));
            rep.duration_s = start.elapsed().as_secs_f64();
            return rep;
        }
    };
    rep.room_id = Some(room);
    let seed_base = o.seed.wrapping_add(index.wrapping_mul(1000));
    let clients = tokens.iter().enumerate().map(|(i, t)| {
        play_client(ws_url(&o.base_url, t, room), seed_base.wrapping_add(i as u64), o.stall_ms)
    });
    let outcomes = match timeout(Duration::from_secs(o.game_timeout_s), futures_util::future::join_all(clients)).await {
        Ok(v) => v,
        Err(_) => {
            rep.failures.push(Failure::new(Check::Stall, format!("no GameOver within {} s", o.game_timeout_s)));
            rep.duration_s = start.elapsed().as_secs_f64();
            return rep;
        }
    };
    let mut finals = Vec::new();
    for oc in outcomes {
        rep.failures.extend(oc.failures);
        rep.audits += oc.audits;
        rep.server_errors += oc.server_errors;
        if let Some(f) = oc.final_result {
            finals.push(f);
        }
    }
    rep.duration_s = start.elapsed().as_secs_f64();
    rep.finished = finals.len() == o.clients;
    if let Some(first) = finals.first() {
        if finals.iter().any(|f| f != first) {
            rep.failures.push(Failure::new(Check::Scores, "clients disagree on the final result"));
        }
        if let Some(pool) = &o.db {
            rep.failures.extend(check_persistence(pool, room, first).await);
        }
    }
    rep
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn ws_url_maps_scheme() {
        let id = Uuid::nil();
        assert_eq!(ws_url("http://localhost:8080/", "T", id), format!("ws://localhost:8080/ws?token=T&room_id={id}"));
        assert_eq!(ws_url("https://x.io", "T", id), format!("wss://x.io/ws?token=T&room_id={id}"));
    }

    #[test]
    fn server_messages_parse() {
        let e = parse_in(r#"{"type":"Error","payload":{"code":"X","message":"m"}}"#).expect("error");
        assert!(matches!(e, Some(In::Error(_))));
        let o = parse_in(r#"{"type":"RoomState","payload":{"anything":1}}"#).expect("other");
        assert!(o.is_none());
    }
}
