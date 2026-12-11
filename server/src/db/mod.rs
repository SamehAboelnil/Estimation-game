pub mod clubs;
pub mod friends;
pub mod games;
pub mod leaderboard;
pub mod users;

use sqlx::PgPool;

/// Creates a PostgreSQL connection pool.
pub async fn connect(database_url: &str) -> Result<PgPool, sqlx::Error> {
    PgPool::connect(database_url).await
}
