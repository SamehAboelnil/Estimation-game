//! Action log (AD29): every successful game mutation is appended to the Redis stream
//! `room:{id}:log` by one writer task, so a game can be rebuilt with [`replay`].
//!
//! The log contains the deal seeds, i.e. every hand. It is server-only and must never be sent
//! to a client.
use game_core::{Action, Game, GameConfig, GameError, Seat};
use serde::{Deserialize, Serialize};
use tokio::sync::mpsc;
use uuid::Uuid;

/// How long a room's log lives in Redis after its last write.
pub const LOG_TTL_SECONDS: i64 = 86_400;

/// Stream field holding the JSON entry.
pub const LOG_FIELD: &str = "e";

/// Redis key of a room's log stream.
pub fn log_key(room_id: Uuid) -> String {
    format!("room:{room_id}:log")
}

/// Who caused an action.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum ActBy {
    /// A human sent it.
    Human,
    /// The server applied the D13 safe action (deadline or Away seat).
    Safe,
    /// The Expert bot chose it.
    Bot,
}

/// One log record (AD29).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "type")]
pub enum LogEntry {
    /// The game was created and round 1 dealt.
    Start {
        /// Log format version.
        v: u8,
        /// Game configuration.
        cfg: GameConfig,
        /// Round 1 deal seed.
        #[serde(with = "seed_hex")]
        seed: [u8; 32],
        /// Room turn length in seconds.
        turn_seconds: u16,
    },
    /// A later round was dealt.
    Round {
        /// The round number being dealt.
        round: u8,
        /// Deal seed.
        #[serde(with = "seed_hex")]
        seed: [u8; 32],
    },
    /// A player action was applied.
    Act {
        /// The acting seat.
        seat: Seat,
        /// The action.
        action: Action,
        /// Who caused it.
        by: ActBy,
    },
}

/// Current log format version.
pub const LOG_VERSION: u8 = 1;

/// A log entry addressed to a room's stream.
#[derive(Clone, Debug)]
pub struct LogRecord {
    /// Room id.
    pub room_id: Uuid,
    /// The entry.
    pub entry: LogEntry,
}

/// Sender half held by room actors (`RoomDeps.log`).
pub type LogSender = mpsc::UnboundedSender<LogRecord>;

mod seed_hex {
    use serde::{de::Error, Deserialize, Deserializer, Serializer};

    pub fn serialize<S: Serializer>(seed: &[u8; 32], s: S) -> Result<S::Ok, S::Error> {
        let mut out = String::with_capacity(64);
        for b in seed {
            out.push_str(&format!("{b:02x}"));
        }
        s.serialize_str(&out)
    }

    pub fn deserialize<'de, D: Deserializer<'de>>(d: D) -> Result<[u8; 32], D::Error> {
        let text = String::deserialize(d)?;
        if text.len() != 64 || !text.is_ascii() {
            return Err(D::Error::custom("seed must be 64 hex characters"));
        }
        let mut out = [0u8; 32];
        for (i, byte) in out.iter_mut().enumerate() {
            *byte = u8::from_str_radix(&text[2 * i..2 * i + 2], 16).map_err(D::Error::custom)?;
        }
        Ok(out)
    }
}

/// Why a replay failed.
#[derive(thiserror::Error, Debug, Clone, PartialEq, Eq)]
pub enum ReplayError {
    /// The first entry was not `Start` (or the log is empty).
    #[error("log does not begin with a Start entry")]
    MissingStart,
    /// A second `Start` entry was found.
    #[error("log contains more than one Start entry")]
    DuplicateStart,
    /// The log version is not supported.
    #[error("unsupported log version {0}")]
    Version(u8),
    /// An entry was illegal for the rebuilt state.
    #[error("illegal entry: {0}")]
    Engine(#[from] GameError),
}

/// Applies one entry to the game being rebuilt.
pub fn apply_entry(game: &mut Option<Game>, entry: &LogEntry) -> Result<(), ReplayError> {
    match (game.as_mut(), entry) {
        (None, LogEntry::Start { v, cfg, seed, .. }) => {
            if *v != LOG_VERSION {
                return Err(ReplayError::Version(*v));
            }
            *game = Some(Game::new(*cfg, *seed));
            Ok(())
        }
        (None, _) => Err(ReplayError::MissingStart),
        (Some(_), LogEntry::Start { .. }) => Err(ReplayError::DuplicateStart),
        (Some(g), LogEntry::Round { seed, .. }) => {
            g.start_round(*seed)?;
            Ok(())
        }
        (Some(g), LogEntry::Act { seat, action, .. }) => {
            g.apply(*seat, *action)?;
            Ok(())
        }
    }
}

/// Rebuilds the game from a log.
pub fn replay(entries: &[LogEntry]) -> Result<Game, ReplayError> {
    let mut game = None;
    for e in entries {
        apply_entry(&mut game, e)?;
    }
    game.ok_or(ReplayError::MissingStart)
}

/// Spawns the single log writer task and returns the sender room actors use.
/// Redis failures are logged and never fatal; the game never waits on Redis.
pub fn spawn_log_writer(client: redis::Client) -> LogSender {
    let (tx, mut rx) = mpsc::unbounded_channel::<LogRecord>();
    tokio::spawn(async move {
        let mut conn: Option<redis::aio::MultiplexedConnection> = None;
        while let Some(rec) = rx.recv().await {
            let json = match serde_json::to_string(&rec.entry) {
                Ok(j) => j,
                Err(e) => {
                    tracing::error!(error = %e, "log entry not serializable");
                    continue;
                }
            };
            if conn.is_none() {
                match client.get_multiplexed_async_connection().await {
                    Ok(c) => conn = Some(c),
                    Err(e) => {
                        tracing::error!(error = %e, "action log: redis unavailable");
                        continue;
                    }
                }
            }
            let Some(c) = conn.as_mut() else { continue };
            if let Err(e) = write_entry(c, rec.room_id, &json).await {
                tracing::error!(error = %e, "action log write failed");
                if needs_reconnect(&e) {
                    conn = None;
                }
            }
        }
    });
    tx
}

/// Appends one serialized entry to a room's stream and refreshes its TTL (one pipeline).
pub async fn write_entry(
    conn: &mut redis::aio::MultiplexedConnection,
    room_id: Uuid,
    json: &str,
) -> Result<(), redis::RedisError> {
    let key = log_key(room_id);
    redis::pipe()
        .cmd("XADD")
        .arg(&key)
        .arg("*")
        .arg(LOG_FIELD)
        .arg(json)
        .ignore()
        .cmd("EXPIRE")
        .arg(&key)
        .arg(LOG_TTL_SECONDS)
        .ignore()
        .query_async(conn)
        .await
}

/// Whether a failed write means the connection is gone and must be reopened (AD43). A command
/// Redis rejected (Redis 3.0 has no `XADD`; `WRONGTYPE`) keeps the connection: reopening one per
/// entry exhausts local ephemeral ports.
pub fn needs_reconnect(e: &redis::RedisError) -> bool {
    e.is_io_error() || e.is_connection_dropped()
}

#[cfg(test)]
mod tests {
    use super::*;
    use game_core::{Action, Seat};

    fn seat(i: u8) -> Seat {
        Seat::new(i).expect("seat")
    }

    #[test]
    fn log_entry_json_shape() {
        let start = LogEntry::Start { v: 1, cfg: GameConfig::default(), seed: [255; 32], turn_seconds: 10 };
        let v = serde_json::to_value(&start).expect("json");
        assert_eq!(v["type"], "Start");
        assert_eq!(v["v"], 1);
        assert_eq!(v["turn_seconds"], 10);
        assert_eq!(v["seed"], "ff".repeat(32));
        assert_eq!(serde_json::from_value::<LogEntry>(v).expect("back"), start);

        let round = LogEntry::Round { round: 2, seed: [1; 32] };
        let v = serde_json::to_value(&round).expect("json");
        assert_eq!(v["type"], "Round");
        assert_eq!(v["round"], 2);
        assert_eq!(v["seed"], "01".repeat(32));
        assert_eq!(serde_json::from_value::<LogEntry>(v).expect("back"), round);

        let act = LogEntry::Act { seat: seat(1), action: Action::Pass, by: ActBy::Safe };
        let v = serde_json::to_value(&act).expect("json");
        assert_eq!(v["type"], "Act");
        assert_eq!(v["seat"], 1);
        assert_eq!(v["by"], "Safe");
        assert_eq!(v["action"]["type"], "Pass");
        assert_eq!(serde_json::from_value::<LogEntry>(v).expect("back"), act);
    }

    #[test]
    fn only_lost_connections_reconnect() {
        let rejected =
            redis::RedisError::from((redis::ErrorKind::ResponseError, "ERR unknown command 'XADD'"));
        assert!(!needs_reconnect(&rejected));
        let wrong_type = redis::RedisError::from((redis::ErrorKind::TypeError, "WRONGTYPE"));
        assert!(!needs_reconnect(&wrong_type));
        let reset = redis::RedisError::from(std::io::Error::from(std::io::ErrorKind::ConnectionReset));
        assert!(needs_reconnect(&reset));
        let refused = redis::RedisError::from(std::io::Error::from(std::io::ErrorKind::ConnectionRefused));
        assert!(needs_reconnect(&refused));
    }

    #[test]
    fn bad_seed_is_rejected() {
        let v = serde_json::json!({"type": "Round", "round": 2, "seed": "zz"});
        assert!(serde_json::from_value::<LogEntry>(v).is_err());
    }

    #[test]
    fn replay_errors() {
        assert_eq!(replay(&[]).unwrap_err(), ReplayError::MissingStart);
        let act = LogEntry::Act { seat: seat(1), action: Action::Pass, by: ActBy::Human };
        assert_eq!(replay(std::slice::from_ref(&act)).unwrap_err(), ReplayError::MissingStart);
        let start = LogEntry::Start { v: 1, cfg: GameConfig::default(), seed: [3; 32], turn_seconds: 10 };
        assert_eq!(replay(&[start.clone(), start.clone()]).unwrap_err(), ReplayError::DuplicateStart);
        // Round 1 opens in the Dash phase, so Pass is illegal.
        assert!(matches!(replay(&[start.clone(), act]).unwrap_err(), ReplayError::Engine(_)));
        let bad = LogEntry::Start { v: 9, cfg: GameConfig::default(), seed: [3; 32], turn_seconds: 10 };
        assert_eq!(replay(&[bad]).unwrap_err(), ReplayError::Version(9));
        assert!(replay(&[start]).is_ok());
    }
}
