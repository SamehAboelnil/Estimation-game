//! Match statistics: per-game rows, intervals and the paired comparison of two runs.
use std::collections::HashMap;
use std::fs;

/// Wilson 95% interval for a proportion.
pub fn wilson(k: f64, n: f64) -> (f64, f64) {
    if n <= 0.0 {
        return (0.0, 1.0);
    }
    let z = 1.96f64;
    let p = k / n;
    let d = 1.0 + z * z / n;
    let c = p + z * z / (2.0 * n);
    let m = z * (p * (1.0 - p) / n + z * z / (4.0 * n * n)).sqrt();
    ((c - m) / d, (c + m) / d)
}

/// Mean and standard error.
pub fn mean_se(xs: &[f64]) -> (f64, f64) {
    let n = xs.len() as f64;
    if xs.is_empty() {
        return (0.0, 0.0);
    }
    let m = xs.iter().sum::<f64>() / n;
    if xs.len() < 2 {
        return (m, 0.0);
    }
    let var = xs.iter().map(|x| (x - m).powi(2)).sum::<f64>() / (n - 1.0);
    (m, (var / n).sqrt())
}

/// One game row of a results TSV.
#[derive(Clone, Debug, Default)]
pub struct Row {
    /// Deal id.
    pub deal: u64,
    /// SamehTheBot score.
    pub score: f64,
    /// Best opponent score.
    pub best_opp: f64,
    /// Win (1), tie (0.5), loss (0).
    pub win: f64,
    /// Scored non-dash estimates.
    pub est: f64,
    /// Exact ones.
    pub exact: f64,
    /// Caller rounds.
    pub caller: f64,
    /// Caller rounds made.
    pub caller_made: f64,
}

/// TSV header matching [`Row::line`].
pub const HEADER: &str = "deal\tscore\tbest_opp\twin\test\texact\tcaller\tcaller_made";

impl Row {
    /// Tab-separated line.
    pub fn line(&self) -> String {
        format!(
            "{}\t{}\t{}\t{}\t{}\t{}\t{}\t{}",
            self.deal, self.score, self.best_opp, self.win, self.est, self.exact, self.caller, self.caller_made
        )
    }
}

/// Reads a results TSV.
pub fn read_rows(path: &str) -> Vec<Row> {
    fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .skip(1)
        .filter_map(|l| {
            let f: Vec<f64> = l.split('\t').filter_map(|x| x.parse().ok()).collect();
            (f.len() >= 8).then(|| Row {
                deal: f[0] as u64,
                score: f[1],
                best_opp: f[2],
                win: f[3],
                est: f[4],
                exact: f[5],
                caller: f[6],
                caller_made: f[7],
            })
        })
        .collect()
}

/// Summary of one run.
pub fn summarize(label: &str, rows: &[Row]) -> String {
    let n = rows.len() as f64;
    let wins: f64 = rows.iter().map(|r| r.win).sum();
    let (lo, hi) = wilson(wins, n);
    let (m, se) = mean_se(&rows.iter().map(|r| r.score).collect::<Vec<_>>());
    let est: f64 = rows.iter().map(|r| r.est).sum();
    let exact: f64 = rows.iter().map(|r| r.exact).sum();
    let c: f64 = rows.iter().map(|r| r.caller).sum();
    let cm: f64 = rows.iter().map(|r| r.caller_made).sum();
    format!(
        "{label}: games {}  win rate {:.1}% (95% CI {:.1}-{:.1})  mean score {m:.1} (se {se:.1})  exact {:.1}% ({exact}/{est})  caller made {:.1}% ({cm}/{c})",
        rows.len(),
        100.0 * wins / n.max(1.0),
        100.0 * lo,
        100.0 * hi,
        100.0 * exact / est.max(1.0),
        100.0 * cm / c.max(1.0),
    )
}

/// Paired comparison of run B against run A on shared deals.
pub fn compare(a: &[Row], b: &[Row]) -> String {
    let bm: HashMap<u64, &Row> = b.iter().map(|r| (r.deal, r)).collect();
    let pairs: Vec<(&Row, &Row)> = a.iter().filter_map(|x| bm.get(&x.deal).map(|y| (x, *y))).collect();
    let dscore: Vec<f64> = pairs.iter().map(|(x, y)| y.score - x.score).collect();
    let dwin: Vec<f64> = pairs.iter().map(|(x, y)| y.win - x.win).collect();
    let (ms, ses) = mean_se(&dscore);
    let (mw, sew) = mean_se(&dwin);
    let better = pairs.iter().filter(|(x, y)| y.win > x.win).count();
    let worse = pairs.iter().filter(|(x, y)| y.win < x.win).count();
    let ex = |rs: &[(&Row, &Row)], pick: fn(&(&Row, &Row)) -> (f64, f64)| -> f64 {
        let (s, d): (f64, f64) = rs.iter().map(pick).fold((0.0, 0.0), |acc, v| (acc.0 + v.0, acc.1 + v.1));
        s / d.max(1.0)
    };
    let exact_a = ex(&pairs, |(x, _)| (x.exact, x.est));
    let exact_b = ex(&pairs, |(_, y)| (y.exact, y.est));
    format!(
        "paired on {} deals: B-A mean score {ms:+.1} (95% CI {:+.1} to {:+.1}); B-A win rate {:+.1} pts (95% CI {:+.1} to {:+.1}); B won where A lost {better}, A won where B lost {worse}; exact rate A {:.1}% B {:.1}%",
        pairs.len(),
        ms - 1.96 * ses,
        ms + 1.96 * ses,
        100.0 * mw,
        100.0 * (mw - 1.96 * sew),
        100.0 * (mw + 1.96 * sew),
        100.0 * exact_a,
        100.0 * exact_b,
    )
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn wilson_known_value() {
        let (lo, hi) = wilson(50.0, 100.0);
        assert!((lo - 0.404).abs() < 0.01 && (hi - 0.596).abs() < 0.01);
    }

    #[test]
    fn compare_pairs_by_deal() {
        let r = |deal, score, win| Row { deal, score, win, est: 10.0, exact: 5.0, ..Row::default() };
        let a = vec![r(1, 10.0, 0.0), r(2, 20.0, 1.0)];
        let b = vec![r(2, 30.0, 1.0), r(1, 50.0, 1.0), r(3, 0.0, 0.0)];
        let s = compare(&a, &b);
        assert!(s.contains("paired on 2 deals"), "{s}");
        assert!(s.contains("+25.0"), "{s}");
    }
}
