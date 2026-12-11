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
    /// Shared HTTP client (one connection pool for the whole run).
    pub http: reqwest::Client,
    /// Per-decision probability that a soak client drops its socket and rejoins.
    pub drop: f64,
    /// Round at which the second soak client (index 1) leaves for good.
    pub leave_at: Option<u8>,
}

#[derive(Deserialize)]
#[serde(tag = "type", content = "payload")]
#[allow(clippy::large_enum_variant)] // one short-lived value per frame
pub(crate) enum In {
    View(ViewIn),
    Error(ErrorIn),
}

/// Parses a server frame; frames other than `View` and `Error` are ignored (`None`).
pub(crate) fn parse_in(text: &str) -> Result<Option<In>, serde_json::Error> {
    let v: Value = serde_json::from_str(text)?;
    match v["type"].as_str() {
        Some("View" | "Error") => serde_json::from_value(v).map(Some),
        _ => Ok(None),
    }
}

#[derive(Deserialize)]
pub(crate) struct ViewIn {
    pub(crate) view: PlayerView,
    pub(crate) events: Vec<Event>,
    /// Milliseconds left of the human turn when the view was sent (AD28).
    #[serde(default)]
    pub(crate) deadline_ms: Option<u32>,
}

#[derive(Deserialize)]
pub(crate) struct ErrorIn {
    pub(crate) code: String,
    pub(crate) message: String,
}


/// Per-seat state of checks 2-4 (hidden info, fairness audit, scores), shared by the soak
/// client and the simbots so both apply identical verdicts.
pub(crate) struct Checker {
    fair: Option<FairnessTracker>,
    scores: ScoreTracker,
    resync: bool,
    pub(crate) failures: Vec<Failure>,
    pub(crate) final_result: Option<FinalResult>,
    pub(crate) audits: u32,
}

impl Checker {
    pub(crate) fn new() -> Self {
        Checker { fair: None, scores: ScoreTracker::default(), resync: false, failures: vec![], final_result: None, audits: 0 }
    }

    /// The next view follows a rejoin: events of the away period are gone.
    pub(crate) fn mark_resync(&mut self) {
        self.resync = true;
    }

    /// Runs every check on one view; returns true when the view ends the game.
    pub(crate) fn on_view(&mut self, vm: &ViewIn) -> bool {
        let f = self.fair.get_or_insert_with(|| FairnessTracker::new(vm.view.seat));
        f.anchor(&vm.view);
        if self.resync && vm.events.is_empty() {
            f.resync(&vm.view);
            self.scores.resync(&vm.view);
        }
        self.resync = false;
        let mut over = false;
        for ev in &vm.events {
            self.failures.extend(f.on_event(ev));
            match ev {
                Event::RoundScored { result } => self.failures.extend(self.scores.on_round_scored(result)),
                Event::GameOver { result } => {
                    self.failures.extend(self.scores.on_game_over(result));
                    self.final_result = Some(result.clone());
                    over = true;
                }
                _ => {}
            }
        }
        self.failures.extend(f.on_view(&vm.view));
        self.failures.extend(self.scores.check_view(&vm.view));
        if over {
            self.failures.extend(f.finish());
            if vm.view.final_result != self.final_result {
                self.failures.push(Failure::new(Check::Scores, "view.final_result differs from GameOver event"));
            }
            self.audits = f.reveals();
        }
        over
    }
}

/// What one client saw.
struct ClientOutcome {
    failures: Vec<Failure>,
    final_result: Option<FinalResult>,
    audits: u32,
    server_errors: u32,
    left: bool,
    drops: u32,
}

pub(crate) fn ws_url(base: &str, token: &str, room: Uuid) -> String {
    let base = base.trim_end_matches('/');
    let ws = if let Some(rest) = base.strip_prefix("https://") {
        format!("wss://{rest}")
    } else if let Some(rest) = base.strip_prefix("http://") {
        format!("ws://{rest}")
    } else {
        base.to_string()
    };
    // tokio-tungstenite tries `::1` first and the Windows refusal takes ~2 s, long enough to miss round 1.
    let ws = ws.replacen("//localhost", "//127.0.0.1", 1);
    format!("{ws}/ws?token={token}&room_id={room}")
}

pub(crate) async fn data_of(resp: reqwest::Response, what: &str) -> anyhow::Result<Value> {
    let status = resp.status();
    let body: Value = resp.json().await.with_context(|| format!("{what}: bad JSON"))?;
    if !status.is_success() {
        bail!("{what}: HTTP {status}: {}", body["error"]);
    }
    Ok(body["data"].clone())
}

pub(crate) async fn register(http: &reqwest::Client, o: &Opts) -> anyhow::Result<String> {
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
    // D62: a private room never fills with bots early; the host starts it now. With four humans it
    // has already started and the call is refused, which is fine.
    if tokens.len() < 4 {
        let _ = http.post(format!("{}/api/rooms/{room}/start", o.base_url)).bearer_auth(&tokens[0]).send().await;
    }
    Ok((room, tokens))
}

/// True when a setup error means the bot-fill timer won the race for a seat.
fn is_room_full(e: &anyhow::Error) -> bool {
    let s = format!("{e:#}");
    s.contains("ROOM_FULL") || s.contains("GAME_STARTED")
}

/// [`setup`] with up to three attempts on `ROOM_FULL`/`GAME_STARTED`; a retry is setup noise,
/// not a failure (counted in `retries`).
async fn setup_with_retry(http: &reqwest::Client, o: &Opts, retries: &mut u32) -> anyhow::Result<(Uuid, Vec<String>)> {
    let mut attempt = 0;
    loop {
        match setup(http, o).await {
            Err(e) if is_room_full(&e) && attempt < 3 => {
                attempt += 1;
                *retries += 1;
            }
            other => return other,
        }
    }
}

/// Per-client behaviour: random socket drops and an explicit Leave (M6-T5).
#[derive(Clone, Copy, Debug, Default)]
struct Plan {
    /// Probability of dropping the socket instead of sending an action.
    drop: f64,
    /// Round at which this client sends Leave.
    leave_at: Option<u8>,
}

pub(crate) type Ws = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

/// Opens the socket, retrying briefly (a rejoin right after a drop can race the server).
pub(crate) async fn open_ws(url: &str) -> Result<Ws, String> {
    let mut last = String::new();
    for _ in 0..5 {
        match connect_async(url).await {
            Ok((ws, _)) => return Ok(ws),
            Err(e) => last = e.to_string(),
        }
        tokio::time::sleep(Duration::from_millis(200)).await;
    }
    Err(last)
}

async fn play_client(url: String, seed: u64, stall_ms: u64, plan: Plan) -> ClientOutcome {
    let mut out = ClientOutcome { failures: vec![], final_result: None, audits: 0, server_errors: 0, left: false, drops: 0 };
    let mut ws = match open_ws(&url).await {
        Ok(ws) => ws,
        Err(e) => {
            out.failures.push(Failure::new(Check::Setup, format!("ws connect: {e}")));
            return out;
        }
    };
    let clock = SystemClock::new();
    let mut stall = StallDetector::new(stall_ms);
    let mut rng = ChaCha20Rng::seed_from_u64(seed);
    let mut checker = Checker::new();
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
                        let over = checker.on_view(&vm);
                        out.failures.append(&mut checker.failures);
                        if over {
                            out.final_result = checker.final_result.take();
                            out.audits = checker.audits;
                            return out;
                        }
                        if plan.leave_at.is_some_and(|r| vm.view.round >= r) {
                            let _ = ws.send(Message::Text(json!({"type": "Leave"}).to_string())).await;
                            let _ = ws.close(None).await;
                            out.left = true;
                            return out;
                        }
                        if let Some(action) = ai::decide(&vm.view, &mut rng) {
                            if plan.drop > 0.0 && rng.gen_bool(plan.drop.min(1.0)) {
                                let _ = ws.close(None).await;
                                out.drops += 1;
                                tokio::time::sleep(Duration::from_millis(rng.gen_range(100..1500))).await;
                                ws = match open_ws(&url).await {
                                    Ok(w) => w,
                                    Err(e) => {
                                        out.failures.push(Failure::new(Check::Setup, format!("rejoin: {e}")));
                                        return out;
                                    }
                                };
                                stall = StallDetector::new(stall_ms);
                                checker.mark_resync();
                            } else if let Err(e) = send_act(&mut ws, &action).await {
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

pub(crate) async fn send_act<S>(ws: &mut S, action: &Action) -> anyhow::Result<()>
where
    S: futures_util::Sink<Message> + Unpin,
    S::Error: std::error::Error + Send + Sync + 'static,
{
    let msg = json!({"type": "Act", "payload": {"action": action}});
    ws.send(Message::Text(msg.to_string())).await?;
    Ok(())
}

/// Check 5: exactly one `games` row for the room, with the final scores.
pub(crate) async fn check_persistence(pool: &PgPool, room: Uuid, fr: &FinalResult) -> Vec<Failure> {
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
    let mut rep = GameReport { room_id: None, finished: false, failures: vec![], duration_s: 0.0, audits: 0, server_errors: 0, drops: 0, leaves: 0, setup_retries: 0 };
    let http = o.http.clone();
    let (room, tokens) = match setup_with_retry(&http, o, &mut rep.setup_retries).await {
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
        let plan = Plan { drop: o.drop, leave_at: if i == 1 { o.leave_at } else { None } };
        play_client(ws_url(&o.base_url, t, room), seed_base.wrapping_add(i as u64), o.stall_ms, plan)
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
        rep.drops += oc.drops;
        rep.leaves += usize::from(oc.left);
        if let Some(f) = oc.final_result {
            finals.push(f);
        }
    }
    rep.duration_s = start.elapsed().as_secs_f64();
    rep.finished = finals.len() + rep.leaves == o.clients;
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
        assert_eq!(ws_url("http://localhost:8080/", "T", id), format!("ws://127.0.0.1:8080/ws?token=T&room_id={id}"));
        assert_eq!(ws_url("https://x.io", "T", id), format!("wss://x.io/ws?token=T&room_id={id}"));
    }

    #[test]
    fn room_full_is_recognised_for_retry() {
        assert!(is_room_full(&anyhow!("join room: HTTP 409 Conflict: {{\"code\":\"ROOM_FULL\"}}")));
        assert!(!is_room_full(&anyhow!("join room: HTTP 401")));
    }

    #[test]
    fn server_messages_parse() {
        let e = parse_in(r#"{"type":"Error","payload":{"code":"X","message":"m"}}"#).expect("error");
        assert!(matches!(e, Some(In::Error(_))));
        let o = parse_in(r#"{"type":"RoomState","payload":{"anything":1}}"#).expect("other");
        assert!(o.is_none());
    }
}
