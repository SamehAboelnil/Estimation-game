//! Prometheus metrics (AD39). The only module that names a metric; everything else calls
//! these functions. With no recorder installed (tests) every call is a no-op.

use crate::room::log::ActBy;
use metrics::{counter, gauge, histogram};

/// Decision latency histogram name (also used by `main` for bucket configuration).
pub const DECISION_SECONDS: &str = "game_decision_seconds";
const TURN_TIMEOUTS: &str = "game_turn_timeouts_total";
const AUTOPILOT_SEATS: &str = "game_autopilot_seats";
const GAMES_STARTED: &str = "game_games_started_total";
const GAMES_FINISHED: &str = "game_games_finished_total";
const GAMES_ABANDONED: &str = "game_games_abandoned_total";
const GAME_STUCK: &str = "game_stuck_total";
const ROOMS_ACTIVE: &str = "game_rooms_active";
const WS_CONNECTIONS: &str = "game_ws_connections";

/// Histogram buckets (seconds) for decision latency.
pub const DECISION_BUCKETS: [f64; 11] =
    [0.05, 0.1, 0.25, 0.5, 1., 2., 5., 10., 15., 30., 45.];

/// Why a turn was taken over by the server.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum TimeoutReason {
    /// A connected human ran out of time.
    Deadline,
    /// An Away seat's turn.
    Away,
}

/// Records how long an applied action took after its turn became ready.
pub fn decision(by: ActBy, secs: f64) {
    let by = match by {
        ActBy::Human => "human",
        ActBy::Safe => "safe",
        ActBy::Bot => "bot",
    };
    histogram!(DECISION_SECONDS, "by" => by).record(secs);
}

/// Counts a server-applied safe action and its reason.
pub fn timeout(reason: TimeoutReason) {
    let reason = match reason {
        TimeoutReason::Deadline => "deadline",
        TimeoutReason::Away => "away",
    };
    counter!(TURN_TIMEOUTS, "reason" => reason).increment(1);
}

/// Adjusts the number of human seats not under their player's control.
pub fn autopilot_delta(d: i64) {
    gauge!(AUTOPILOT_SEATS).increment(d as f64);
}

/// Counts a started game.
pub fn game_started() {
    counter!(GAMES_STARTED).increment(1);
}

/// Counts a finished game.
pub fn game_finished() {
    counter!(GAMES_FINISHED).increment(1);
}

/// Counts a game whose room ended while it was still in progress.
pub fn game_abandoned() {
    counter!(GAMES_ABANDONED).increment(1);
}

/// Counts a turn the server could not advance.
pub fn game_stuck() {
    counter!(GAME_STUCK).increment(1);
}

/// Adjusts the number of live room actors.
pub fn room_delta(d: i64) {
    gauge!(ROOMS_ACTIVE).increment(d as f64);
}

/// Adjusts the number of open WebSocket connections.
pub fn ws_delta(d: i64) {
    gauge!(WS_CONNECTIONS).increment(d as f64);
}

/// Counts one open WebSocket connection for as long as it is alive (drop-safe).
pub struct WsGuard;

impl WsGuard {
    /// Opens the count.
    pub fn open() -> Self {
        ws_delta(1);
        WsGuard
    }
}

impl Drop for WsGuard {
    fn drop(&mut self) {
        ws_delta(-1);
    }
}
