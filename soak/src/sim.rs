//! Network side of the simbots (AD47): human-like WebSocket clients built on the soak client.
//! Actions come from `ai::decide`; [`crate::human`] only decides when and whether to send them.
use crate::checks::{Check, Clock, Failure, StallDetector, SystemClock};
use crate::client::{check_persistence, data_of, open_ws, parse_in, send_act, ws_url, Checker, In};
use crate::human::{
    decision_key, decision_kind, plan_decision, plan_drop, plan_leave, trick_lost_to_other, DecisionKey, DropPlan,
    HumanProfile, PhraseGate, Timing, Trigger,
};
use crate::report::{percentile, GameReport};
use anyhow::{anyhow, bail, Context};
use futures_util::{SinkExt, StreamExt};
use game_core::ai;
use game_core::{Action, FinalResult};
use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha20Rng;
use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use sqlx::PgPool;
use std::collections::HashSet;
use std::path::PathBuf;
use std::time::{Duration, Instant};
use tokio::sync::Mutex;
use tokio::time::timeout;
use tokio_tungstenite::tungstenite::Message;
use uuid::Uuid;

/// First names for simbot accounts (D44: `sim_<firstname>`).
const NAMES: [&str; 16] = [
    "layla", "omar", "noor", "karim", "salma", "yusuf", "hana", "tariq", "rania", "zaid", "dina", "faris", "mona", "samir", "lina", "adel",
];

/// An error frame this soon after our send, with this little time left, is a late reject.
const LATE_REJECT_WINDOW: Duration = Duration::from_secs(3);
/// (No `deadline_ms` at all means the server itself was about to act, e.g. an Away turn after a rejoin.)
const LATE_REJECT_REMAINING_MS: u32 = 1_000;
/// A rejoin counts as "just rejoined" for this long (the Away-turn race of a late reject).
const REJOIN_WINDOW: Duration = Duration::from_secs(15);

/// One persisted simbot login (local test data, never a real person).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct Account {
    /// Login email.
    pub email: String,
    /// Login password.
    pub password: String,
    /// Display name, `sim_<firstname>` (D44).
    pub username: String,
}

/// The account name for pool slot `n`: `sim_layla`, ..., `sim_adel`, then `sim_layla2`, ...
pub fn username_for(n: usize) -> String {
    let base = format!("sim_{}", NAMES[n % NAMES.len()]);
    match n / NAMES.len() {
        0 => base,
        k => format!("{base}{}", k + 1),
    }
}

struct PoolState {
    accounts: Vec<Account>,
    free: Vec<usize>,
}

/// The persistent pool in `.online/simbots.json`; games lease accounts so that two games in
/// flight never share one.
pub struct AccountPool {
    path: PathBuf,
    state: Mutex<PoolState>,
}

impl AccountPool {
    /// Loads the pool file (missing file = empty pool); the first `skip` accounts are never leased,
    /// so concurrent processes can use disjoint accounts.
    pub fn load(path: PathBuf, skip: usize) -> anyhow::Result<Self> {
        let accounts: Vec<Account> = match std::fs::read_to_string(&path) {
            Ok(s) => serde_json::from_str(&s).with_context(|| format!("{}: bad JSON", path.display()))?,
            Err(e) if e.kind() == std::io::ErrorKind::NotFound => vec![],
            Err(e) => return Err(e.into()),
        };
        let free = (skip.min(accounts.len())..accounts.len()).rev().collect();
        Ok(AccountPool { path, state: Mutex::new(PoolState { accounts, free }) })
    }

    fn persist(&self, accounts: &[Account]) -> anyhow::Result<()> {
        if let Some(dir) = self.path.parent() {
            std::fs::create_dir_all(dir)?;
        }
        std::fs::write(&self.path, serde_json::to_string_pretty(accounts)?)?;
        Ok(())
    }

    /// Leases `k` accounts, creating (unregistered) entries when the free list runs short.
    pub async fn lease(&self, k: usize) -> anyhow::Result<Vec<(usize, Account)>> {
        let mut st = self.state.lock().await;
        let mut out = Vec::new();
        for _ in 0..k {
            let i = match st.free.pop() {
                Some(i) => i,
                None => {
                    let n = st.accounts.len();
                    let name = username_for(n);
                    let tag = format!("{:08x}", rand::thread_rng().gen::<u32>());
                    st.accounts.push(Account { email: format!("{name}@example.com"), password: format!("pw-{tag}-sim"), username: name });
                    self.persist(&st.accounts)?;
                    n
                }
            };
            out.push((i, st.accounts[i].clone()));
        }
        Ok(out)
    }

    /// Returns leased accounts to the pool.
    pub async fn release(&self, idx: &[usize]) {
        self.state.lock().await.free.extend(idx.iter().copied());
    }

    /// Replaces slot `i` (after a username collision) and saves the file.
    pub async fn update(&self, i: usize, a: Account) -> anyhow::Result<()> {
        let mut st = self.state.lock().await;
        st.accounts[i] = a;
        self.persist(&st.accounts)
    }

    /// All known accounts.
    pub async fn all(&self) -> Vec<Account> {
        self.state.lock().await.accounts.clone()
    }
}

fn token_of(data: &Value, what: &str) -> anyhow::Result<String> {
    data["tokens"]["access_token"].as_str().map(str::to_string).ok_or_else(|| anyhow!("{what}: no access_token"))
}


/// What a simbot needs to log in again: access tokens expire after 15 minutes, so every rejoin
/// takes a fresh one (as a real client's refresh would).
#[derive(Clone)]
struct Relogin {
    http: reqwest::Client,
    base: String,
    email: String,
    password: String,
    room: Uuid,
}

impl Relogin {
    async fn url(&self) -> anyhow::Result<String> {
        let resp = self.http.post(format!("{}/auth/login", self.base)).json(&json!({"email": self.email, "password": self.password})).send().await?;
        let token = token_of(&data_of(resp, "relogin").await?, "relogin")?;
        Ok(ws_url(&self.base, &token, self.room))
    }
}
/// Logs the account in, registering it first when the login is rejected. A taken username gets
/// a numeric suffix (stored back into the pool).
pub async fn login_or_register(http: &reqwest::Client, base: &str, pool: &AccountPool, i: usize, mut a: Account) -> anyhow::Result<String> {
    let resp = http.post(format!("{base}/auth/login")).json(&json!({"email": a.email, "password": a.password})).send().await?;
    if resp.status().is_success() {
        return token_of(&data_of(resp, "login").await?, "login");
    }
    for attempt in 0..6 {
        let body = json!({"username": a.username, "email": a.email, "password": a.password});
        let resp = http.post(format!("{base}/auth/register")).json(&body).send().await?;
        match data_of(resp, "register").await {
            Ok(d) => {
                pool.update(i, a).await?;
                return token_of(&d, "register");
            }
            Err(e) if format!("{e:#}").contains("Username already taken") => {
                a.username = format!("{}{}", a.username.trim_end_matches(|c: char| c.is_ascii_digit()), attempt + 2);
            }
            Err(e) => return Err(e.context(format!("cannot log in or register {}", a.email))),
        }
    }
    bail!("no free username for {}", a.email)
}

/// Settings shared by every simbot game of a run.
#[derive(Clone)]
pub struct SimOpts {
    /// Server base URL.
    pub base_url: String,
    /// Stall limit override (ms); `None` = `max(60 s, 2 * (turn + 10 s preview + 5 s next round))`.
    pub stall_ms: Option<u64>,
    /// Seconds a whole game may take.
    pub game_timeout_s: u64,
    /// Base RNG seed.
    pub seed: u64,
    /// Database for the persistence check, if configured.
    pub db: Option<PgPool>,
    /// Shared HTTP client.
    pub http: reqwest::Client,
    /// Behaviour of every simbot.
    pub profile: HumanProfile,
    /// Turn length for rooms we create (5, 10, 15 or 30).
    pub turn_seconds: u16,
    /// Print the `INVITE` line to stdout (host mode) instead of stderr.
    pub invite_to_stdout: bool,
}

/// How a game's seats are filled.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Mode {
    /// The first simbot creates a private room and the others join it by code.
    Host,
    /// Every simbot joins the room with this invite code (a person created it).
    Code(String),
    /// Every simbot Quick Joins (needs beta access).
    Quick,
}

/// What the simbots of one game did, beyond the soak [`GameReport`].
#[derive(Default, Clone, Debug)]
pub struct SimStats {
    /// Milliseconds from view receipt to the action being sent.
    pub think_ms: Vec<u64>,
    /// Decisions deliberately left to the server's safe action.
    pub sit_outs: u32,
    /// Rejected actions sent within a second of the deadline (not failures).
    pub late_rejects: u32,
    /// Socket drops (short and long).
    pub drops: u32,
    /// Drops that crossed the 60 s takeover.
    pub long_drops: u32,
    /// Simbots that left for good.
    pub leaves: u32,
    /// Games where at least one client saw `GameOver`.
    pub games_observed: u32,
    /// Unexpected socket losses (each failed its game).
    pub socket_losses: u32,
    /// Rejoins after a deliberate drop that found no room (the exposure to the close race).
    pub rejoins_no_room: u32,
    /// Phrases sent.
    pub phrases: u32,
    /// Non-failure oddities (fewer seated than asked, ...).
    pub warnings: Vec<String>,
}

impl SimStats {
    fn absorb(&mut self, o: &SimOutcome) {
        self.think_ms.extend(&o.think_ms);
        self.sit_outs += o.sit_outs;
        self.late_rejects += o.late_rejects;
        self.drops += o.drops;
        self.long_drops += o.long_drops;
        self.leaves += u32::from(o.left);
        self.socket_losses += o.losses;
        self.rejoins_no_room += u32::from(o.ended_away);
        self.phrases += o.phrases;
    }

    /// Merges another game's stats.
    pub fn merge(&mut self, o: SimStats) {
        self.think_ms.extend(o.think_ms);
        self.sit_outs += o.sit_outs;
        self.late_rejects += o.late_rejects;
        self.drops += o.drops;
        self.long_drops += o.long_drops;
        self.leaves += o.leaves;
        self.games_observed += o.games_observed;
        self.socket_losses += o.socket_losses;
        self.rejoins_no_room += o.rejoins_no_room;
        self.phrases += o.phrases;
        self.warnings.extend(o.warnings);
    }
}

/// The `sim` block of the simbots output.
#[derive(Serialize, Debug)]
pub struct SimSummary {
    /// Median think time (ms).
    pub think_ms_p50: u64,
    /// 95th percentile think time (ms).
    pub think_ms_p95: u64,
    /// Deliberate sit-outs.
    pub sit_outs: u32,
    /// Late rejects.
    pub late_rejects: u32,
    /// Socket drops.
    pub drops: u32,
    /// Drops longer than the 60 s takeover.
    pub long_drops: u32,
    /// Simbots that left for good.
    pub leaves: u32,
    /// Phrases sent.
    pub phrases: u32,
    /// Unexpected socket losses.
    pub socket_losses: u32,
    /// Rejoins that found no room.
    pub rejoins_no_room: u32,
    /// Warnings.
    pub warnings: Vec<String>,
}

impl SimStats {
    /// Aggregates into the printed block.
    pub fn summary(&self) -> SimSummary {
        let mut t: Vec<f64> = self.think_ms.iter().map(|&v| v as f64).collect();
        t.sort_by(f64::total_cmp);
        SimSummary {
            think_ms_p50: percentile(&t, 50.0) as u64,
            think_ms_p95: percentile(&t, 95.0) as u64,
            sit_outs: self.sit_outs,
            late_rejects: self.late_rejects,
            drops: self.drops,
            long_drops: self.long_drops,
            leaves: self.leaves,
            phrases: self.phrases,
            socket_losses: self.socket_losses,
            rejoins_no_room: self.rejoins_no_room,
            warnings: self.warnings.clone(),
        }
    }
}

/// What the client does with the planned decision when a new view arrives.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Step {
    /// The view repeats the decision already planned: leave the plan alone.
    Keep,
    /// No decision is due any more: drop any pending action.
    Clear,
    /// A different decision is due: cancel any pending action and plan afresh.
    Plan,
}

/// Pure core of the stale-action rule: a pending action belongs to `planned` and must never be
/// sent for another decision (e.g. after the server applied its safe action or a trick was won).
pub fn reconcile(planned: Option<&DecisionKey>, now: Option<&DecisionKey>) -> Step {
    match (planned, now) {
        (_, None) => Step::Clear,
        (Some(p), Some(k)) if p == k => Step::Keep,
        _ => Step::Plan,
    }
}


/// True when a rejected action is the documented race with a server-driven action, not a defect:
/// the code is `NotYourTurn` or `WrongPhase` (AD50), the error came soon after our send, and either
/// the human deadline had at most 1 s left, or the seat had no human deadline at all because we
/// rejoined at most [`REJOIN_WINDOW`] ago during an Away turn (AD27: the scheduled safe action keeps
/// its kind, so it may fire before our input arrives).
pub fn is_late_reject(code: &str, since_send: Duration, remaining_ms: Option<u32>, since_rejoin: Option<Duration>) -> bool {
    matches!(code, "NotYourTurn" | "WrongPhase")
        && since_send <= LATE_REJECT_WINDOW
        && match remaining_ms {
            Some(r) => r <= LATE_REJECT_REMAINING_MS,
            None => since_rejoin.is_some_and(|d| d <= REJOIN_WINDOW),
        }
}

/// Whether a room whose simbots saw no `GameOver` must still have exactly one `games` row (AD50):
/// some simbot was away when the game ended and not every simbot left for good.
pub fn needs_row_check(have_final: bool, ended_away: usize, left: usize, seated: usize) -> bool {
    !have_final && ended_away > 0 && left < seated
}

/// A simbot that was connected for the whole game must have audited every round's reveal (AD38);
/// only drops, reconnects and Leave may explain fewer. Returns the failure detail if not.
pub fn missing_audits(drops: u32, reconnects: u32, audits: u32, total_rounds: u32) -> Option<String> {
    (drops == 0 && reconnects == 0 && audits != total_rounds)
        .then(|| format!("{audits} of {total_rounds} commit-reveal audits with no disconnect to explain the gap"))
}
#[derive(Default)]
struct SimOutcome {
    failures: Vec<Failure>,
    final_result: Option<FinalResult>,
    audits: u32,
    server_errors: u32,
    left: bool,
    /// The game ended while this simbot was away (rejoin found no room): legitimate, not a failure.
    ended_away: bool,
    /// Unexpected socket losses that were reconnected.
    reconnects: u32,
    /// Unexpected socket losses (each one fails the game).
    losses: u32,
    drops: u32,
    long_drops: u32,
    sit_outs: u32,
    late_rejects: u32,
    phrases: u32,
    think_ms: Vec<u64>,
    /// Diagnostics: socket losses and the per-simbot audit summary.
    notes: Vec<String>,
    /// Total time spent in deliberate drops.
    away_s: u64,
}

struct Pending {
    at: Instant,
    action: Action,
    received: Instant,
    deadline_ms: Option<u32>,
}

async fn say(ws: &mut crate::client::Ws, id: &str) -> bool {
    ws.send(Message::Text(json!({"type": "Phrase", "payload": {"phrase": id}}).to_string())).await.is_ok()
}

/// One simbot: the soak client loop plus human timing, drops, leaving and phrases.
async fn play_sim_client(url: String, relogin: Relogin, seed: u64, stall_ms: u64, turn: Duration, profile: HumanProfile) -> SimOutcome {
    let mut out = SimOutcome::default();
    let mut ws = match open_ws(&url).await {
        Ok(ws) => ws,
        Err(e) => {
            out.failures.push(Failure::new(Check::Setup, format!("ws connect: {e}")));
            return out;
        }
    };
    let clock = SystemClock::new();
    let mut stall = StallDetector::new(stall_ms);
    let mut plan_rng = ChaCha20Rng::seed_from_u64(seed);
    let mut ai_rng = ChaCha20Rng::seed_from_u64(seed ^ 0xA1_A1_A1_A1);
    let leave_at = plan_leave(&profile, &mut plan_rng);
    let mut gate = PhraseGate::default();
    let mut checker = Checker::new();
    let mut planned: Option<DecisionKey> = None;
    let mut pending: Option<Pending> = None;
    let mut last_send: Option<(Instant, Option<u32>)> = None;
    let mut greeted = false;
    let mut last_view: Option<(Instant, u8, String)> = None;
    let mut loss_note: Option<usize> = None;
    let mut ticker = tokio::time::interval(Duration::from_millis(200));
    ticker.set_missed_tick_behavior(tokio::time::MissedTickBehavior::Skip);
    let mut ticks = 0u32;
    let mut last_rejoin: Option<Instant> = None;
    let mut connected_at = Instant::now();
    let mut last_rx: Option<Instant> = None;
    loop {
        let fire_at = pending.as_ref().map_or_else(|| tokio::time::Instant::now() + Duration::from_secs(3600), |p| tokio::time::Instant::from_std(p.at));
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
            _ = tokio::time::sleep_until(fire_at), if pending.is_some() => {
                let Some(p) = pending.take() else { continue };
                planned = None;
                match plan_drop(&profile, &mut plan_rng) {
                    DropPlan::None => {
                        let now = Instant::now();
                        out.think_ms.push(u64::try_from(now.saturating_duration_since(p.received).as_millis()).unwrap_or(u64::MAX));
                        let remaining = p.deadline_ms.map(|d| d.saturating_sub(u32::try_from(now.saturating_duration_since(p.received).as_millis()).unwrap_or(u32::MAX)));
                        last_send = Some((now, remaining));
                        if let Err(e) = send_act(&mut ws, &p.action).await {
                            out.failures.push(Failure::new(Check::Stall, format!("send failed: {e}")));
                            return out;
                        }
                    }
                    plan @ (DropPlan::Short(_) | DropPlan::Long(_)) => {
                        let (away, long) = match plan {
                            DropPlan::Long(d) => (d, true),
                            DropPlan::Short(d) => (d, false),
                            DropPlan::None => (Duration::ZERO, false),
                        };
                        let _ = ws.close(None).await;
                        out.drops += 1;
                        out.long_drops += u32::from(long);
                        out.away_s += away.as_secs();
                        tokio::time::sleep(away).await;
                        let reopened = match relogin.url().await {
                            Ok(u) => open_ws(&u).await,
                            Err(e) => Err(format!("{e:#}")),
                        };
                        ws = match reopened {
                            Ok(w) => w,
                            Err(e) => {
                                out.failures.push(Failure::new(Check::Setup, format!("rejoin: {e}")));
                                return out;
                            }
                        };
                        stall = StallDetector::new(stall_ms);
                        checker.mark_resync();
                        last_rejoin = Some(Instant::now());
                        connected_at = Instant::now();
                    }
                }
            }
            msg = ws.next() => {
                if matches!(msg, Some(Ok(_))) {
                    last_rx = Some(Instant::now());
                }
                let text = match msg {
                    Some(Ok(Message::Text(t))) => t,
                    lost @ (Some(Ok(Message::Close(_))) | None | Some(Err(_))) => {
                        // An unexpected socket loss: a real client reconnects, so do the same (at most 3 times), and report it.
                        let why = match lost {
                            Some(Err(e)) => format!("websocket error: {e}"),
                            _ => "connection closed before GameOver".to_string(),
                        };
                        let seen = last_view.as_ref().map_or_else(|| "no view yet".to_string(), |(t, r, p)| format!("last view {} ms ago in round {r} {p}", t.elapsed().as_millis()));
                        let sent = last_send.map_or_else(|| "nothing sent".to_string(), |(t, _)| format!("last send {} ms ago", t.elapsed().as_millis()));
                        let ms = |t: Option<Instant>| t.map_or_else(|| "never".to_string(), |t| format!("{} ms ago", t.elapsed().as_millis()));
                        out.losses += 1;
                        out.notes.push(format!(
                            "SOCKET LOSS room {} ({why}); {} ms since connect; {}; {seen}; {sent}; last frame received {}",
                            relogin.room,
                            connected_at.elapsed().as_millis(),
                            if out.drops > 0 { format!("after {} deliberate drop(s), last rejoin {}", out.drops, ms(last_rejoin)) } else { "no deliberate drop before".to_string() },
                            ms(last_rx),
                        ));
                        loss_note = Some(out.notes.len() - 1);
                        // AD50: every unexpected loss fails the game. The single reconnect below only completes the note.
                        out.failures.push(Failure::new(Check::Stall, format!("unexpected socket loss: {why}")));
                        if out.reconnects >= 1 {
                            return out;
                        }
                        out.reconnects += 1;
                        let reopened = match relogin.url().await {
                            Ok(u) => open_ws(&u).await,
                            Err(e) => Err(format!("{e:#}")),
                        };
                        ws = match reopened {
                            Ok(w) => w,
                            Err(e) => {
                                out.failures.push(Failure::new(Check::Stall, format!("{why}; reconnect failed: {e}")));
                                return out;
                            }
                        };
                        stall = StallDetector::new(stall_ms);
                        checker.mark_resync();
                        last_rejoin = Some(Instant::now());
                        connected_at = Instant::now();
                        planned = None;
                        pending = None;
                        continue;
                    }
                    Some(Ok(_)) => continue,
                };
                match parse_in(&text) {
                    Ok(Some(In::View(vm))) => {
                        let now = Instant::now();
                        if let Some(i) = loss_note.take() {
                            out.notes[i].push_str(" -> reconnected, game still running");
                        }
                        last_view = Some((now, vm.view.round, format!("{:?}", vm.view.phase)));
                        stall.on_view(clock.now_ms());
                        let over = checker.on_view(&vm);
                        out.failures.append(&mut checker.failures);
                        if over {
                            out.final_result = checker.final_result.take();
                            out.audits = checker.audits;
                            if let Some(d) = missing_audits(out.drops, out.reconnects, out.audits, u32::from(vm.view.total_rounds)) {
                                out.failures.push(Failure::new(Check::Fairness, d));
                            }
                            out.notes.push(format!("audits {}/{} drops {} (away {} s) reconnects {}", out.audits, vm.view.total_rounds, out.drops, out.away_s, out.reconnects));
                            if profile.phrases {
                                if let Some(id) = gate.pick(Trigger::GameOver, now, &mut plan_rng) {
                                    // Best effort: the room may already be closing.
                                    if say(&mut ws, id).await {
                                        out.phrases += 1;
                                    }
                                }
                            }
                            return out;
                        }
                        if profile.phrases {
                            let mut say_id = None;
                            if !greeted {
                                greeted = true;
                                say_id = gate.pick(Trigger::Seated, now, &mut plan_rng);
                            }
                            if say_id.is_none() && trick_lost_to_other(&vm.events, vm.view.seat) {
                                say_id = gate.pick(Trigger::TrickLostToOther, now, &mut plan_rng);
                            }
                            if let Some(id) = say_id {
                                if say(&mut ws, id).await {
                                    out.phrases += 1;
                                }
                            }
                        }
                        if leave_at.is_some_and(|r| vm.view.round >= r) {
                            let _ = ws.send(Message::Text(json!({"type": "Leave"}).to_string())).await;
                            let _ = ws.close(None).await;
                            out.left = true;
                            return out;
                        }
                        let key = decision_key(&vm.view);
                        let step = reconcile(planned.as_ref(), key.as_ref());
                        if step != Step::Keep {
                            // Whatever was planned for the previous decision is stale now.
                            let missed = planned.is_some();
                            pending = None;
                            planned = None;
                            if missed && profile.phrases {
                                if let Some(id) = gate.pick(Trigger::MissedDeadline, now, &mut plan_rng) {
                                    if say(&mut ws, id).await {
                                        out.phrases += 1;
                                    }
                                }
                            }
                        }
                        if step == Step::Plan {
                            if let (Some(kind), Some(action)) = (decision_kind(&vm.view), ai::decide(&vm.view, &mut ai_rng)) {
                                planned = key;
                                match plan_decision(&profile, kind, turn, vm.deadline_ms, &mut plan_rng) {
                                    Timing::SitOut => out.sit_outs += 1,
                                    Timing::ActAt(d) => {
                                        pending = Some(Pending { at: now + d, action, received: now, deadline_ms: vm.deadline_ms });
                                    }
                                }
                            }
                        }
                    }
                    Ok(Some(In::Error(e))) => {
                        if e.code == "NOT_IN_ROOM" && e.message.contains("no such room") && (out.drops > 0 || loss_note.is_some()) {
                            if let Some(i) = loss_note.take() {
                                // An unexpected loss (already a failure): only complete the note.
                                out.notes[i].push_str(" -> room gone");
                                return out;
                            }
                            out.ended_away = true;
                            out.notes.push(format!("audits {} drops {} (away {} s) reconnects {}; room gone on rejoin", checker.audits, out.drops, out.away_s, out.reconnects));
                            return out;
                        }
                        out.server_errors += 1;
                        let since_rejoin = last_rejoin.map(|t| t.elapsed());
                        let late = last_send.is_some_and(|(t, rem)| is_late_reject(&e.code, t.elapsed(), rem, since_rejoin));
                        if late {
                            out.late_rejects += 1;
                            let (t, rem) = last_send.unwrap_or((Instant::now(), None));
                            out.notes.push(format!("late reject {}: {} ms after our send, {rem:?} ms left", e.code, t.elapsed().as_millis()));
                        } else {
                            let ctx = last_send.map_or_else(|| "no action sent yet".to_string(), |(t, rem)| format!("{} ms after our send, {rem:?} ms were left", t.elapsed().as_millis()));
                            out.failures.push(Failure::new(Check::Setup, format!("server error {}: {} ({ctx})", e.code, e.message)));
                        }
                    }
                    Ok(None) => {}
                    Err(e) => out.failures.push(Failure::new(Check::Setup, format!("unparseable server message: {e}"))),
                }
            }
        }
    }
}

fn is_room_full(e: &anyhow::Error) -> bool {
    let s = format!("{e:#}");
    s.contains("ROOM_FULL") || s.contains("GAME_STARTED")
}

struct Seated {
    room: Uuid,
    turn_seconds: u16,
    invite: Option<String>,
}

async fn post(o: &SimOpts, token: &str, path: &str, body: Value, what: &str) -> anyhow::Result<Value> {
    let resp = o.http.post(format!("{}{path}", o.base_url.trim_end_matches('/'))).bearer_auth(token).json(&body).send().await?;
    data_of(resp, what).await
}

fn room_of(d: &Value) -> anyhow::Result<Uuid> {
    d["room_id"].as_str().and_then(|s| s.parse().ok()).ok_or_else(|| anyhow!("no room_id in response"))
}

/// Reserves one seat for `token` according to `mode`; `first` is true for the game's first simbot.
async fn seat_one(o: &SimOpts, mode: &Mode, token: &str, room: &Option<Seated>) -> anyhow::Result<Seated> {
    match mode {
        Mode::Host => match room {
            None => {
                let d = post(o, token, "/api/rooms", json!({"is_private": true, "turn_seconds": o.turn_seconds}), "create room").await?;
                Ok(Seated {
                    room: room_of(&d)?,
                    turn_seconds: o.turn_seconds,
                    invite: Some(d["invite_code"].as_str().ok_or_else(|| anyhow!("no invite_code"))?.to_string()),
                })
            }
            Some(r) => {
                let code = r.invite.clone().unwrap_or_default();
                post(o, token, &format!("/api/rooms/{}/join-by-code", r.room), json!({"invite_code": code}), "join room").await?;
                Ok(Seated { room: r.room, turn_seconds: r.turn_seconds, invite: r.invite.clone() })
            }
        },
        Mode::Code(code) => {
            let d = post(o, token, "/api/rooms/join-by-code", json!({"invite_code": code}), "join by code").await?;
            let turn = d["turn_seconds"].as_u64().and_then(|t| u16::try_from(t).ok()).unwrap_or(o.turn_seconds);
            Ok(Seated { room: room_of(&d)?, turn_seconds: turn, invite: Some(code.clone()) })
        }
        Mode::Quick => {
            let d = post(o, token, "/api/rooms/quick-join", json!({}), "quick join").await?;
            Ok(Seated { room: room_of(&d)?, turn_seconds: 10, invite: d["invite_code"].as_str().map(str::to_string) })
        }
    }
}

/// Plays one game with `sims` simbots and returns the soak-style report plus simbot stats.
pub async fn run_sim_game(o: &SimOpts, pool: &AccountPool, index: u64, mode: &Mode, sims: usize) -> (GameReport, SimStats) {
    let start = Instant::now();
    let mut rep = GameReport { room_id: None, finished: false, failures: vec![], duration_s: 0.0, audits: 0, server_errors: 0, drops: 0, leaves: 0, setup_retries: 0 };
    let mut stats = SimStats::default();
    let leased = match pool.lease(sims).await {
        Ok(l) => l,
        Err(e) => {
            rep.failures.push(Failure::new(Check::Setup, format!("accounts: {e:#}")));
            return (rep, stats);
        }
    };
    let idx: Vec<usize> = leased.iter().map(|(i, _)| *i).collect();
    let base = o.base_url.trim_end_matches('/').to_string();
    let mut tokens: Vec<(String, Account)> = Vec::new();
    for (i, a) in leased {
        let creds = a.clone();
        match login_or_register(&o.http, &base, pool, i, a).await {
            Ok(t) => tokens.push((t, creds)),
            Err(e) => rep.failures.push(Failure::new(Check::Setup, format!("{e:#}"))),
        }
    }
    let seed_base = o.seed.wrapping_add(index.wrapping_mul(1000));
    let mut handles = Vec::new();
    let mut rooms: Vec<Uuid> = Vec::new();
    let mut first: Option<Seated> = None;
    for (n, (t, acct)) in tokens.iter().enumerate() {
        match seat_one(o, mode, t, &first).await {
            Ok(s) => {
                if !rooms.contains(&s.room) {
                    rooms.push(s.room);
                }
                if first.is_none() {
                    if let (Mode::Host, Some(code)) = (mode, &s.invite) {
                        if o.invite_to_stdout {
                            println!("INVITE {code} ROOM {}", s.room);
                        } else {
                            eprintln!("game {index}: INVITE {code} ROOM {}", s.room);
                        }
                    }
                }
                let turn = Duration::from_secs(u64::from(s.turn_seconds));
                let stall = o.stall_ms.unwrap_or_else(|| 60_000u64.max(2 * (u64::from(s.turn_seconds) * 1000 + 15_000)));
                let url = ws_url(&o.base_url, t, s.room);
                let seed = seed_base.wrapping_add(n as u64);
                let profile = o.profile.clone();
                handles.push((s.room, tokio::spawn(play_sim_client(url, Relogin { http: o.http.clone(), base: base.clone(), email: acct.email.clone(), password: acct.password.clone(), room: s.room }, seed, stall, turn, profile))));
                if first.is_none() {
                    first = Some(s);
                }
            }
            Err(e) if is_room_full(&e) => stats.warnings.push(format!("simbot {n} not seated ({e:#}); bot-fill won the race")),
            Err(e) => rep.failures.push(Failure::new(Check::Setup, format!("{e:#}"))),
        }
    }
    // D62: a private table never fills with bots early, so the host simbot starts it with bots now.
    // With four humans it already started and the call is refused, which is fine.
    if let (Mode::Host, Some(f), Some((t, _))) = (mode, first.as_ref(), tokens.first()) {
        if handles.len() < 4 {
            let _ = post(o, t, &format!("/api/rooms/{}/start", f.room), json!({}), "start with bots").await;
        }
    }
    rep.room_id = rooms.first().copied();
    let seated = handles.len();
    let joined = futures_util::future::join_all(handles.into_iter().map(|(room, h)| async move { (room, h.await) }));
    let outcomes = match timeout(Duration::from_secs(o.game_timeout_s), joined).await {
        Ok(v) => v,
        Err(_) => {
            rep.failures.push(Failure::new(Check::Stall, format!("no GameOver within {} s", o.game_timeout_s)));
            rep.duration_s = start.elapsed().as_secs_f64();
            pool.release(&idx).await;
            return (rep, stats);
        }
    };
    let mut finals: Vec<(Uuid, FinalResult)> = Vec::new();
    let mut away_at_end = 0usize;
    // Per room: simbots seated, left for good, and away when the game ended.
    let mut per_room: std::collections::HashMap<Uuid, (usize, usize, usize)> = std::collections::HashMap::new();
    for (room, r) in outcomes {
        let oc = match r {
            Ok(oc) => oc,
            Err(e) => {
                rep.failures.push(Failure::new(Check::Stall, format!("simbot task panicked: {e}")));
                continue;
            }
        };
        for n in &oc.notes {
            eprintln!("game {index}: sim note: {n}");
        }
        stats.absorb(&oc);
        rep.failures.extend(oc.failures.clone());
        rep.audits += oc.audits;
        rep.server_errors += oc.server_errors;
        rep.drops += oc.drops;
        rep.leaves += usize::from(oc.left);
        away_at_end += usize::from(oc.ended_away);
        let e = per_room.entry(room).or_default();
        e.0 += 1;
        e.1 += usize::from(oc.left);
        e.2 += usize::from(oc.ended_away);
        if let Some(f) = oc.final_result {
            finals.push((room, f));
        }
    }
    rep.duration_s = start.elapsed().as_secs_f64();
    rep.finished = seated > 0 && finals.len() + rep.leaves + away_at_end == seated && rep.failures.iter().all(|f| f.check != Check::Setup);
    for room in &rooms {
        let (seated_here, left_here, away_here) = per_room.get(room).copied().unwrap_or_default();
        let have_final = finals.iter().any(|(r, _)| r == room);
        stats.games_observed += u32::from(have_final);
        if needs_row_check(have_final, away_here, left_here, seated_here) {
            if let Some(db) = &o.db {
                rep.failures.extend(check_one_game_row(db, *room).await);
            }
        }
        let mine: Vec<&FinalResult> = finals.iter().filter(|(r, _)| r == room).map(|(_, f)| f).collect();
        if let Some(first) = mine.first() {
            if mine.iter().any(|f| f != first) {
                rep.failures.push(Failure::new(Check::Scores, "clients disagree on the final result"));
            }
            if let Some(db) = &o.db {
                rep.failures.extend(check_persistence(db, *room, first).await);
            }
        }
    }
    if rep.failures.is_empty() {
        rep.finished = seated > 0 && finals.len() + rep.leaves + away_at_end == seated;
    }
    pool.release(&idx).await;
    (rep, stats)
}

/// A game no client saw end must still have exactly one `games` row (AD50); polls for 5 s.
async fn check_one_game_row(pool: &PgPool, room: Uuid) -> Vec<Failure> {
    let deadline = Instant::now() + Duration::from_secs(5);
    loop {
        match sqlx::query("SELECT 1 FROM games WHERE room_id = $1").bind(room).fetch_all(pool).await {
            Err(e) => return vec![Failure::new(Check::Persistence, format!("db query: {e}"))],
            Ok(rows) if rows.len() == 1 => return vec![],
            Ok(rows) if rows.len() > 1 => return vec![Failure::new(Check::Persistence, format!("{} rows for one room", rows.len()))],
            Ok(_) if Instant::now() > deadline => return vec![Failure::new(Check::Persistence, "game ended while every client was away, but no games row within 5 s")],
            Ok(_) => tokio::time::sleep(Duration::from_millis(250)).await,
        }
    }
}

/// Marks the given accounts as beta testers (D23/AD22) through the database; a test tool.
pub async fn grant_beta(db: &PgPool, emails: &[String]) -> anyhow::Result<u64> {
    let mut n = 0;
    let seen: HashSet<&String> = emails.iter().collect();
    for e in seen {
        n += sqlx::query("UPDATE users SET beta_access = true WHERE email = $1").bind(e).execute(db).await?.rows_affected();
    }
    Ok(n)
}

#[cfg(test)]
mod tests {
    use super::*;
    use game_core::{Phase, Seat};

    fn view_with(legal: Vec<Action>, hand: usize) -> game_core::PlayerView {
        let game = game_core::Game::new(game_core::GameConfig::default(), [1u8; 32]);
        let mut v = game.view(Seat::new(0).expect("seat"));
        v.phase = Phase::Playing { turn: Seat::new(0).expect("seat") };
        v.hand = game_core::deal([3u8; 32])[0].iter().copied().take(hand).collect();
        v.legal_actions = legal;
        v
    }

    #[test]
    fn stale_pending_action_is_cancelled_when_the_key_changes() {
        let c = game_core::deal([3u8; 32])[0].clone();
        let a = view_with(vec![Action::Play { card: c[0] }, Action::Play { card: c[1] }], 3);
        let b = view_with(vec![Action::Play { card: c[1] }], 2);
        let (ka, kb) = (decision_key(&a), decision_key(&b));
        assert_eq!(reconcile(None, ka.as_ref()), Step::Plan);
        assert_eq!(reconcile(ka.as_ref(), ka.as_ref()), Step::Keep, "same decision keeps the plan");
        assert_eq!(reconcile(ka.as_ref(), kb.as_ref()), Step::Plan, "different decision replaces it");
        assert_eq!(reconcile(ka.as_ref(), None), Step::Clear, "safe action applied: nothing due");
        assert_eq!(reconcile(None, None), Step::Clear);
    }

    #[test]
    fn row_check_rule() {
        assert!(needs_row_check(false, 1, 0, 4), "nobody saw the end, one was away");
        assert!(!needs_row_check(true, 1, 0, 4), "someone saw GameOver: the normal persistence check applies");
        assert!(!needs_row_check(false, 0, 0, 4), "nobody away: not this check");
        assert!(!needs_row_check(false, 1, 4, 4), "everyone left for good: the game may never have ended");
        assert!(needs_row_check(false, 1, 3, 4));
    }

    #[test]
    fn late_reject_rule_is_narrow() {
        let s = Duration::from_millis;
        let fresh = Some(Duration::from_secs(2));
        assert!(is_late_reject("NotYourTurn", s(100), Some(800), None), "deadline about to pass");
        assert!(is_late_reject("WrongPhase", s(100), Some(800), None), "phase moved on");
        assert!(!is_late_reject("IllegalAction", s(100), Some(800), fresh), "other codes are real errors");
        assert!(!is_late_reject("NotYourTurn", s(100), Some(4_000), fresh), "plenty of time left: a real error");
        assert!(!is_late_reject("NotYourTurn", s(100), None, None), "no deadline and no rejoin: a real error");
        assert!(is_late_reject("NotYourTurn", s(100), None, fresh), "Away turn after a rejoin (AD27)");
        assert!(!is_late_reject("NotYourTurn", s(100), None, Some(Duration::from_secs(16))), "rejoin too long ago");
        assert!(!is_late_reject("NotYourTurn", s(5_000), Some(500), fresh), "too long after our send");
    }

    #[test]
    fn audit_gap_needs_a_disconnect() {
        assert_eq!(missing_audits(0, 0, 18, 18), None);
        assert!(missing_audits(0, 0, 17, 18).is_some(), "connected all game but missed a reveal");
        assert_eq!(missing_audits(1, 0, 14, 18), None, "a drop explains the gap");
        assert_eq!(missing_audits(0, 1, 14, 18), None);
    }

    #[test]
    fn usernames_follow_d44() {
        assert_eq!(username_for(0), "sim_layla");
        assert_eq!(username_for(1), "sim_omar");
        assert_eq!(username_for(16), "sim_layla2");
        assert!((0..40).all(|n| username_for(n).starts_with("sim_")));
        let names: HashSet<String> = (0..40).map(username_for).collect();
        assert_eq!(names.len(), 40);
    }
}
