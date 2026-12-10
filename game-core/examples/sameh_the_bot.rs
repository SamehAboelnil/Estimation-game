//! SamehTheBot: seat 0 plays by sampled-rollout search (policy `search-v2`) or by the old fixed
//! playbook (`playbook-v1`); seats 1-3 are the Expert bot. An optional local LLM breaks near-ties.
//! Handover and measurements: `docs/sameh-the-bot.md`.
//!
//! ```text
//! SAMEH_BIAS is gone; see the variable table in the handover. Typical run:
//! SAMEH_OFFSET=20 SAMEH_GAMES=3 cargo run -p game-core --example sameh_the_bot
//! ```
#[path = "sameh/history.rs"]
mod history;
#[path = "sameh/llm.rs"]
mod llm;
#[path = "sameh/stats.rs"]
mod stats;

use game_core::ai::decide;
use game_core::ai::sameh::fmt::{self, fmt_action, phase_name, trump_name};
use game_core::ai::sameh::{self, near_ties, playbook, Decider, Move, Params};
use game_core::{Action, Event, Game, GameConfig, Phase, PlayerView, Role, Seat};
use history::{GameRec, MoveRec, RoundRec, TrickRec};
use llm::{Llm, LlmStats};
use rand::SeedableRng;
use rand_chacha::ChaCha20Rng;
use std::collections::BTreeMap;
use std::env;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Instant;

/// Policy version names written to the history.
const POLICY_PLAYBOOK: &str = "playbook-v1";
const POLICY_SEARCH: &str = "search-v2";

#[derive(Clone)]
struct Cfg {
    search: bool,
    params: Params,
    llm_url: String,
    llm_model: String,
    llm_on: bool,
    timing: bool,
    opp: Opp,
    /// Phases where search is allowed; others use the playbook (ablation).
    phases: Vec<String>,
}

/// Who sits in seats 1-3.
#[derive(Clone, Copy, PartialEq, Debug)]
enum Opp {
    Expert,
    Playbook,
    /// Expert with random card plays (probability) and estimates shifted by one (probability).
    Noisy(f64, f64),
}

impl Cfg {
    #[cfg(test)]
    fn plain(search: bool, params: Params) -> Cfg {
        Cfg {
            search,
            params,
            llm_url: String::new(),
            llm_model: String::new(),
            llm_on: false,
            timing: false,
            opp: Opp::Expert,
            phases: ["dash", "auction", "confirm", "estimate", "play"].map(String::from).to_vec(),
        }
    }
}

#[derive(Default)]
struct GameOut {
    rec: Option<GameRec>,
    row: stats::Row,
    deciders: BTreeMap<String, u32>,
    llm: LlmStats,
    times: Vec<(&'static str, f64, bool)>,
    abs_err: f64,
    voids: u32,
    worlds: u64,
}

fn env_or<T: std::str::FromStr>(key: &str, default: T) -> T {
    env::var(key).ok().and_then(|s| s.parse().ok()).unwrap_or(default)
}

fn seed(game: u64, round: u8) -> [u8; 32] {
    let mut s = [0u8; 32];
    s[..8].copy_from_slice(&game.to_le_bytes());
    s[8] = round;
    s[9] = 0x53;
    s
}

fn main() {
    if let Ok(pair) = env::var("SAMEH_COMPARE") {
        let parts: Vec<&str> = pair.split(',').collect();
        if parts.len() == 2 {
            let (a, b) = (stats::read_rows(parts[0]), stats::read_rows(parts[1]));
            println!("{}\n{}\n{}", stats::summarize("A", &a), stats::summarize("B", &b), stats::compare(&a, &b));
        }
        return;
    }
    let hist_dir = PathBuf::from(env_or("SAMEH_HISTORY_DIR", "scripts/sameh-the-bot/history".to_string()));
    if env::var("SAMEH_REGEN").is_ok() {
        history::regenerate(&hist_dir).expect("regenerate");
        println!("wrote {}", hist_dir.join("HISTORY.md").display());
        return;
    }
    let search_on = env_or("SAMEH_POLICY", "search".to_string()) != "playbook";
    let d = Params::default();
    let params = Params {
        samples_play: env_or("SAMEH_SAMPLES_PLAY", d.samples_play),
        samples_bid: env_or("SAMEH_SAMPLES_BID", d.samples_bid),
        switch_margin: env_or("SAMEH_SWITCH", d.switch_margin),
        llm_margin: env_or("SAMEH_LLM_MARGIN", d.llm_margin),
        max_cands: env_or("SAMEH_MAXC", d.max_cands),
        win_bonus: env_or("SAMEH_WINBONUS", d.win_bonus),
        infer_bid: env_or("SAMEH_INFER_BID", d.infer_bid),
        infer_play: env_or("SAMEH_INFER_PLAY", d.infer_play),
        budget: env_or("SAMEH_BUDGET", d.budget),
    };
    let cfg = Cfg {
        search: search_on,
        params,
        llm_url: env_or("SAMEH_LLM_URL", "http://127.0.0.1:8089/v1/chat/completions".to_string()),
        llm_model: env_or("SAMEH_LLM_MODEL", "qwen2.5-3b-instruct".to_string()),
        llm_on: search_on && env_or("SAMEH_LLM", "on".to_string()) != "off",
        timing: env::var("SAMEH_TIMING").is_ok(),
        opp: match env_or("SAMEH_OPP", "expert".to_string()).as_str() {
            "playbook" => Opp::Playbook,
            "noisy" => Opp::Noisy(env_or("SAMEH_NOISE_PLAY", 0.15), env_or("SAMEH_NOISE_EST", 0.25)),
            _ => Opp::Expert,
        },
        phases: env_or("SAMEH_PHASES", "dash,auction,confirm,estimate,play".to_string()).split(',').map(String::from).collect(),
    };
    let games: u64 = env_or("SAMEH_GAMES", 10);
    let offset: u64 = env_or("SAMEH_OFFSET", 0);
    let step: u64 = env_or("SAMEH_STEP", 1);
    let threads: usize = if cfg.llm_on { 1 } else { env_or("SAMEH_THREADS", 1) };
    let record = env_or("SAMEH_RECORD", 1u8) == 1;
    let out_path = env::var("SAMEH_OUT").ok();
    let policy_name = if cfg.search { POLICY_SEARCH } else { POLICY_PLAYBOOK };
    println!(
        "SamehTheBot policy {policy_name}, LLM {}, deals {offset}.. x{games}, threads {threads}, params {:?}",
        if cfg.llm_on { &cfg.llm_model } else { "off" },
        cfg.params
    );
    if cfg.llm_on {
        let l = Llm { url: cfg.llm_url.clone(), model: cfg.llm_model.clone() };
        if let Err(e) = l.wait_ready() {
            eprintln!("{e}");
            std::process::exit(2);
        }
    }
    let next = AtomicU64::new(0);
    let results: Mutex<Vec<(u64, GameOut)>> = Mutex::new(Vec::new());
    std::thread::scope(|s| {
        for _ in 0..threads.max(1) {
            s.spawn(|| loop {
                let i = next.fetch_add(1, Ordering::Relaxed);
                if i >= games {
                    break;
                }
                let deal = offset + i * step;
                let llm = cfg.llm_on.then(|| Llm { url: cfg.llm_url.clone(), model: cfg.llm_model.clone() });
                let out = play_game(deal, &cfg, llm.as_ref());
                if let Some(r) = &out.rec {
                    println!("deal {deal}: SamehTheBot {}  opponents {} {} {}  {}", r.scores[0], r.scores[1], r.scores[2], r.scores[3], r.result);
                }
                if let Ok(mut v) = results.lock() {
                    v.push((deal, out));
                }
            });
        }
    });
    let mut all = results.into_inner().unwrap_or_default();
    all.sort_by_key(|(d, _)| *d);
    if record {
        for (_, o) in &all {
            if let Some(r) = &o.rec {
                if let Err(e) = history::record(&hist_dir, r) {
                    eprintln!("history write failed: {e}");
                }
            }
        }
    }
    let rows: Vec<stats::Row> = all.iter().map(|(_, o)| o.row.clone()).collect();
    if let Some(p) = out_path {
        let mut text = format!("{}\n", stats::HEADER);
        for r in &rows {
            text.push_str(&r.line());
            text.push('\n');
        }
        if let Some(parent) = std::path::Path::new(&p).parent() {
            let _ = fs::create_dir_all(parent);
        }
        fs::write(&p, text).expect("write results");
    }
    println!("\n{}", stats::summarize(policy_name, &rows));
    let abs: f64 = all.iter().map(|(_, o)| o.abs_err).sum();
    let est: f64 = rows.iter().map(|r| r.est).sum();
    let voids: u32 = all.iter().map(|(_, o)| o.voids).sum();
    let opp: f64 = all.iter().filter_map(|(_, o)| o.rec.as_ref()).map(|r| f64::from(r.scores[1] + r.scores[2] + r.scores[3]) / 3.0).sum::<f64>() / all.len().max(1) as f64;
    println!("mean opponent score {opp:.1}  mean |tricks-promise| {:.2}  void rounds {voids}", abs / est.max(1.0));
    let mut deciders: BTreeMap<String, u32> = BTreeMap::new();
    let mut llm = LlmStats::default();
    for (_, o) in &all {
        for (k, v) in &o.deciders {
            *deciders.entry(k.clone()).or_default() += v;
        }
        llm.calls += o.llm.calls;
        llm.valid += o.llm.valid;
        llm.changed += o.llm.changed;
        llm.ms += o.llm.ms;
    }
    println!("deciders {deciders:?}");
    let searched: u32 = deciders.get("search").copied().unwrap_or(0) + deciders.get("llm").copied().unwrap_or(0);
    let worlds: u64 = all.iter().map(|(_, o)| o.worlds).sum();
    println!("mean worlds per searched decision {:.1}", worlds as f64 / f64::from(searched.max(1)));
    if cfg.llm_on {
        println!(
            "LLM: {} calls, {} valid, {} changed the search choice, mean {:.0} ms",
            llm.calls,
            llm.valid,
            llm.changed,
            llm.ms as f64 / f64::from(llm.calls.max(1))
        );
    }
    if cfg.timing {
        let mut by: BTreeMap<&str, Vec<f64>> = BTreeMap::new();
        for (_, o) in &all {
            for (ph, ms, searched) in &o.times {
                if *searched {
                    by.entry(ph).or_default().push(*ms);
                }
            }
        }
        println!("decision time (searched decisions only), ms:");
        for (ph, mut v) in by {
            v.sort_by(f64::total_cmp);
            println!("  {ph:9} n {:6}  median {:8.2}  p95 {:8.2}  worst {:8.2}", v.len(), v[v.len() / 2], v[(v.len() * 95 / 100).min(v.len() - 1)], v[v.len() - 1]);
        }
    }
}

/// Action of an opponent seat (1-3).
fn opp_action(opp: Opp, view: &PlayerView, rng: &mut ChaCha20Rng, noise: &mut ChaCha20Rng) -> Action {
    use rand::Rng;
    if opp == Opp::Playbook {
        return playbook::playbook_action(view).unwrap_or_else(|| expert_fallback(view));
    }
    let base = decide(view, rng).unwrap_or_else(|| expert_fallback(view));
    let Opp::Noisy(p_play, p_est) = opp else { return base };
    match (view.phase, base) {
        (Phase::Playing { .. }, _) if noise.gen_bool(p_play) && !view.legal_actions.is_empty() => {
            view.legal_actions[noise.gen_range(0..view.legal_actions.len() as u32) as usize]
        }
        (Phase::Estimation { .. }, Action::Estimate { num, super_trump: None }) if noise.gen_bool(p_est) => {
            let up = noise.gen_bool(0.5);
            let want = if up { num.saturating_add(1) } else { num.saturating_sub(1) };
            let shifted = Action::Estimate { num: want, super_trump: None };
            if view.legal_actions.contains(&shifted) { shifted } else { base }
        }
        _ => base,
    }
}

fn expert_fallback(view: &PlayerView) -> Action {
    decide(view, &mut ChaCha20Rng::seed_from_u64(1)).or_else(|| view.legal_actions.first().copied()).unwrap_or(Action::Pass)
}

/// Seat 0's decision. `log` is the round's public action log.
fn seat0(view: &PlayerView, log: &[(Seat, Action)], cfg: &Cfg, llm: Option<&Llm>, out: &mut GameOut) -> (Move, bool) {
    if !cfg.search || !cfg.phases.iter().any(|p| p == phase_name(view.phase)) {
        let a = playbook::playbook_action(view).unwrap_or_else(|| expert_fallback(view));
        return (Move { action: a, decider: Decider::Playbook, options: vec![], worlds: 0 }, false);
    }
    let Some(mut m) = sameh::decide(view, log, &cfg.params) else {
        let a = playbook::playbook_action(view).unwrap_or_else(|| expert_fallback(view));
        return (Move { action: a, decider: Decider::Fallback, options: vec![], worlds: 0 }, false);
    };
    let mut changed = false;
    if let (Some(llm), Decider::Search) = (llm, m.decider) {
        let ties = near_ties(&m, cfg.params.llm_margin);
        if ties.len() >= 2 {
            if let Some(i) = llm.pick(view, &ties, &mut out.llm) {
                if ties[i].action != m.action {
                    changed = true;
                    out.llm.changed += 1;
                    m.action = ties[i].action;
                }
                m.decider = Decider::Llm;
            }
        }
    }
    (m, changed)
}

fn new_round(game: &Game, round: u8) -> RoundRec {
    let v = game.view(Seat::ALL[0]);
    RoundRec {
        round,
        hand: v.hand.iter().map(|c| fmt::card_s(*c)).collect(),
        trump: v.preset_trump.map_or("-".to_string(), |t| trump_name(t).to_string()),
        multiplier: v.multiplier,
        ..RoundRec::default()
    }
}

fn play_game(deal: u64, cfg: &Cfg, llm: Option<&Llm>) -> GameOut {
    let mut out = GameOut::default();
    let mut game = Game::new(GameConfig::default(), seed(deal, 1));
    let mut rng = ChaCha20Rng::seed_from_u64(0x5A3E_0000 ^ deal);
    let mut noise = ChaCha20Rng::seed_from_u64(0x0015_E000 ^ deal);
    let mut log: Vec<(Seat, Action)> = Vec::new();
    let mut cur = new_round(&game, 1);
    let mut rounds: Vec<RoundRec> = Vec::new();
    let me = Seat::ALL[0];
    for _ in 0..6000 {
        match game.phase() {
            Phase::GameOver => break,
            Phase::RoundOver => {
                let next = game.round() + 1;
                if game.start_round(seed(deal, next)).is_err() {
                    break;
                }
                log.clear();
                cur = new_round(&game, next);
            }
            _ => {
                let Some(seat) = game.to_act() else { break };
                let view = game.view(seat);
                let action = if seat == me {
                    let t0 = Instant::now();
                    let (m, changed) = seat0(&view, &log, cfg, llm, &mut out);
                    let ms = t0.elapsed().as_secs_f64() * 1000.0;
                    let searched = matches!(m.decider, Decider::Search | Decider::Llm | Decider::Fallback);
                    if cfg.timing {
                        out.times.push((phase_name(view.phase), ms, searched));
                    }
                    *out.deciders.entry(m.decider.label().to_string()).or_default() += 1;
                    out.worlds += m.worlds as u64;
                    cur.moves.push(MoveRec {
                        phase: phase_name(view.phase).to_string(),
                        action: fmt_action(m.action),
                        decider: m.decider.label().to_string(),
                        options: m.options.iter().map(|o| (fmt_action(o.action), o.ev)).collect(),
                        llm_changed: changed,
                    });
                    m.action
                } else {
                    opp_action(cfg.opp, &view, &mut rng, &mut noise)
                };
                let Ok(events) = game.apply(seat, action) else {
                    eprintln!("illegal action {} by seat {} in deal {deal}", fmt_action(action), seat.index());
                    break;
                };
                log.push((seat, action));
                for ev in events {
                    match ev {
                        Event::Confirmed { call, .. } => cur.trump = trump_name(call.trump).to_string(),
                        Event::TrickWon { trick, .. } => cur.tricks_played.push(TrickRec {
                            leader: trick.leader.index(),
                            cards: trick.cards.iter().map(|p| (p.seat.index(), fmt::card_s(p.card))).collect(),
                            winner: trick.winner.index(),
                        }),
                        Event::RoundVoid { .. } => {
                            out.voids += 1;
                            cur.voided = true;
                            cur.trump = "-".into();
                            rounds.push(std::mem::take(&mut cur));
                        }
                        Event::RoundScored { result } => {
                            cur.roles = result.players.iter().map(|p| format!("{:?}", p.role)).collect();
                            cur.promises = result.players.iter().map(|p| p.estimate).collect();
                            cur.tricks = result.players.iter().map(|p| p.tricks).collect();
                            cur.points = result.players.iter().map(|p| p.total).collect();
                            cur.caller = result.players.iter().position(|p| p.role == Role::Caller);
                            let p = &result.players[0];
                            if p.role != Role::Dash {
                                out.row.est += 1.0;
                                out.abs_err += f64::from(p.tricks.abs_diff(p.estimate));
                                if p.made {
                                    out.row.exact += 1.0;
                                }
                                if p.role == Role::Caller {
                                    out.row.caller += 1.0;
                                    if p.made {
                                        out.row.caller_made += 1.0;
                                    }
                                }
                            }
                            rounds.push(std::mem::take(&mut cur));
                        }
                        _ => {}
                    }
                }
            }
        }
    }
    let Some(fin) = game.final_result().cloned() else { return out };
    let scores = [fin.scores[0], fin.scores[1], fin.scores[2], fin.scores[3]];
    let won = fin.winners.contains(&me);
    let sole = won && fin.winners.len() == 1;
    let result = if sole { "win" } else if won { "tie" } else { "loss" };
    out.row.deal = deal;
    out.row.score = f64::from(scores[0]);
    out.row.best_opp = f64::from(scores[1..].iter().copied().max().unwrap_or(0));
    out.row.win = if sole { 1.0 } else if won { 0.5 } else { 0.0 };
    let policy = if cfg.search { POLICY_SEARCH } else { POLICY_PLAYBOOK };
    let date = history::now_iso();
    out.rec = Some(GameRec {
        id: format!("{}-d{deal}-{policy}", date.replace([':', '-'], "")),
        deal,
        date,
        policy: policy.to_string(),
        model: if cfg.llm_on { cfg.llm_model.clone() } else { "none".to_string() },
        llm_on: cfg.llm_on,
        scores,
        result: result.to_string(),
        rounds,
    });
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn playbook_game_completes_and_is_deterministic() {
        let cfg = Cfg::plain(false, Params::default());
        let a = play_game(15, &cfg, None);
        let b = play_game(15, &cfg, None);
        let (ra, rb) = (a.rec.unwrap(), b.rec.unwrap());
        assert_eq!(ra.scores, rb.scores);
        assert_eq!(ra.rounds.len(), 18);
    }

    #[test]
    fn search_game_completes_with_small_budget() {
        let params = Params { samples_play: 2, samples_bid: 2, ..Params::default() };
        let cfg = Cfg::plain(true, params);
        let o = play_game(3, &cfg, None);
        let r = o.rec.unwrap();
        assert_eq!(r.rounds.len(), 18);
        assert!(o.deciders.get("search").copied().unwrap_or(0) > 0);
    }
}
