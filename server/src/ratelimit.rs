//! Fixed-window rate limiting on Redis.
use crate::error::AppError;
use std::time::Duration;

/// Increments the counter and sets its expiry on the first use, atomically.
const COUNT_SCRIPT: &str = r#"
local n = redis.call('INCR', KEYS[1])
if n == 1 then redis.call('EXPIRE', KEYS[1], ARGV[1]) end
return n
"#;

/// How long Redis may take before the call is given up and allowed.
pub const REDIS_TIMEOUT: Duration = Duration::from_secs(1);

/// Counts one use of `key`; `Err(TooMany)` past `max` per `secs`. Redis INCR, EXPIRE on the first use.
/// If Redis is down or takes longer than [`REDIS_TIMEOUT`]: log and allow (the limits that matter
/// live in the database), so a hung Redis cannot hang every request.
pub async fn check(redis: &redis::Client, key: &str, max: u32, secs: u32) -> Result<(), AppError> {
    let count = async {
        let mut con = redis.get_multiplexed_async_connection().await?;
        redis::Script::new(COUNT_SCRIPT)
            .key(format!("rl:{key}"))
            .arg(secs)
            .invoke_async::<i64>(&mut con)
            .await
    };
    match tokio::time::timeout(REDIS_TIMEOUT, count).await {
        Ok(Ok(n)) if n > i64::from(max) => Err(AppError::TooMany),
        Ok(Ok(_)) => Ok(()),
        Ok(Err(e)) => {
            tracing::warn!("rate limit skipped, Redis error: {e}");
            Ok(())
        }
        Err(_) => {
            tracing::warn!("rate limit skipped, Redis timed out");
            Ok(())
        }
    }
}
