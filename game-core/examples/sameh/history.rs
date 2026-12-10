//! Append-only history: `games.jsonl`, `rounds.jsonl`, and the generated `HISTORY.md`.
use serde_json::{json, Value};
use std::fs;
use std::io::Write;
use std::path::Path;
use std::time::{SystemTime, UNIX_EPOCH};

/// One SamehTheBot move.
#[derive(Clone, Debug)]
pub struct MoveRec {
    /// Phase label.
    pub phase: String,
    /// Action line.
    pub action: String,
    /// `forced`, `search`, `llm`, `fallback`, `playbook`.
    pub decider: String,
    /// Search options (action line, expected points), best first.
    pub options: Vec<(String, f64)>,
    /// The LLM was consulted and chose a different action than search.
    pub llm_changed: bool,
}

/// One finished trick.
#[derive(Clone, Debug)]
pub struct TrickRec {
    /// Leading seat.
    pub leader: usize,
    /// (seat, card) in play order.
    pub cards: Vec<(usize, String)>,
    /// Winner seat.
    pub winner: usize,
}

/// One round as SamehTheBot lived it.
#[derive(Clone, Debug, Default)]
pub struct RoundRec {
    /// Round 1..=18.
    pub round: u8,
    /// Dealt hand, as shown at the start of the round.
    pub hand: Vec<String>,
    /// Trump name or `-`.
    pub trump: String,
    /// Caller seat.
    pub caller: Option<usize>,
    /// Void round.
    pub voided: bool,
    /// Multiplier.
    pub multiplier: u8,
    /// Roles by seat.
    pub roles: Vec<String>,
    /// Promises by seat.
    pub promises: Vec<u8>,
    /// Tricks by seat.
    pub tricks: Vec<u8>,
    /// Points by seat.
    pub points: Vec<i32>,
    /// SamehTheBot moves.
    pub moves: Vec<MoveRec>,
    /// All tricks played.
    pub tricks_played: Vec<TrickRec>,
}

/// One finished game.
#[derive(Clone, Debug)]
pub struct GameRec {
    /// Unique id.
    pub id: String,
    /// Deal number (seed family).
    pub deal: u64,
    /// UTC timestamp.
    pub date: String,
    /// Policy version.
    pub policy: String,
    /// Model name.
    pub model: String,
    /// LLM on or off.
    pub llm_on: bool,
    /// Final scores by seat.
    pub scores: [i32; 4],
    /// `win`, `tie` or `loss`.
    pub result: String,
    /// Rounds.
    pub rounds: Vec<RoundRec>,
}

/// UTC ISO-8601 now, second precision.
pub fn now_iso() -> String {
    let secs = SystemTime::now().duration_since(UNIX_EPOCH).map_or(0, |d| d.as_secs());
    iso_from_secs(secs)
}

/// Seconds since the epoch to `YYYY-MM-DDTHH:MM:SSZ`.
pub fn iso_from_secs(secs: u64) -> String {
    let days = (secs / 86_400) as i64;
    let rem = secs % 86_400;
    let z = days + 719_468;
    let era = z.div_euclid(146_097);
    let doe = z.rem_euclid(146_097);
    let yoe = (doe - doe / 1460 + doe / 36_524 - doe / 146_096) / 365;
    let y = yoe + era * 400;
    let doy = doe - (365 * yoe + yoe / 4 - yoe / 100);
    let mp = (5 * doy + 2) / 153;
    let d = doy - (153 * mp + 2) / 5 + 1;
    let m = if mp < 10 { mp + 3 } else { mp - 9 };
    let y = if m <= 2 { y + 1 } else { y };
    format!("{y:04}-{m:02}-{d:02}T{:02}:{:02}:{:02}Z", rem / 3600, (rem % 3600) / 60, rem % 60)
}

/// Appends the game and its rounds to the history files in `dir`, then rewrites `HISTORY.md`.
pub fn record(dir: &Path, g: &GameRec) -> std::io::Result<()> {
    fs::create_dir_all(dir)?;
    let mut gf = fs::OpenOptions::new().create(true).append(true).open(dir.join("games.jsonl"))?;
    writeln!(
        gf,
        "{}",
        json!({
            "id": g.id, "deal": g.deal, "date": g.date, "policy": g.policy,
            "llm": {"model": g.model, "on": g.llm_on}, "scores": g.scores, "result": g.result,
        })
    )?;
    let mut rf = fs::OpenOptions::new().create(true).append(true).open(dir.join("rounds.jsonl"))?;
    for r in &g.rounds {
        let moves: Vec<Value> = r
            .moves
            .iter()
            .map(|m| {
                json!({
                    "phase": m.phase, "action": m.action, "decider": m.decider,
                    "options": m.options.iter().map(|(a, e)| json!([a, (e * 100.0).round() / 100.0])).collect::<Vec<_>>(),
                    "llm_changed": m.llm_changed,
                })
            })
            .collect();
        let tricks: Vec<Value> = r
            .tricks_played
            .iter()
            .map(|t| json!({"leader": t.leader, "cards": t.cards.iter().map(|(s, c)| json!([s, c])).collect::<Vec<_>>(), "winner": t.winner}))
            .collect();
        writeln!(
            rf,
            "{}",
            json!({
                "game": g.id, "deal": g.deal, "round": r.round, "policy": g.policy, "hand": r.hand,
                "trump": r.trump, "caller": r.caller, "void": r.voided, "multiplier": r.multiplier,
                "roles": r.roles, "promises": r.promises, "tricks": r.tricks, "points": r.points,
                "moves": moves, "tricks_played": tricks,
            })
        )?;
    }
    regenerate(dir)
}

fn read_lines(path: &Path) -> Vec<Value> {
    fs::read_to_string(path)
        .unwrap_or_default()
        .lines()
        .filter_map(|l| serde_json::from_str::<Value>(l).ok())
        .collect()
}

fn pct(n: usize, d: usize) -> String {
    if d == 0 {
        "n/a".into()
    } else {
        format!("{:.0}%", 100.0 * n as f64 / d as f64)
    }
}

/// Rebuilds `HISTORY.md` from the two jsonl files.
pub fn regenerate(dir: &Path) -> std::io::Result<()> {
    let games = read_lines(&dir.join("games.jsonl"));
    let rounds = read_lines(&dir.join("rounds.jsonl"));
    let md = render_md(&games, &rounds);
    fs::write(dir.join("HISTORY.md"), md)
}

fn score_of(v: &Value, i: usize) -> i64 {
    v["scores"][i].as_i64().unwrap_or(0)
}

/// Markdown text from parsed history lines.
pub fn render_md(games: &[Value], rounds: &[Value]) -> String {
    let mut out = String::from("# SamehTheBot history\n\nGenerated from `games.jsonl` and `rounds.jsonl` (append-only). Do not edit by hand.\n");
    out.push_str("Cards: S spades, H hearts, D diamonds, C clubs, T ten. Move tags: `s` search, `l` LLM, `f` forced, `b` fallback, `p` playbook, none = fixed rule.\n");
    out.push_str("Imported rows (policy `playbook-v1`, games 15-17) come from `baseline-games-15-17.md`, which has their rounds.\n\n");

    // Per policy version.
    let mut policies: Vec<String> = Vec::new();
    for g in games {
        let p = g["policy"].as_str().unwrap_or("?").to_string();
        if !policies.contains(&p) {
            policies.push(p);
        }
    }
    out.push_str("## Record by policy version\n\n| Policy | Games | Wins | Ties | Win rate | Mean score | Mean opponent | Exact estimates | Caller made |\n|---|---|---|---|---|---|---|---|---|\n");
    for p in &policies {
        let gs: Vec<&Value> = games.iter().filter(|g| g["policy"].as_str() == Some(p)).collect();
        let wins = gs.iter().filter(|g| g["result"] == "win").count();
        let ties = gs.iter().filter(|g| g["result"] == "tie").count();
        let mean: f64 = gs.iter().map(|g| score_of(g, 0) as f64).sum::<f64>() / gs.len() as f64;
        let opp: f64 = gs.iter().map(|g| (1..4).map(|i| score_of(g, i) as f64).sum::<f64>() / 3.0).sum::<f64>() / gs.len() as f64;
        let (mut est, mut exact, mut cr, mut cm) = (0, 0, 0, 0);
        for r in rounds.iter().filter(|r| r["policy"].as_str() == Some(p) && r["void"] != true) {
            let role = r["roles"][0].as_str().unwrap_or("");
            if role == "Dash" || role.is_empty() {
                continue;
            }
            est += 1;
            let made = r["promises"][0] == r["tricks"][0];
            exact += usize::from(made);
            if role == "Caller" {
                cr += 1;
                cm += usize::from(made);
            }
        }
        out.push_str(&format!(
            "| {p} | {} | {wins} | {ties} | {} | {mean:.1} | {opp:.1} | {} ({exact}/{est}) | {} ({cm}/{cr}) |\n",
            gs.len(),
            pct(wins, gs.len()),
            pct(exact, est),
            pct(cm, cr),
        ));
    }

    out.push_str("\n## Games in order\n\n| # | Date (UTC) | Deal | Policy | LLM | SamehTheBot | Opponents | Result |\n|---|---|---|---|---|---|---|---|\n");
    for (n, g) in games.iter().enumerate() {
        let llm = if g["llm"]["on"] == true { "on" } else { "off" };
        out.push_str(&format!(
            "| {} | {} | {} | {} | {llm} | {} | {}, {}, {} | {} |\n",
            n + 1,
            g["date"].as_str().unwrap_or(""),
            g["deal"],
            g["policy"].as_str().unwrap_or(""),
            score_of(g, 0),
            score_of(g, 1),
            score_of(g, 2),
            score_of(g, 3),
            g["result"].as_str().unwrap_or(""),
        ));
    }

    for g in games {
        let id = g["id"].as_str().unwrap_or("");
        let rs: Vec<&Value> = rounds.iter().filter(|r| r["game"].as_str() == Some(id)).collect();
        if rs.is_empty() {
            continue;
        }
        out.push_str(&format!(
            "\n## Game {id}: deal {}, {}, LLM {}, {} to {}, {}\n\n| Round | Hand dealt | Trump | Role | Promised | Won | Points | Running | Moves |\n|---|---|---|---|---|---|---|---|---|\n",
            g["deal"],
            g["policy"].as_str().unwrap_or(""),
            if g["llm"]["on"] == true { "on" } else { "off" },
            score_of(g, 0),
            (1..4).map(|i| score_of(g, i).to_string()).collect::<Vec<_>>().join("/"),
            g["result"].as_str().unwrap_or(""),
        ));
        let mut running = 0i64;
        for r in rs {
            let pts = r["points"][0].as_i64().unwrap_or(0);
            running += pts;
            let hand = r["hand"].as_array().map(|a| a.iter().filter_map(Value::as_str).collect::<Vec<_>>().join(" ")).unwrap_or_default();
            let void = r["void"] == true;
            let moves = r["moves"]
                .as_array()
                .map(|a| {
                    a.iter()
                        .map(|m| {
                            let tag = match m["decider"].as_str().unwrap_or("") {
                                "search" => "s",
                                "llm" => "l",
                                "forced" => "f",
                                "fallback" => "b",
                                "playbook" => "p",
                                _ => "",
                            };
                            let act = m["action"].as_str().unwrap_or("").replace("PLAY ", "");
                            if tag.is_empty() { act } else { format!("{act}`{tag}`") }
                        })
                        .collect::<Vec<_>>()
                        .join(" ")
                })
                .unwrap_or_default();
            out.push_str(&format!(
                "| {} | {hand} | {} | {} | {} | {} | {pts} | {running} | {moves} |\n",
                r["round"],
                r["trump"].as_str().unwrap_or("-"),
                if void { "Void" } else { r["roles"][0].as_str().unwrap_or("") },
                if void { "-".into() } else { r["promises"][0].to_string() },
                if void { "-".into() } else { r["tricks"][0].to_string() },
            ));
        }
    }
    out
}

/// True if `dir` already holds a game with this id.
#[cfg(test)]
pub fn has_game(dir: &Path, id: &str) -> bool {
    read_lines(&dir.join("games.jsonl")).iter().any(|g| g["id"].as_str() == Some(id))
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn iso_dates() {
        assert_eq!(iso_from_secs(0), "1970-01-01T00:00:00Z");
        assert_eq!(iso_from_secs(1_796_914_800), "2026-12-10T15:00:00Z");
    }

    #[test]
    fn record_and_render_round_trip() {
        let dir = std::env::temp_dir().join(format!("sameh-hist-{}", std::process::id()));
        let _ = fs::remove_dir_all(&dir);
        let g = GameRec {
            id: "t1".into(),
            deal: 7,
            date: "2026-12-10T00:00:00Z".into(),
            policy: "search-v2".into(),
            model: "m".into(),
            llm_on: false,
            scores: [10, 5, 0, -5],
            result: "win".into(),
            rounds: vec![RoundRec {
                round: 1,
                hand: vec!["AS".into(), "2H".into()],
                trump: "Spades".into(),
                roles: vec!["Caller".into(); 4],
                promises: vec![1, 0, 0, 0],
                tricks: vec![1, 0, 0, 0],
                points: vec![11, 0, 0, 0],
                moves: vec![MoveRec { phase: "play".into(), action: "PLAY AS".into(), decider: "search".into(), options: vec![("PLAY AS".into(), 11.0)], llm_changed: false }],
                ..RoundRec::default()
            }],
        };
        record(&dir, &g).unwrap();
        record(&dir, &GameRec { id: "t2".into(), ..g.clone() }).unwrap();
        let md = fs::read_to_string(dir.join("HISTORY.md")).unwrap();
        assert!(md.contains("| search-v2 | 2 | 2 | 0 | 100% |"), "{md}");
        assert!(md.contains("AS`s`"));
        assert!(has_game(&dir, "t2"));
        assert_eq!(fs::read_to_string(dir.join("games.jsonl")).unwrap().lines().count(), 2);
        let _ = fs::remove_dir_all(&dir);
    }
}
