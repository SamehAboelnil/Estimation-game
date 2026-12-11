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
    assert!(n >= 8, "expected >= 8 migrations, got {n}");
}

#[test]
fn tests_never_run_in_the_dev_database() {
    // Tests leave users and shop items behind; in the dev database they showed on Ranks, Weekly and the Shop (QA #18, #40).
    if std::env::var("TEST_DATABASE_URL").is_ok() {
        return;
    }
    let url = helpers::test_database_url();
    let name = url.split('?').next().unwrap_or("").rsplit('/').next().unwrap_or("");
    assert!(name.ends_with("_test"), "test database is {name}");
}
