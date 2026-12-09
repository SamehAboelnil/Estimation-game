//! Per-game reports and the run summary (AD40).
use crate::checks::{Check, Failure};
use serde::Serialize;
use std::collections::BTreeMap;
use uuid::Uuid;

/// Outcome of one soak game.
#[derive(Serialize, Clone, Debug)]
pub struct GameReport {
    /// The room, if one was created.
    pub room_id: Option<Uuid>,
    /// A `GameOver` was observed by every client.
    pub finished: bool,
    /// Every failed check.
    pub failures: Vec<Failure>,
    /// Wall time of the game in seconds.
    pub duration_s: f64,
    /// Number of commit-reveal audits performed (summed over clients).
    pub audits: u32,
    /// `Error` frames the server sent (informational).
    pub server_errors: u32,
    /// Socket drops followed by a rejoin (summed over clients).
    pub drops: u32,
    /// Clients that sent Leave.
    pub leaves: usize,
    /// Setup attempts repeated because the room filled with bots first.
    pub setup_retries: u32,
}

/// Aggregate of a whole run, printed as JSON on stdout.
#[derive(Serialize, Debug, PartialEq)]
pub struct Summary {
    /// Games attempted.
    pub games: usize,
    /// Games that reached `GameOver` for every client.
    pub finished: usize,
    /// Games with at least one stall failure.
    pub stalls: usize,
    /// Failed checks other than stalls and setup, counted per check.
    pub disputes: BTreeMap<Check, usize>,
    /// Games that failed during setup.
    pub setup_failures: usize,
    /// Games with any failure.
    pub failed_games: usize,
    /// Commit-reveal audits performed.
    pub audits: u32,
    /// Server `Error` frames received.
    pub server_errors: u32,
    /// Socket drops followed by a rejoin.
    pub drops: u32,
    /// Clients that left for good.
    pub leaves: usize,
    /// Setup retries after `ROOM_FULL`.
    pub setup_retries: u32,
    /// Median game duration in seconds.
    pub p50_s: f64,
    /// 95th percentile game duration in seconds.
    pub p95_s: f64,
    /// Wall time of the run in seconds.
    pub wall_s: f64,
    /// Whether the `/metrics` check (6) ran.
    pub metrics_checked: bool,
    /// Failed `/metrics` checks.
    pub metrics_failures: Vec<Failure>,
}

/// Nearest-rank percentile of `sorted` (ascending); 0 for an empty slice.
pub fn percentile(sorted: &[f64], p: f64) -> f64 {
    if sorted.is_empty() {
        return 0.0;
    }
    let rank = (p / 100.0 * sorted.len() as f64).ceil().max(1.0) as usize;
    sorted[rank.min(sorted.len()) - 1]
}

/// Builds the summary of `reports`.
pub fn summarize(reports: &[GameReport], wall_s: f64) -> Summary {
    let has = |r: &GameReport, c: Check| r.failures.iter().any(|f| f.check == c);
    let mut disputes: BTreeMap<Check, usize> = BTreeMap::new();
    for r in reports {
        for f in &r.failures {
            if f.check != Check::Stall && f.check != Check::Setup {
                *disputes.entry(f.check).or_default() += 1;
            }
        }
    }
    let mut durations: Vec<f64> = reports.iter().filter(|r| r.finished).map(|r| r.duration_s).collect();
    durations.sort_by(f64::total_cmp);
    Summary {
        games: reports.len(),
        finished: reports.iter().filter(|r| r.finished).count(),
        stalls: reports.iter().filter(|r| has(r, Check::Stall)).count(),
        disputes,
        setup_failures: reports.iter().filter(|r| has(r, Check::Setup)).count(),
        failed_games: reports.iter().filter(|r| !r.failures.is_empty() || !r.finished).count(),
        audits: reports.iter().map(|r| r.audits).sum(),
        server_errors: reports.iter().map(|r| r.server_errors).sum(),
        drops: reports.iter().map(|r| r.drops).sum(),
        leaves: reports.iter().map(|r| r.leaves).sum(),
        setup_retries: reports.iter().map(|r| r.setup_retries).sum(),
        p50_s: percentile(&durations, 50.0),
        p95_s: percentile(&durations, 95.0),
        wall_s,
        metrics_checked: false,
        metrics_failures: vec![],
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn rep(finished: bool, failures: Vec<Failure>, d: f64) -> GameReport {
        GameReport { room_id: None, finished, failures, duration_s: d, audits: 18, server_errors: 0, drops: 0, leaves: 0, setup_retries: 0 }
    }

    #[test]
    fn percentiles_use_nearest_rank() {
        let v: Vec<f64> = (1..=100).map(f64::from).collect();
        assert_eq!(percentile(&v, 50.0), 50.0);
        assert_eq!(percentile(&v, 95.0), 95.0);
        assert_eq!(percentile(&[], 95.0), 0.0);
        assert_eq!(percentile(&[7.0], 95.0), 7.0);
    }

    #[test]
    fn summary_counts_stalls_disputes_and_failed_games() {
        let rs = vec![
            rep(true, vec![], 10.0),
            rep(false, vec![Failure::new(Check::Stall, "x")], 600.0),
            rep(true, vec![Failure::new(Check::Scores, "y"), Failure::new(Check::Scores, "z")], 12.0),
        ];
        let s = summarize(&rs, 30.0);
        assert_eq!((s.games, s.finished, s.stalls, s.failed_games), (3, 2, 1, 2));
        assert_eq!(s.disputes.get(&Check::Scores), Some(&2));
        assert_eq!(s.audits, 54);
    }
}
