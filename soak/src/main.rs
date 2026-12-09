//! `cargo run -p soak -- --games 10 --clients 1` — see `docs/milestones/M6.md` (AD40).
use clap::Parser;
use soak::checks::check_metrics;
use soak::client::{run_game, Opts};
use soak::report::{summarize, GameReport};
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::Semaphore;

/// Soak harness for the Estimation server.
#[derive(Parser, Debug)]
#[command(version, about)]
struct Args {
    /// Number of games to play.
    #[arg(long, default_value_t = 10)]
    games: usize,
    /// Soak clients per game (1-4); remaining seats are server bots.
    #[arg(long, default_value_t = 1)]
    clients: usize,
    /// Games in flight at once.
    #[arg(long, default_value_t = 1)]
    parallel: usize,
    /// Server base URL.
    #[arg(long, default_value = "http://127.0.0.1:8080")]
    base_url: String,
    /// Milliseconds without a view before a stall is declared.
    #[arg(long, default_value_t = 5000)]
    stall_ms: u64,
    /// Seconds a game may take.
    #[arg(long, default_value_t = 600)]
    game_timeout_s: u64,
    /// Base RNG seed.
    #[arg(long, default_value_t = 1)]
    seed: u64,
    /// Per-decision probability that a client drops its socket and rejoins.
    #[arg(long, default_value_t = 0.0)]
    drop: f64,
    /// Round at which client 1 (the second client) sends Leave; needs --clients >= 2.
    #[arg(long)]
    leave_at: Option<u8>,
    /// Bearer token of `/metrics` (the server's `METRICS_TOKEN`); enables check 6 on a dedicated server.
    #[arg(long, env = "METRICS_TOKEN")]
    metrics_token: Option<String>,
}

async fn connect_db() -> Option<sqlx::PgPool> {
    for p in ["server/.env", "../server/.env", ".env"] {
        let _ = dotenvy::from_path(p);
    }
    let url = std::env::var("DATABASE_URL").ok()?;
    match sqlx::postgres::PgPoolOptions::new().max_connections(2).connect(&url).await {
        Ok(p) => Some(p),
        Err(e) => {
            eprintln!("database unavailable, persistence check skipped: {e}");
            None
        }
    }
}

#[tokio::main]
async fn main() -> std::process::ExitCode {
    let a = Args::parse();
    if !(1..=4).contains(&a.clients) {
        eprintln!("--clients must be 1..=4");
        return std::process::ExitCode::from(2);
    }
    if !(0.0..=1.0).contains(&a.drop) {
        eprintln!("--drop must be a probability in 0..=1");
        return std::process::ExitCode::from(2);
    }
    if let Some(r) = a.leave_at {
        if a.clients < 2 || !(1..=18).contains(&r) {
            eprintln!("--leave-at needs --clients >= 2 and a round in 1..=18");
            return std::process::ExitCode::from(2);
        }
    }
    let http = reqwest::Client::new();
    let db = connect_db().await;
    if db.is_none() {
        eprintln!("warning: persistence check (5) disabled");
    }
    let opts = Opts {
        base_url: a.base_url.clone(),
        stall_ms: a.stall_ms,
        game_timeout_s: a.game_timeout_s,
        clients: a.clients,
        seed: a.seed,
        db,
        http: http.clone(),
        drop: a.drop,
        leave_at: a.leave_at,
    };
    let before = match &a.metrics_token {
        Some(t) => scrape(&http, &a.base_url, t).await,
        None => None,
    };
    let start = Instant::now();
    let sem = Arc::new(Semaphore::new(a.parallel.max(1)));
    let mut tasks = Vec::new();
    for i in 0..a.games {
        let (opts, sem) = (opts.clone(), sem.clone());
        tasks.push(tokio::spawn(async move {
            let _permit = sem.acquire_owned().await;
            let r = run_game(&opts, i as u64).await;
            eprintln!(
                "game {i}: finished={} failures={} audits={} {:.1}s",
                r.finished,
                r.failures.len(),
                r.audits,
                r.duration_s
            );
            for f in &r.failures {
                eprintln!("  [{:?}] {}", f.check, f.detail);
            }
            r
        }));
    }
    let mut reports: Vec<GameReport> = Vec::new();
    for t in tasks {
        match t.await {
            Ok(r) => reports.push(r),
            Err(e) => eprintln!("game task panicked: {e}"),
        }
    }
    let mut summary = summarize(&reports, start.elapsed().as_secs_f64());
    if let (Some(t), Some(before)) = (&a.metrics_token, &before) {
        let started = reports.iter().filter(|r| r.room_id.is_some()).count();
        let deadline = Instant::now() + std::time::Duration::from_secs(5);
        loop {
            let after = scrape(&http, &a.base_url, t).await.unwrap_or_default();
            let f = check_metrics(before, &after, started, summary.finished);
            if f.is_empty() || Instant::now() > deadline {
                summary.metrics_failures = f;
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        }
        summary.metrics_checked = true;
    } else {
        eprintln!("warning: metrics check (6) skipped (no --metrics-token / METRICS_TOKEN or scrape failed)");
    }
    match serde_json::to_string_pretty(&summary) {
        Ok(s) => println!("{s}"),
        Err(e) => eprintln!("summary: {e}"),
    }
    if summary.failed_games == 0 && summary.metrics_failures.is_empty() && reports.len() == a.games {
        std::process::ExitCode::SUCCESS
    } else {
        std::process::ExitCode::FAILURE
    }
}

/// Fetches `/metrics` with the bearer token; `None` if unreachable or not 200.
async fn scrape(http: &reqwest::Client, base: &str, token: &str) -> Option<String> {
    let resp = http.get(format!("{}/metrics", base.trim_end_matches('/'))).bearer_auth(token).send().await.ok()?;
    if !resp.status().is_success() {
        return None;
    }
    resp.text().await.ok()
}
