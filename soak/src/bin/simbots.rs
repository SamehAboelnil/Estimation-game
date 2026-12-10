//! `simbots`: human-like bot players for the local/LAN online test stack (AD47, ONLINE1).
//! Simbots are test accounts named `sim_<firstname>`; they must never be presented as people (D44).
use clap::{Args, Parser, Subcommand};
use serde::Serialize;
use soak::checks::check_metrics;
use soak::human::HumanProfile;
use soak::report::{summarize, GameReport, Summary};
use soak::sim::{grant_beta, run_sim_game, AccountPool, Mode, SimOpts, SimStats, SimSummary};
use std::path::PathBuf;
use std::sync::Arc;
use std::time::Instant;
use tokio::sync::Semaphore;

#[derive(Parser, Debug)]
#[command(version, about = "Human-like bot players (test tool; sim_* accounts are bots, D44)")]
struct Cli {
    #[command(subcommand)]
    cmd: Cmd,
}

#[derive(Args, Debug, Clone)]
struct Behaviour {
    /// Scales think times (1.0 = human pace).
    #[arg(long, default_value_t = 1.0)]
    pace: f64,
    /// Per-decision probability of not acting (the server's safe action fires).
    #[arg(long, default_value_t = 0.03)]
    sit_out: f64,
    /// Per-decision probability of a socket drop.
    #[arg(long, default_value_t = 0.01)]
    drop: f64,
    /// Fraction of drops that stay away 65-80 s (past the 60 s takeover).
    #[arg(long, default_value_t = 0.2)]
    long_drop: f64,
    /// Per-game probability that a simbot leaves for good.
    #[arg(long, default_value_t = 0.0)]
    leave: f64,
    /// Never send preset phrases.
    #[arg(long)]
    no_phrases: bool,
}

#[derive(Args, Debug, Clone)]
struct Common {
    /// Server base URL.
    #[arg(long, default_value = "http://127.0.0.1:8090")]
    base_url: String,
    /// Stall limit in ms (default derived from the turn length).
    #[arg(long)]
    stall_ms: Option<u64>,
    /// Seconds a game may take.
    #[arg(long, default_value_t = 5400)]
    game_timeout_s: u64,
    /// Base RNG seed.
    #[arg(long, default_value_t = 1)]
    seed: u64,
    /// Account pool file.
    #[arg(long, default_value = ".online/simbots.json")]
    accounts: PathBuf,
    /// Skip the first N pool accounts (lets concurrent runs use disjoint accounts).
    #[arg(long, default_value_t = 0)]
    first_account: usize,
    /// Bearer token of `/metrics`; enables check 6 (dedicated server, one run at a time).
    #[arg(long, env = "METRICS_TOKEN", hide_env_values = true)]
    metrics_token: Option<String>,
}

#[derive(Subcommand, Debug)]
enum Cmd {
    /// Play N games, K simbots each (the first hosts a private room, or all Quick Join).
    Run {
        /// Games to play.
        #[arg(long, default_value_t = 1)]
        games: usize,
        /// Simbots per game (1-4); the rest are server bot-fill.
        #[arg(long, default_value_t = 4)]
        sims: usize,
        /// How simbots find the room: `code` (host + join by code, default) or `quick`.
        #[arg(long, default_value = "code")]
        join: String,
        /// Games in flight at once.
        #[arg(long, default_value_t = 1)]
        parallel: usize,
        /// Turn length for created rooms (5, 10, 15 or 30).
        #[arg(long, default_value_t = 10)]
        turn_seconds: u16,
        #[command(flatten)]
        behaviour: Behaviour,
        #[command(flatten)]
        common: Common,
    },
    /// Fill seats of a room a person created.
    Join {
        /// Invite code shown in the room.
        #[arg(long)]
        code: String,
        /// Number of simbots to seat (1-3).
        #[arg(long)]
        count: usize,
        #[command(flatten)]
        behaviour: Behaviour,
        #[command(flatten)]
        common: Common,
    },
    /// Create a private room, print `INVITE <code> ROOM <id>`, and play until it ends.
    Host {
        /// Number of simbots (1-3); the rest of the seats are for people or bot-fill.
        #[arg(long)]
        count: usize,
        /// Turn length (5, 10, 15 or 30).
        #[arg(long, default_value_t = 10)]
        turn_seconds: u16,
        #[command(flatten)]
        behaviour: Behaviour,
        #[command(flatten)]
        common: Common,
    },
    /// Make sure the pool has N registered accounts (run once before parallel runs).
    EnsureAccounts {
        /// Number of accounts.
        #[arg(long)]
        count: usize,
        /// Server base URL.
        #[arg(long, default_value = "http://127.0.0.1:8090")]
        base_url: String,
        /// Account pool file.
        #[arg(long, default_value = ".online/simbots.json")]
        accounts: PathBuf,
    },
    /// Give accounts beta access (Quick Join needs it, D23).
    GrantBeta {
        /// One account email.
        #[arg(long)]
        email: Option<String>,
        /// Every simbot in the pool file.
        #[arg(long)]
        sims: bool,
        /// Account pool file.
        #[arg(long, default_value = ".online/simbots.json")]
        accounts: PathBuf,
    },
}

#[derive(Serialize)]
struct Output {
    #[serde(flatten)]
    summary: Summary,
    sim: SimSummary,
    /// Room ids of this run's games (AD50: scenario facts count only these).
    rooms: Vec<uuid::Uuid>,
    /// Games where at least one client saw `GameOver`.
    games_observed: u32,
}

async fn connect_db() -> Option<sqlx::PgPool> {
    for p in ["server/.env", "../server/.env", ".env"] {
        let _ = dotenvy::from_path(p);
    }
    let url = std::env::var("DATABASE_URL").ok()?;
    match sqlx::postgres::PgPoolOptions::new().max_connections(2).connect(&url).await {
        Ok(p) => Some(p),
        Err(e) => {
            eprintln!("database unavailable: {e}");
            None
        }
    }
}

async fn scrape(http: &reqwest::Client, base: &str, token: &str) -> Option<String> {
    let resp = http.get(format!("{}/metrics", base.trim_end_matches('/'))).bearer_auth(token).send().await.ok()?;
    resp.status().is_success().then_some(())?;
    resp.text().await.ok()
}

fn profile(b: &Behaviour) -> Result<HumanProfile, String> {
    for (n, v) in [("sit-out", b.sit_out), ("drop", b.drop), ("long-drop", b.long_drop), ("leave", b.leave)] {
        if !(0.0..=1.0).contains(&v) {
            return Err(format!("--{n} must be a probability in 0..=1"));
        }
    }
    if b.pace.is_nan() || b.pace < 0.0 {
        return Err("--pace must be >= 0".into());
    }
    Ok(HumanProfile { pace: b.pace, sit_out: b.sit_out, drop: b.drop, long_drop: b.long_drop, leave: b.leave, phrases: !b.no_phrases })
}

struct Plan {
    games: usize,
    sims: usize,
    mode: Mode,
    parallel: usize,
    turn_seconds: u16,
    stdout_invite: bool,
}

async fn play(plan: Plan, b: Behaviour, c: Common) -> std::process::ExitCode {
    let profile = match profile(&b) {
        Ok(p) => p,
        Err(e) => {
            eprintln!("{e}");
            return std::process::ExitCode::from(2);
        }
    };
    if !(1..=4).contains(&plan.sims) || ![5, 10, 15, 30].contains(&plan.turn_seconds) {
        eprintln!("--sims/--count must be 1..=4 and --turn-seconds one of 5, 10, 15, 30");
        return std::process::ExitCode::from(2);
    }
    let pool = match AccountPool::load(c.accounts.clone(), c.first_account) {
        Ok(p) => Arc::new(p),
        Err(e) => {
            eprintln!("accounts: {e:#}");
            return std::process::ExitCode::from(2);
        }
    };
    let http = reqwest::Client::new();
    let db = connect_db().await;
    if db.is_none() {
        eprintln!("warning: persistence check (5) disabled");
    }
    let opts = SimOpts {
        base_url: c.base_url.clone(),
        stall_ms: c.stall_ms,
        game_timeout_s: c.game_timeout_s,
        seed: c.seed,
        db,
        http: http.clone(),
        profile,
        turn_seconds: plan.turn_seconds,
        invite_to_stdout: plan.stdout_invite,
    };
    let before = match &c.metrics_token {
        Some(t) => scrape(&http, &c.base_url, t).await,
        None => None,
    };
    let start = Instant::now();
    let sem = Arc::new(Semaphore::new(plan.parallel.max(1)));
    let mut tasks = Vec::new();
    for i in 0..plan.games {
        let (opts, sem, pool, mode, sims) = (opts.clone(), sem.clone(), pool.clone(), plan.mode.clone(), plan.sims);
        tasks.push(tokio::spawn(async move {
            let _permit = sem.acquire_owned().await;
            let (r, s) = run_sim_game(&opts, &pool, i as u64, &mode, sims).await;
            eprintln!("game {i}: finished={} failures={} audits={} {:.1}s", r.finished, r.failures.len(), r.audits, r.duration_s);
            for f in &r.failures {
                eprintln!("  [{:?}] {}", f.check, f.detail);
            }
            (r, s)
        }));
    }
    let mut reports: Vec<GameReport> = Vec::new();
    let mut stats = SimStats::default();
    for t in tasks {
        match t.await {
            Ok((r, s)) => {
                reports.push(r);
                stats.merge(s);
            }
            Err(e) => eprintln!("game task panicked: {e}"),
        }
    }
    let mut summary = summarize(&reports, start.elapsed().as_secs_f64());
    if let (Some(t), Some(before)) = (&c.metrics_token, &before) {
        let started = reports.iter().filter(|r| r.room_id.is_some()).count();
        let deadline = Instant::now() + std::time::Duration::from_secs(5);
        loop {
            let after = scrape(&http, &c.base_url, t).await.unwrap_or_default();
            let f = check_metrics(before, &after, started, summary.finished);
            if f.is_empty() || Instant::now() > deadline {
                summary.metrics_failures = f;
                break;
            }
            tokio::time::sleep(std::time::Duration::from_millis(500)).await;
        }
        summary.metrics_checked = true;
    }
    let ok = summary.failed_games == 0 && summary.metrics_failures.is_empty() && reports.len() == plan.games;
    match serde_json::to_string_pretty(&Output { summary, sim: stats.summary(), rooms: reports.iter().filter_map(|r| r.room_id).collect(), games_observed: stats.games_observed }) {
        Ok(s) => println!("{s}"),
        Err(e) => eprintln!("summary: {e}"),
    }
    if ok {
        std::process::ExitCode::SUCCESS
    } else {
        std::process::ExitCode::FAILURE
    }
}

#[tokio::main]
async fn main() -> std::process::ExitCode {
    match Cli::parse().cmd {
        Cmd::Run { games, sims, join, parallel, turn_seconds, behaviour, common } => {
            let mode = match join.as_str() {
                "code" => Mode::Host,
                "quick" => Mode::Quick,
                other => {
                    eprintln!("--join must be `code` or `quick`, got {other}");
                    return std::process::ExitCode::from(2);
                }
            };
            play(Plan { games, sims, mode, parallel, turn_seconds, stdout_invite: false }, behaviour, common).await
        }
        Cmd::Join { code, count, behaviour, common } => {
            play(Plan { games: 1, sims: count, mode: Mode::Code(code), parallel: 1, turn_seconds: 10, stdout_invite: false }, behaviour, common).await
        }
        Cmd::Host { count, turn_seconds, behaviour, common } => {
            play(Plan { games: 1, sims: count, mode: Mode::Host, parallel: 1, turn_seconds, stdout_invite: true }, behaviour, common).await
        }
        Cmd::EnsureAccounts { count, base_url, accounts } => {
            let pool = match AccountPool::load(accounts, 0) {
                Ok(p) => p,
                Err(e) => {
                    eprintln!("accounts: {e:#}");
                    return std::process::ExitCode::FAILURE;
                }
            };
            let http = reqwest::Client::new();
            let leased = match pool.lease(count).await {
                Ok(l) => l,
                Err(e) => {
                    eprintln!("accounts: {e:#}");
                    return std::process::ExitCode::FAILURE;
                }
            };
            for (i, a) in leased {
                let name = a.username.clone();
                if let Err(e) = soak::sim::login_or_register(&http, base_url.trim_end_matches('/'), &pool, i, a).await {
                    eprintln!("{name}: {e:#}");
                    return std::process::ExitCode::FAILURE;
                }
            }
            println!("{count} simbot account(s) ready");
            std::process::ExitCode::SUCCESS
        }
        Cmd::GrantBeta { email, sims, accounts } => {
            let Some(db) = connect_db().await else {
                eprintln!("DATABASE_URL is not configured");
                return std::process::ExitCode::FAILURE;
            };
            let mut emails: Vec<String> = email.into_iter().collect();
            if sims {
                match AccountPool::load(accounts, 0) {
                    Ok(p) => emails.extend(p.all().await.into_iter().map(|a| a.email)),
                    Err(e) => {
                        eprintln!("accounts: {e:#}");
                        return std::process::ExitCode::FAILURE;
                    }
                }
            }
            if emails.is_empty() {
                eprintln!("give --email or --sims (with a populated account file)");
                return std::process::ExitCode::from(2);
            }
            match grant_beta(&db, &emails).await {
                Ok(n) => {
                    println!("beta access set for {n} account(s)");
                    std::process::ExitCode::SUCCESS
                }
                Err(e) => {
                    eprintln!("grant-beta: {e:#}");
                    std::process::ExitCode::FAILURE
                }
            }
        }
    }
}
