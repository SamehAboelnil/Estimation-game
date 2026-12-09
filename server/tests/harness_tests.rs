//! Verifies the shared test harness: DB reachable and migrations applied.

mod helpers;

#[tokio::test]
async fn test_pool_connects_and_has_migrations() {
    let pool = helpers::test_pool().await;
    let one: i32 = sqlx::query_scalar("SELECT 1").fetch_one(&pool).await.unwrap();
    assert_eq!(one, 1);
    let n: i64 = sqlx::query_scalar("SELECT COUNT(*) FROM _sqlx_migrations")
        .fetch_one(&pool)
        .await
        .unwrap();
    assert!(n >= 7, "expected >= 7 migrations, got {n}");
}
