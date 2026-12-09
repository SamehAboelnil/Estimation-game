//! `cargo run -p soak -- --games 10 --clients 1` — see `docs/milestones/M6.md` (AD40).
use clap::Parser;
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
    #[arg(long, default_value = "http://localhost:8080")]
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
    /// Probability of dropping the socket before a decision (T5; not implemented yet).
    #[arg(long, default_value_t = 0.0)]
    drop: f64,
    /// Round at which client 1 leaves (T5; not implemented yet).
    #[arg(long)]
    leave_at: Option<u8>,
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
    if a.drop > 0.0 || a.leave_at.is_some() {
        eprintln!("--drop and --leave-at are part of M6-T5 and not implemented yet");
        return std::process::ExitCode::from(2);
    }
    let db = connect_db().await;
    if db.is_none() {
        eprintln!("warning: persistence check (5) disabled");
    }
    let opts = Opts {
        base_url: a.base_url,
        stall_ms: a.stall_ms,
        game_timeout_s: a.game_timeout_s,
        clients: a.clients,
        seed: a.seed,
        db,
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
                "game {i}: finished={} failures={} {:.1}s",
                r.finished,
                r.failures.len(),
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
    let summary = summarize(&reports, start.elapsed().as_secs_f64());
    match serde_json::to_string_pretty(&summary) {
        Ok(s) => println!("{s}"),
        Err(e) => eprintln!("summary: {e}"),
    }
    if summary.failed_games == 0 && reports.len() == a.games {
        std::process::ExitCode::SUCCESS
    } else {
        std::process::ExitCode::FAILURE
    }
}
