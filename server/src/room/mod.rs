//! Room actor (AD3, AD21): one tokio task per room owning seats, connections and the game.
mod actor;
pub mod bot;
pub mod log;
pub mod recorder;
pub mod sameh_history;

use crate::avatar::Avatar;
use crate::results::GameTag;
use crate::ws::protocol::{ClientMsg, RoomStatus, ServerMsg};
use chrono::{DateTime, Utc};
use game_core::{FinalResult, Seat};
use rand::{RngCore, SeedableRng};
use rand_chacha::ChaCha20Rng;
use serde::Serialize;
use std::collections::HashMap;
use std::sync::Arc;
use std::time::Duration;
use tokio::sync::{mpsc, oneshot, watch, RwLock};
use uuid::Uuid;

/// Live rooms by id.
pub type Registry = Arc<RwLock<HashMap<Uuid, RoomHandle>>>;

/// Handle to a running room actor.
#[derive(Clone)]
pub struct RoomHandle {
    /// Command channel into the actor.
    pub tx: mpsc::Sender<RoomCmd>,
    /// Latest lobby metadata, for REST listing without locking the actor.
    pub summary: watch::Receiver<RoomSummary>,
}

/// A human who can take a seat.
#[derive(Clone, Debug)]
pub struct SeatUser {
    /// Account id.
    pub user_id: Uuid,
    /// Display name.
    pub username: String,
    /// Whether the account has beta access (AD22).
    pub beta: bool,
    /// Avatar the player joins with; kept for the whole stay (PLAY2).
    pub avatar: Avatar,
}

/// A client connection attached to a seat.
#[derive(Clone, Debug)]
pub struct Conn {
    /// Unique connection id (to ignore stale disconnects).
    pub id: u64,
    /// Outgoing message channel.
    pub tx: mpsc::UnboundedSender<ServerMsg>,
    /// Close code set by the actor when it ends this connection on purpose (0 = not ended): 4001 when a
    /// newer connection of the same user replaced it, 4003 when the account was suspended.
    pub replaced: std::sync::Arc<std::sync::atomic::AtomicU16>,
}

/// Commands accepted by the actor.
pub enum RoomCmd {
    /// Reserve a seat (REST); idempotent.
    Join {
        /// The joining user.
        user: SeatUser,
        /// Reply with the seat.
        reply: oneshot::Sender<Result<Seat, JoinError>>,
    },
    /// Give up the seat (REST or `ClientMsg::Leave`).
    Leave {
        /// The leaving user.
        user_id: Uuid,
        /// Reply.
        reply: oneshot::Sender<Result<(), JoinError>>,
    },
    /// The host starts the game now; empty seats are filled with bots (SamehTheBot included).
    StartNow {
        /// The caller; must be the host (lowest human seat).
        user_id: Uuid,
        /// Reply.
        reply: oneshot::Sender<Result<(), JoinError>>,
    },
    /// Attach a connection to a reserved seat.
    Connect {
        /// The user.
        user_id: Uuid,
        /// The connection.
        conn: Conn,
        /// Reply with the seat.
        reply: oneshot::Sender<Result<Seat, JoinError>>,
    },
    /// A connection closed.
    Disconnect {
        /// The user.
        user_id: Uuid,
        /// Which connection closed.
        conn_id: u64,
    },
    /// The account was suspended (or deleted): waiting or starting = leave; in a started game the
    /// connection is dropped with close code 4003 and the seat goes Away (D13), never `leave`.
    Kick {
        /// The user.
        user_id: Uuid,
    },
    /// A parsed client message.
    Client {
        /// The sender.
        user_id: Uuid,
        /// The message.
        msg: ClientMsg,
    },
    /// Test hook: snapshot the game and seat controllers.
    #[cfg(test)]
    Inspect {
        /// Reply with the snapshot.
        reply: oneshot::Sender<Inspect>,
    },
}

/// Test-only snapshot of actor internals.
#[cfg(test)]
pub struct Inspect {
    /// The live game, if started.
    pub game: Option<game_core::Game>,
    /// Controller per seat: "Human", "Away" or "Bot".
    pub controllers: [&'static str; 4],
    /// Seats whose human left a started game early (D27).
    pub left_early: [bool; 4],
}

/// Why a join, leave or connect failed.
#[derive(thiserror::Error, Debug, Clone, Copy, PartialEq, Eq)]
pub enum JoinError {
    /// No empty seat.
    #[error("room is full")]
    Full,
    /// The game has already started.
    #[error("game already started")]
    Started,
    /// The user holds no seat here.
    #[error("not in room")]
    NotInRoom,
    /// The user left this running game on purpose and cannot be seated again (D27).
    #[error("left this game")]
    Left,
    /// The room no longer exists.
    #[error("room closed")]
    Closed,
    /// A Quick Join host asked to start with bots before the 20 s wait ended (D56, D63).
    #[error("too early to start with bots")]
    TooEarly,
}

/// Static room configuration.
#[derive(Clone, Debug)]
pub struct RoomConfig {
    /// Room id.
    pub id: Uuid,
    /// Display name.
    pub name: String,
    /// Private rooms are joinable by code only.
    pub private: bool,
    /// Invite code.
    pub invite_code: Option<String>,
    /// Turn timer in seconds.
    pub turn_seconds: u16,
    /// The creator; takes seat 0.
    pub creator: SeatUser,
    /// What this room's games count toward (clubs, weekly).
    pub tag: GameTag,
    /// Opened by Quick Join: the host waits `timings.host_wait` before starting with bots (D63).
    pub quick: bool,
}

/// Everything the actor needs from the outside.
#[derive(Clone)]
pub struct RoomDeps {
    /// Registry to insert into and remove from.
    pub registry: Registry,
    /// Timings.
    pub timings: RoomTimings,
    /// Seed source.
    pub seeds: SeedSource,
    /// Finished games go here.
    pub recorder: mpsc::UnboundedSender<FinishedGame>,
    /// SamehTheBot's game records (G3); `None` = off.
    pub sameh_history: Option<mpsc::UnboundedSender<game_core::ai::sameh_record::GameRecord>>,
    /// Action log writer (AD29); server-only, never sent to clients.
    pub log: log::LogSender,
}

/// Actor timings.
#[derive(Clone, Copy, Debug)]
pub struct RoomTimings {
    /// Wait before empty seats are filled with bots in a public room.
    pub bot_fill: Duration,
    /// Private and club tables never fill early: the cap after which bots fill (or the room closes) (D62).
    pub private_cap: Duration,
    /// How long a Quick Join host waits before "start with bots" (D56, D63).
    pub host_wait: Duration,
    /// Countdown once four seats are filled.
    pub start_countdown: Duration,
    /// Pause before a bot moves.
    pub bot_move: Duration,
    /// Pause after a trick completes.
    pub after_trick: Duration,
    /// Pause before the next round (D25).
    pub next_round: Duration,
    /// Time an Away seat keeps getting safe actions before the bot takes over (D13).
    pub takeover: Duration,
    /// Extra time before the first decision of a round while the deal is shown (D28).
    pub deal_preview: Duration,
    /// WebSocket heartbeat interval (AD30); never zero.
    pub heartbeat: Duration,
}

/// Turn length for a room; values outside 5/10/15/30 fall back to 10 s.
pub fn turn_duration(turn_seconds: u16) -> Duration {
    match turn_seconds {
        5 | 10 | 15 | 30 => Duration::from_secs(u64::from(turn_seconds)),
        _ => Duration::from_secs(10),
    }
}

impl Default for RoomTimings {
    fn default() -> Self {
        RoomTimings {
            bot_fill: Duration::from_secs(60),
            private_cap: Duration::from_secs(600),
            host_wait: Duration::from_secs(20),
            start_countdown: Duration::from_secs(3),
            bot_move: Duration::from_millis(900),
            after_trick: Duration::from_secs(2),
            next_round: Duration::from_secs(5),
            takeover: Duration::from_secs(60),
            deal_preview: Duration::from_secs(10),
            heartbeat: Duration::from_secs(15),
        }
    }
}

impl RoomTimings {
    /// Short pacing for E2E and soak runs (`ROOM_TIMINGS=fast`).
    pub fn fast() -> Self {
        RoomTimings {
            bot_fill: Duration::from_secs(1),
            private_cap: Duration::from_secs(10),
            host_wait: Duration::ZERO,
            start_countdown: Duration::from_millis(500),
            bot_move: Duration::from_millis(20),
            after_trick: Duration::from_millis(100),
            next_round: Duration::from_millis(500),
            takeover: Duration::from_secs(60),
            deal_preview: Duration::ZERO,
            heartbeat: Duration::from_secs(15),
        }
    }

    /// Parses the `ROOM_TIMINGS` value: `fast` gives [`RoomTimings::fast`]; anything
    /// else (or unset) gives the default. The flag is true when the value was
    /// present but unrecognised.
    pub fn from_env_value(value: Option<&str>) -> (Self, bool) {
        match value {
            None => (Self::default(), false),
            Some(v) if v.trim().eq_ignore_ascii_case("fast") => (Self::fast(), false),
            Some(v) if v.trim().eq_ignore_ascii_case("default") || v.trim().is_empty() => {
                (Self::default(), false)
            }
            Some(_) => (Self::default(), true),
        }
    }

    /// Reads `ROOM_TIMINGS` from the environment, logging warnings as specified.
    pub fn from_env() -> Self {
        let raw = std::env::var("ROOM_TIMINGS").ok();
        let (t, unknown) = Self::from_env_value(raw.as_deref());
        if unknown {
            tracing::warn!("unknown ROOM_TIMINGS value; using default timings");
        } else if raw.as_deref().is_some_and(|v| v.trim().eq_ignore_ascii_case("fast")) {
            tracing::warn!("ROOM_TIMINGS=fast: accelerated room timings, not for production");
        }
        t
    }

    /// All zero except `bot_fill` (one hour), for tests.
    pub fn instant() -> Self {
        RoomTimings {
            bot_fill: Duration::from_secs(3600),
            private_cap: Duration::from_secs(3600),
            host_wait: Duration::ZERO,
            start_countdown: Duration::ZERO,
            bot_move: Duration::ZERO,
            after_trick: Duration::ZERO,
            next_round: Duration::ZERO,
            takeover: Duration::from_secs(60),
            deal_preview: Duration::ZERO,
            heartbeat: Duration::from_secs(15),
        }
    }
}

/// Where per-round and per-bot seeds come from.
#[derive(Clone, Copy, Debug)]
pub enum SeedSource {
    /// Operating-system randomness (AD5).
    Os,
    /// A master ChaCha20 stream seeded from these bytes (tests).
    Fixed([u8; 32]),
}

/// Stateful seed generator derived from a [`SeedSource`].
pub(crate) struct Seeds(Option<ChaCha20Rng>);

impl Seeds {
    pub(crate) fn new(src: SeedSource) -> Self {
        match src {
            SeedSource::Os => Seeds(None),
            SeedSource::Fixed(s) => Seeds(Some(ChaCha20Rng::from_seed(s))),
        }
    }

    /// Draws the next 32-byte seed.
    pub(crate) fn next(&mut self) -> [u8; 32] {
        let mut out = [0u8; 32];
        match &mut self.0 {
            Some(r) => r.fill_bytes(&mut out),
            None => rand::rngs::OsRng.fill_bytes(&mut out),
        }
        out
    }
}

/// Lobby metadata published by the actor for REST listing.
#[derive(Serialize, Clone, Debug)]
pub struct RoomSummary {
    /// Room id.
    pub id: Uuid,
    /// Display name.
    pub name: String,
    /// Seated humans.
    pub player_count: usize,
    /// Private flag.
    pub private: bool,
    /// Lifecycle status.
    pub status: RoomStatus,
    /// Invite code.
    pub invite_code: Option<String>,
    /// Turn timer in seconds.
    pub turn_seconds: u16,
    /// Empty seats.
    #[serde(skip)]
    pub open_seats: usize,
    /// Whether every seated human has beta access.
    #[serde(skip)]
    pub all_beta: bool,
    /// Seated human user ids.
    #[serde(skip)]
    pub members: Vec<Uuid>,
    /// What this room's games count toward.
    #[serde(skip)]
    pub tag: GameTag,
    /// The creator (may start the game with bots).
    #[serde(skip)]
    pub creator: Uuid,
}

/// A completed game, handed to the recorder.
#[derive(Clone, Debug)]
pub struct FinishedGame {
    /// Room id.
    pub room_id: Uuid,
    /// Four seat records.
    pub seats: Vec<SeatRecord>,
    /// Final result.
    pub result: FinalResult,
    /// Start time.
    pub started_at: DateTime<Utc>,
    /// End time.
    pub finished_at: DateTime<Utc>,
    /// What this game counts toward.
    pub tag: GameTag,
}

/// Who sat where in a finished game.
#[derive(Clone, Debug, Serialize)]
pub struct SeatRecord {
    /// Seat.
    pub seat: Seat,
    /// Account id; `None` for a bot.
    pub user_id: Option<Uuid>,
    /// Display name.
    pub username: String,
    /// The human explicitly left before round 18 (D27): XP floor only.
    pub left_early: bool,
    /// The Expert took over this human's seat (away over 60 s, D13); permanent for the game (D53).
    pub taken_over: bool,
}

/// Spawns the actor task, inserts the handle into the registry, returns it.
pub async fn spawn_room(cfg: RoomConfig, deps: RoomDeps) -> RoomHandle {
    let (tx, rx) = mpsc::channel(64);
    let (actor, summary) = actor::Actor::new(cfg, deps.clone(), rx);
    let handle = RoomHandle { tx, summary };
    deps.registry.write().await.insert(actor.id(), handle.clone());
    tokio::spawn(actor.run());
    handle
}

#[cfg(test)]
mod timings_env_tests {
    use super::*;

    #[test]
    fn fast_values_match_spec() {
        let (t, unknown) = RoomTimings::from_env_value(Some("fast"));
        assert!(!unknown);
        assert_eq!(t.bot_fill, Duration::from_secs(1));
        assert_eq!(t.start_countdown, Duration::from_millis(500));
        assert_eq!(t.bot_move, Duration::from_millis(20));
        assert_eq!(t.after_trick, Duration::from_millis(100));
        assert_eq!(t.next_round, Duration::from_millis(500));
        assert_eq!(t.deal_preview, Duration::ZERO);
        assert_eq!(t.takeover, Duration::from_secs(60));
        assert_eq!(t.heartbeat, Duration::from_secs(15));
    }

    #[test]
    fn unset_is_default_and_unknown_warns() {
        let d = RoomTimings::default();
        let (t, unknown) = RoomTimings::from_env_value(None);
        assert!(!unknown);
        assert_eq!(t.bot_fill, d.bot_fill);
        let (t, unknown) = RoomTimings::from_env_value(Some("turbo"));
        assert!(unknown);
        assert_eq!(t.bot_move, d.bot_move);
        assert_eq!(t.deal_preview, d.deal_preview);
    }
}
