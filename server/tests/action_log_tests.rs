//! Redis round-trip of the action log writer (AD29). Needs Redis (REDIS_URL).
mod helpers;

use game_core::{Action, GameConfig, Seat};
use helpers::test_redis_url;
use server::room::log::{
    log_key, needs_reconnect, spawn_log_writer, write_entry, ActBy, LogEntry, LogRecord, LOG_FIELD,
    LOG_TTL_SECONDS,
};
use std::time::{Duration, Instant};
use uuid::Uuid;

#[tokio::test]
async fn writer_appends_entries_with_ttl() {
    let client = redis::Client::open(test_redis_url().as_str()).expect("redis url");
    let mut con = client.get_multiplexed_async_connection().await.expect("redis connection");
    // Streams need Redis >= 5. Older servers (e.g. the local Windows 3.0 port) cannot run this
    // test, so it skips locally; in CI (env `CI` set, Redis 7 service) a skip is a failure.
    let probe: Result<i64, redis::RedisError> =
        redis::cmd("XLEN").arg(log_key(Uuid::new_v4())).query_async(&mut con).await;
    if let Err(e) = probe {
        if e.to_string().contains("unknown command") {
            assert!(
                std::env::var_os("CI").is_none(),
                "CI Redis must support streams (Redis >= 5): {e}"
            );
            eprintln!("SKIPPED writer_appends_entries_with_ttl: Redis has no streams ({e})");
            return;
        }
    }
    let room_id = Uuid::new_v4();
    let key = log_key(room_id);
    let sent = vec![
        LogEntry::Start { v: 1, cfg: GameConfig::default(), seed: [9; 32], turn_seconds: 10 },
        LogEntry::Act { seat: Seat::new(1).expect("seat"), action: Action::Pass, by: ActBy::Safe },
        LogEntry::Round { round: 2, seed: [4; 32] },
    ];
    let tx = spawn_log_writer(client.clone());
    for entry in &sent {
        tx.send(LogRecord { room_id, entry: entry.clone() }).expect("send");
    }

    let deadline = Instant::now() + Duration::from_secs(2);
    let mut records: Vec<(String, Vec<(String, String)>)> = Vec::new();
    while Instant::now() < deadline {
        let reply: redis::streams::StreamRangeReply =
            redis::cmd("XRANGE").arg(&key).arg("-").arg("+").query_async(&mut con).await.expect("xrange");
        if reply.ids.len() >= sent.len() {
            records = reply
                .ids
                .into_iter()
                .map(|id| {
                    let fields = id
                        .map
                        .iter()
                        .filter_map(|(k, v)| redis::from_redis_value::<String>(v).ok().map(|s| (k.clone(), s)))
                        .collect();
                    (id.id, fields)
                })
                .collect();
            break;
        }
        tokio::time::sleep(Duration::from_millis(25)).await;
    }
    let ttl: i64 = redis::cmd("TTL").arg(&key).query_async(&mut con).await.expect("ttl");
    let _: i64 = redis::cmd("DEL").arg(&key).query_async(&mut con).await.expect("del");

    assert_eq!(records.len(), 3, "records not written in time");
    let decoded: Vec<LogEntry> = records
        .iter()
        .map(|(_, fields)| {
            let (_, json) = fields.iter().find(|(k, _)| k == LOG_FIELD).expect("field e");
            serde_json::from_str(json).expect("decode")
        })
        .collect();
    assert_eq!(decoded, sent);
    assert!((1..=LOG_TTL_SECONDS).contains(&ttl), "ttl {ttl}");
}

/// A rejected XADD (no streams on Redis 3, `WRONGTYPE` on Redis >= 5) is not a lost connection:
/// the writer keeps it (AD43), and the same connection still serves the next command.
#[tokio::test]
async fn rejected_write_keeps_the_connection() {
    let client = redis::Client::open(test_redis_url().as_str()).expect("redis url");
    let mut con = client.get_multiplexed_async_connection().await.expect("redis connection");
    let room_id = Uuid::new_v4();
    let key = log_key(room_id);
    let _: () = redis::cmd("SET").arg(&key).arg("not a stream").query_async(&mut con).await.expect("set");
    let err = write_entry(&mut con, room_id, "{}").await.expect_err("XADD on a string key must fail");
    assert!(!needs_reconnect(&err), "rejected command classified as lost connection: {err}");
    let pong: String = redis::cmd("PING").query_async(&mut con).await.expect("connection still usable");
    assert_eq!(pong, "PONG");
    let _: i64 = redis::cmd("DEL").arg(&key).query_async(&mut con).await.expect("del");
}
