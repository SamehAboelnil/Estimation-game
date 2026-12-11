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

/// The same for the fail-closed checks: longer, because giving up refuses a real sign-in.
pub const REDIS_TIMEOUT_CLOSED: Duration = Duration::from_secs(4);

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

/// Like [`check`], but fails closed: if Redis errors or times out the request is refused
/// (AD62: register, login and OAuth have no database cap behind them).
pub async fn check_closed(redis: &redis::Client, key: &str, max: u32, secs: u32) -> Result<(), AppError> {
    let count = async {
        let mut con = redis.get_multiplexed_async_connection().await?;
        redis::Script::new(COUNT_SCRIPT)
            .key(format!("rl:{key}"))
            .arg(secs)
            .invoke_async::<i64>(&mut con)
            .await
    };
    match tokio::time::timeout(REDIS_TIMEOUT_CLOSED, count).await {
        Ok(Ok(n)) if n > i64::from(max) => Err(AppError::TooMany),
        Ok(Ok(_)) => Ok(()),
        Ok(Err(e)) => Err(AppError::Internal(anyhow::anyhow!("rate limit Redis: {e}"))),
        Err(_) => Err(AppError::Internal(anyhow::anyhow!("rate limit Redis timed out"))),
    }
}

/// Reads the counter for `key` without counting; `Err(TooMany)` once it has reached `max`.
/// Fails closed like [`check_closed`]. Pair with [`check_closed`] to count only failures.
pub async fn peek_closed(redis: &redis::Client, key: &str, max: u32) -> Result<(), AppError> {
    let read = async {
        let mut con = redis.get_multiplexed_async_connection().await?;
        let n: Option<i64> = redis::cmd("GET").arg(format!("rl:{key}")).query_async(&mut con).await?;
        Ok::<_, redis::RedisError>(n.unwrap_or(0))
    };
    match tokio::time::timeout(REDIS_TIMEOUT_CLOSED, read).await {
        Ok(Ok(n)) if n >= i64::from(max) => Err(AppError::TooMany),
        Ok(Ok(_)) => Ok(()),
        Ok(Err(e)) => Err(AppError::Internal(anyhow::anyhow!("rate limit Redis: {e}"))),
        Err(_) => Err(AppError::Internal(anyhow::anyhow!("rate limit Redis timed out"))),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn redis_down_check_allows_and_check_closed_refuses() {
        let dead = redis::Client::open("redis://127.0.0.1:1").unwrap();
        assert!(check(&dead, "k", 5, 60).await.is_ok());
        assert!(matches!(check_closed(&dead, "k", 5, 60).await, Err(AppError::Internal(_))));
    }
}
