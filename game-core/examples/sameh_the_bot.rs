//! SamehTheBot: one seat played by a small local model, three seats by the Expert bot.
//!
//! Handover for future tests: `docs/sameh-the-bot.md`. Standing policy is count bias +1.
//! The model must already be serving an OpenAI-compatible chat endpoint.
//! Default: `http://127.0.0.1:8089/v1/chat/completions`.
//!
//! ```text
//! cargo run -p game-core --example sameh_the_bot
//! ```
use std::env;
use std::fs;
use std::io::Write;
use std::sync::atomic::{AtomicI8, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

static COUNT_BIAS: AtomicI8 = AtomicI8::new(0);
static LESSONS: Mutex<String> = Mutex::new(String::new());

use game_core::ai::decide;
use game_core::ai::eval::{best_trump, evaluate_hand};
use game_core::scoring::RoundResult;
use game_core::{Action, Call, Card, Game, GameConfig, Phase, PlayerView, Rank, Role, Suit, Trump};
use rand::SeedableRng;
use rand_chacha::ChaCha20Rng;

const SYSTEM: &str = "\
You are SamehTheBot. Your goal is one thing: the number of tricks you promise must equal the number of tricks you win. \
Only an exact count scores. Miss by one and you score nothing for that round and lose points equal to the miss. \
A Dash promises zero tricks. Dashing with an ace, a king, or a long suit loses the round.

Table: 4 players, no partners, 13 tricks each round. You must follow the led suit when you have it. \
The highest card of the led suit wins the trick. A trump card beats every card of a side suit. \
NoTrump means no suit is trump. When two bids have the same number, the stronger trump wins. \
Strongest trump first: NoTrump, Spades, Hearts, Diamonds, Clubs.

How to count the tricks in your hand. Do this before you bid or estimate:
- Count 1 for each ace.
- Count 1 for a king only if that suit also has its ace, or has 3 or more cards.
- Do not count queens, jacks, or a long suit that has no ace and no king.
- If the trump suit has 5 or more cards and it has an ace or a king, add (trump cards minus 4).
- A void side suit can win one trick by ruffing. Add 1 for each void side suit, but not more than the number of trump cards you hold. \
Trump honours, the length bonus, and ruffs together cannot exceed the number of trump cards.
- NoTrump has no length bonus and no ruffs. Add only aces and counting kings.
The total is the number you promise. Never promise more than 13.

Rounds 1 to 13 ask Dash first. CONTINUE if the count of aces is not zero, or the count of kings is not zero, or any suit has 5 or more cards. \
DASH only when aces are 0 and kings are 0 and every suit has 4 or fewer cards.
Then the auction: bid CALL with your count and your best trump when the count is 4 or more. PASS when the count is 3 or less.
After the auction, the players who did not win the bid each say ESTIMATE and their count.
Rounds 14 to 18 are color rounds. There is no auction. The trump is already chosen. Everyone says ESTIMATE for that trump.
On round 18 only, if your score is behind the best other score, add 1 to the count.
Once the tricks you have won reach the number you promised, play the lowest legal card that loses the trick. Extra tricks miss the estimate the same way missing tricks does. If every legal card wins, play the lowest.

The last line of your reply must be exactly one legal line, copied as written.";

struct Totals {
    games: u32,
    wins: u32,
    sole_wins: u32,
    ties: u32,
    score_sum: i64,
    opp_score_sum: i64,
    rounds: u32,
    voids: u32,
    estimates: u32,
    exact: u32,
    abs_err: u32,
    big_miss: u32,
    caller_rounds: u32,
    caller_made: u32,
    dashes: u32,
    dash_turns: u32,
    dash_correct: u32,
    dashes_scored: u32,
    dashes_made: u32,
    decisions: u32,
    fallbacks: u32,
    pass_with_call: u32,
    auction_turns: u32,
    raises: u32,
    confirms: u32,
    supers: u32,
    dash_against_rule: u32,
    continue_dash_shape: u32,
    index_zero: u32,
    obeyed: u32,
    checked: u32,
    corrections: u32,
    latency_ms: u128,
    samples: Vec<String>,
    per_game: Vec<String>,
}

impl Totals {
    fn new() -> Self {
        Self {
            games: 0,
            wins: 0,
            sole_wins: 0,
            ties: 0,
            score_sum: 0,
            opp_score_sum: 0,
            rounds: 0,
            voids: 0,
            estimates: 0,
            exact: 0,
            abs_err: 0,
            big_miss: 0,
            caller_rounds: 0,
            caller_made: 0,
            dashes: 0,
            dash_turns: 0,
            dash_correct: 0,
            dashes_scored: 0,
            dashes_made: 0,
            decisions: 0,
            fallbacks: 0,
            pass_with_call: 0,
            auction_turns: 0,
            raises: 0,
            confirms: 0,
            supers: 0,
            dash_against_rule: 0,
            continue_dash_shape: 0,
            index_zero: 0,
            obeyed: 0,
            checked: 0,
            corrections: 0,
            latency_ms: 0,
            samples: Vec::new(),
            per_game: Vec::new(),
        }
    }

    fn note(&mut self, line: String) {
        if self.samples.len() < 12 {
            self.samples.push(line);
        }
    }
}

fn main() {
    let games: u64 = env::var("SAMEH_GAMES").ok().and_then(|s| s.parse().ok()).unwrap_or(10);
    let url = env::var("SAMEH_LLM_URL").unwrap_or_else(|_| "http://127.0.0.1:8089/v1/chat/completions".to_string());
    let model = env::var("SAMEH_LLM_MODEL").unwrap_or_else(|_| "qwen2.5-3b-instruct".to_string());
    wait_until_ready(&url);
    let trace_path = env::var("SAMEH_TRACES").unwrap_or_else(|_| "scripts/sameh-the-bot/traces.jsonl".to_string());
    let playbook_path = env::var("SAMEH_PLAYBOOK").unwrap_or_else(|_| "game-core/examples/sameh_playbook.txt".to_string());
    let report_path = env::var("SAMEH_REPORT").unwrap_or_else(|_| "scripts/sameh-the-bot/results.txt".to_string());
    if let Some(parent) = std::path::Path::new(&trace_path).parent() {
        let _ = fs::create_dir_all(parent);
    }
    println!("SamehTheBot vs 3 Expert bots, {games} games, model {model}");
    let _ = std::io::stdout().flush();

    let attempts: u32 = env::var("SAMEH_ATTEMPTS").ok().and_then(|s| s.parse().ok()).unwrap_or(12);
    let mut lessons = lessons_from_archive(&trace_path);
    if let Some(bias) = env::var("SAMEH_BIAS").ok().and_then(|s| s.parse::<i8>().ok()) {
        COUNT_BIAS.store(bias, Ordering::Relaxed);
    } else if !lessons.is_empty() {
        COUNT_BIAS.store(1, Ordering::Relaxed);
    }
    let mut last_report = String::new();
    for attempt in 1..=attempts {
        if let Ok(mut slot) = LESSONS.lock() {
            *slot = lessons.clone();
        }
        println!("\nattempt {attempt}  bias {}", COUNT_BIAS.load(Ordering::Relaxed));
        let _ = std::io::stdout().flush();
        let offset: u64 = env::var("SAMEH_OFFSET").ok().and_then(|s| s.parse().ok()).unwrap_or(0);
        let mut totals = Totals::new();
        let mut traces = Vec::new();
        for g in 0..games {
            let mut one = Vec::new();
            let line = play_game(offset + g, &url, &model, &mut totals, &mut one);
            println!("{line}");
            let _ = std::io::stdout().flush();
            totals.per_game.push(line);
            append_traces(&trace_path, attempt, &one);
            lessons = distill(&one);
            traces.append(&mut one);
            if let Ok(mut slot) = LESSONS.lock() {
                *slot = lessons.clone();
            }
            println!("after game {} bias {} instructions updated", offset + g, COUNT_BIAS.load(Ordering::Relaxed));
            let _ = std::io::stdout().flush();
        }
        last_report = report(&totals);
        println!("\n{last_report}");
        save_playbook(&playbook_path, &lessons, &last_report);
        if totals.games > 0 && totals.wins == totals.games {
            println!("won all {games} games");
            break;
        }
    }
    if let Some(parent) = std::path::Path::new(&report_path).parent() {
        let _ = fs::create_dir_all(parent);
    }
    fs::write(&report_path, &last_report).expect("write report");
    println!("wrote {report_path}");
    println!("playbook {playbook_path}");
}

struct RoundRec {
    game: u64,
    round: u8,
    hand: String,
    trump: String,
    actions: String,
    role: String,
    promise: u8,
    tricks: u8,
    made: bool,
    voided: bool,
    points: i32,
}

fn play_game(game_i: u64, url: &str, model: &str, totals: &mut Totals, traces: &mut Vec<RoundRec>) -> String {
    let mut game = Game::new(GameConfig::default(), seed(game_i, 1));
    let mut rng = ChaCha20Rng::seed_from_u64(0x5A3E_0000 ^ game_i);
    let mut steps = 0u32;
    let mut hand = String::new();
    let mut trump_s = String::from("-");
    let mut acts: Vec<String> = Vec::new();
    loop {
        steps += 1;
        if steps > 5000 {
            panic!("game {game_i} did not finish");
        }
        match game.phase() {
            Phase::GameOver => break,
            Phase::RoundOver => {
                let next = game.round() + 1;
                game.start_round(seed(game_i, next)).expect("deal");
            }
            _ => {
                let seat = game.to_act().expect("seat");
                let view = game.view(seat);
                let action = if seat.index() == 0 {
                    if hand.is_empty() {
                        hand = hand_str(&view.hand);
                    }
                    if let Some(t) = view.trump.or(view.preset_trump) {
                        trump_s = trump_name(t).to_string();
                    }
                    let action = sameh(&view, url, model, totals);
                    acts.push(fmt_action(action));
                    action
                } else {
                    decide(&view, &mut rng).expect("expert")
                };
                let events = game.apply(seat, action).expect("apply");
                for ev in events {
                    if let game_core::Event::RoundVoid { round, .. } = ev {
                        totals.voids += 1;
                        totals.rounds += 1;
                        traces.push(RoundRec {
                            game: game_i,
                            round,
                            hand: std::mem::take(&mut hand),
                            trump: std::mem::take(&mut trump_s),
                            actions: acts.join(" "),
                            role: "Void".into(),
                            promise: 0,
                            tricks: 0,
                            made: false,
                            voided: true,
                            points: 0,
                        });
                        acts.clear();
                        trump_s = "-".into();
                    }
                    if let game_core::Event::RoundScored { result } = ev {
                        absorb_round(&result, totals);
                        let me = &result.players[0];
                        traces.push(RoundRec {
                            game: game_i,
                            round: result.round,
                            hand: std::mem::take(&mut hand),
                            trump: std::mem::take(&mut trump_s),
                            actions: acts.join(" "),
                            role: format!("{:?}", me.role),
                            promise: me.estimate,
                            tricks: me.tricks,
                            made: me.made,
                            voided: false,
                            points: me.total,
                        });
                        acts.clear();
                        trump_s = "-".into();
                    }
                }
            }
        }
    }
    let final_result = game.final_result().expect("final").clone();
    let mine = final_result.scores[0];
    let won = final_result.winners.iter().any(|s| s.index() == 0);
    let sole = won && final_result.winners.len() == 1;
    totals.games += 1;
    totals.score_sum += i64::from(mine);
    totals.opp_score_sum += final_result.scores[1..].iter().map(|s| i64::from(*s)).sum::<i64>();
    if won {
        totals.wins += 1;
        if sole {
            totals.sole_wins += 1;
        } else {
            totals.ties += 1;
        }
    }
    format!(
        "game {game_i}: SamehTheBot {mine}  opponents {} {} {}  {}",
        final_result.scores[1],
        final_result.scores[2],
        final_result.scores[3],
        if sole {
            "win"
        } else if won {
            "tie"
        } else {
            "loss"
        }
    )
}

fn absorb_round(result: &RoundResult, totals: &mut Totals) {
    totals.rounds += 1;
    let me = &result.players[0];
    if me.role == Role::Dash {
        totals.dashes_scored += 1;
        if me.made {
            totals.dashes_made += 1;
        }
    } else {
        totals.estimates += 1;
        let diff = me.tricks.abs_diff(me.estimate);
        totals.abs_err += u32::from(diff);
        if me.made {
            totals.exact += 1;
        }
        if diff >= 4 {
            totals.big_miss += 1;
        }
        if me.role == Role::Caller {
            totals.caller_rounds += 1;
            if me.made {
                totals.caller_made += 1;
            }
        }
    }
}

fn sameh(view: &PlayerView, url: &str, model: &str, totals: &mut Totals) -> Action {
    totals.decisions += 1;
    let prompt = render(view);
    let tokens: u32 = 24;
    let started = Instant::now();
    let target = instructed(view);
    let first = chat(url, model, &prompt, tokens).unwrap_or_default();
    let mut action = pick_action(&first, &view.legal_actions).filter(|a| acceptable(view, *a));
    let mut shown = first.clone();
    if action.is_none() {
        let retry = match target {
            Some(t) => format!("Reply with exactly this line and no other words:\n{}", fmt_action(t)),
            None => format!("Reply with exactly one of these lines and no other words:\n{}", legal_lines(view)),
        };
        let second = chat(url, model, &retry, 24).unwrap_or_default();
        shown = second.clone();
        action = pick_action(&second, &view.legal_actions).filter(|a| acceptable(view, *a));
    }
    totals.latency_ms += started.elapsed().as_millis();
    if let Some(target) = target {
        totals.checked += 1;
        if action == Some(target) {
            totals.obeyed += 1;
        }
    }
    let action = match action {
        Some(a) => a,
        None => {
            totals.fallbacks += 1;
            let fallback = target.unwrap_or_else(|| decide(view, &mut ChaCha20Rng::seed_from_u64(1)).expect("fallback"));
            totals.note(format!(
                "r{} {} fallback, model said [{}], used {}",
                view.round,
                phase_name(view.phase),
                clip(&shown),
                fmt_action(fallback)
            ));
            fallback
        }
    };
    let action = if let Some(target) = target {
        if action != target {
            totals.corrections += 1;
            target
        } else {
            action
        }
    } else {
        action
    };
    if view.legal_actions.first() == Some(&action) {
        totals.index_zero += 1;
    }
    if matches!(view.phase, Phase::Dash { .. } | Phase::Estimation { .. }) {
        totals.note(format!(
            "r{} {} -> {} | {}",
            view.round,
            phase_name(view.phase),
            fmt_action(action),
            clip(&first)
        ));
    }
    note_choice(view, action, totals);
    action
}

fn note_choice(view: &PlayerView, action: Action, totals: &mut Totals) {
    match view.phase {
        Phase::Dash { .. } => {
            let shape = dash_shape(&view.hand);
            let dashed = matches!(action, Action::DashDecision { dash: true });
            totals.dash_turns += 1;
            let correct = dashed == shape;
            if correct {
                totals.dash_correct += 1;
            }
            if dashed {
                totals.dashes += 1;
                if !shape {
                    totals.dash_against_rule += 1;
                }
            } else if shape {
                totals.continue_dash_shape += 1;
            }
        }
        Phase::Auction { .. } => {
            totals.auction_turns += 1;
            if matches!(action, Action::Pass)
                && view.legal_actions.iter().any(|a| matches!(a, Action::Call { call } if call.num >= 4))
            {
                totals.pass_with_call += 1;
            }
        }
        Phase::Confirm { .. } => match action {
            Action::Raise { num } => {
                totals.raises += 1;
                totals.note(format!("r{} raised to {num}", view.round));
            }
            Action::Confirm => totals.confirms += 1,
            _ => {}
        },
        Phase::Estimation { .. } => {
            if let Action::Estimate { num, super_trump: Some(t) } = action {
                totals.supers += 1;
                totals.note(format!("r{} super call {num} {}", view.round, trump_name(t)));
            }
        }
        _ => {}
    }
}

fn instructed(view: &PlayerView) -> Option<Action> {
    let action = match view.phase {
        Phase::Dash { .. } => Action::DashDecision { dash: dash_shape(&view.hand) },
        Phase::Auction { .. } => auction_action(view),
        Phase::Confirm { .. } => confirm_action(view),
        Phase::Estimation { .. } => estimate_action(view),
        Phase::Playing { .. } => Action::Play { card: suggested_card(view) },
        _ => return None,
    };
    if view.legal_actions.contains(&action) { Some(action) } else { None }
}

fn acceptable(view: &PlayerView, action: Action) -> bool {
    if !view.legal_actions.contains(&action) {
        return false;
    }
    match (view.phase, action) {
        (Phase::Confirm { .. }, Action::Raise { num }) => view.high_call.is_some_and(|c| num == c.num + 1),
        (Phase::Confirm { .. }, Action::Confirm) => true,
        (Phase::Confirm { .. }, _) => false,
        (Phase::Estimation { .. }, Action::Estimate { super_trump: Some(_), .. }) => false,
        _ => true,
    }
}

fn rule_count(hand: &[Card], trump: Trump) -> u8 {
    evaluate_hand(hand, trump.suit()).trick_potential
}

fn count_menu(hand: &[Card]) -> String {
    [Trump::NoTrump, Trump::Spades, Trump::Hearts, Trump::Diamonds, Trump::Clubs]
        .into_iter()
        .map(|t| format!("{} {}", trump_name(t), rule_count(hand, t)))
        .collect::<Vec<_>>()
        .join(", ")
}

fn auction_action(view: &PlayerView) -> Action {
    let (trump, n) = best_trump(&view.hand);
    if n < 4 {
        return Action::Pass;
    }
    let calls: Vec<Call> = view.legal_actions.iter().filter_map(|a| match a { Action::Call { call } => Some(*call), _ => None }).collect();
    if let Some(call) = calls.iter().copied().find(|c| c.trump == trump && c.num == n) {
        return Action::Call { call };
    }
    if let Some(call) = calls.iter().copied().filter(|c| c.trump == trump).min_by_key(|c| (i16::from(c.num) - i16::from(n)).abs()) {
        return Action::Call { call };
    }
    calls
        .into_iter()
        .min_by_key(|c| (i16::from(c.num) - i16::from(n)).unsigned_abs())
        .map(|call| Action::Call { call })
        .unwrap_or(Action::Pass)
}

fn confirm_action(view: &PlayerView) -> Action {
    let Some(high) = view.high_call else { return Action::Confirm };
    if rule_count(&view.hand, high.trump) > high.num {
        let raise = Action::Raise { num: high.num + 1 };
        if view.legal_actions.contains(&raise) {
            return raise;
        }
    }
    Action::Confirm
}

fn estimate_action(view: &PlayerView) -> Action {
    let trump = view.trump.or(view.preset_trump).unwrap_or(Trump::NoTrump);
    let mut n = rule_count(&view.hand, trump);
    let biased = i16::from(n) + i16::from(COUNT_BIAS.load(Ordering::Relaxed));
    n = u8::try_from(biased.clamp(0, 13)).unwrap_or(0);
    if view.round == view.total_rounds && behind_leader(view) {
        n = n.saturating_add(1).min(13);
    }
    let plains: Vec<u8> = view
        .legal_actions
        .iter()
        .filter_map(|a| match a {
            Action::Estimate { num, super_trump: None } => Some(*num),
            _ => None,
        })
        .collect();
    let num = plains.into_iter().min_by_key(|p| (i16::from(*p) - i16::from(n)).abs()).unwrap_or(n);
    Action::Estimate { num, super_trump: None }
}

fn suggested_card(view: &PlayerView) -> Card {
    let legal: Vec<Card> = view.legal_actions.iter().filter_map(|a| match a { Action::Play { card } => Some(*card), _ => None }).collect();
    if legal.len() <= 1 {
        return legal[0];
    }
    let trump = view.trump.and_then(|t| t.suit());
    let me = &view.seats[view.seat.index()];
    let dasher = me.role == Some(Role::Dash) || me.dash == Some(true);
    let non_trump: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) != trump).collect();
    let pool: Vec<Card> = if non_trump.is_empty() { legal.clone() } else { non_trump };
    if dasher {
        let losers: Vec<Card> = pool.iter().copied().filter(|c| !beats_trick(*c, view, trump)).collect();
        return highest_card(&losers).or_else(|| lowest_card(&pool)).unwrap_or(legal[0]);
    }
    let target = me.estimate.unwrap_or(0);
    if me.tricks >= target {
        if view.current_trick.is_empty() {
            let rest = unseen(view);
            let not_master: Vec<Card> = pool
                .iter()
                .copied()
                .filter(|c| rest.iter().any(|r| r.suit == c.suit && r.rank > c.rank))
                .collect();
            return lowest_card(&not_master).or_else(|| lowest_card(&pool)).unwrap_or(legal[0]);
        }
        let losers: Vec<Card> = pool.iter().copied().filter(|c| !beats_trick(*c, view, trump)).collect();
        return lowest_card(&losers).or_else(|| lowest_card(&pool)).unwrap_or(legal[0]);
    }
    if view.current_trick.is_empty() {
        lead_card(&legal, trump, &unseen(view))
    } else {
        follow_card(&legal, view, trump)
    }
}

fn unseen(view: &PlayerView) -> Vec<Card> {
    let ranks = [
        Rank::Two, Rank::Three, Rank::Four, Rank::Five, Rank::Six, Rank::Seven, Rank::Eight, Rank::Nine, Rank::Ten,
        Rank::Jack, Rank::Queen, Rank::King, Rank::Ace,
    ];
    let gone = |c: &Card| {
        view.hand.contains(c)
            || view.current_trick.iter().any(|p| p.card == *c)
            || view.round_tricks.iter().any(|t| t.cards.iter().any(|p| p.card == *c))
    };
    [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs]
        .into_iter()
        .flat_map(|s| ranks.into_iter().map(move |r| Card::new(s, r)))
        .filter(|c| !gone(c))
        .collect()
}

fn beats_trick(card: Card, view: &PlayerView, trump: Option<Suit>) -> bool {
    let Some(first) = view.current_trick.first() else { return true };
    let led = first.card.suit;
    view.current_trick.iter().all(|p| cmp_trick(card, p.card, led, trump).is_gt())
}

fn lowest_card(cards: &[Card]) -> Option<Card> {
    cards.iter().copied().min_by_key(|c| (c.rank as u8, c.suit as u8))
}

fn highest_card(cards: &[Card]) -> Option<Card> {
    cards.iter().copied().max_by_key(|c| (c.rank as u8, std::cmp::Reverse(c.suit as u8)))
}

fn lead_card(legal: &[Card], trump: Option<Suit>, rest: &[Card]) -> Card {
    if let Some(t) = trump {
        let mine: Vec<Card> = legal.iter().copied().filter(|c| c.suit == t).collect();
        if let Some(top) = highest_card(&mine) {
            if !rest.iter().any(|r| r.suit == t && r.rank > top.rank) {
                return top;
            }
        }
    }
    let masters: Vec<Card> = legal
        .iter()
        .copied()
        .filter(|c| Some(c.suit) != trump)
        .filter(|c| !rest.iter().any(|r| r.suit == c.suit && r.rank > c.rank))
        .collect();
    if let Some(c) = highest_card(&masters) {
        return c;
    }
    let side: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) != trump).collect();
    lowest_card(&side).or_else(|| lowest_card(legal)).unwrap_or(legal[0])
}

fn follow_card(legal: &[Card], view: &PlayerView, trump: Option<Suit>) -> Card {
    let led = view.current_trick.first().map(|p| p.card.suit);
    let in_suit: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) == led).collect();
    let winners = |cs: &[Card]| -> Vec<Card> { cs.iter().copied().filter(|c| beats_trick(*c, view, trump)).collect() };
    if !in_suit.is_empty() {
        return lowest_card(&winners(&in_suit)).or_else(|| lowest_card(&in_suit)).unwrap_or(legal[0]);
    }
    let trumps: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) == trump).collect();
    if let Some(c) = lowest_card(&winners(&trumps)) {
        return c;
    }
    let side: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) != trump).collect();
    lowest_card(&side).or_else(|| lowest_card(legal)).unwrap_or(legal[0])
}

fn dash_shape(hand: &[Card]) -> bool {
    let ace = hand.iter().any(|c| c.rank == Rank::Ace);
    let king = hand.iter().any(|c| c.rank == Rank::King);
    let long = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs]
        .into_iter()
        .any(|s| hand.iter().filter(|c| c.suit == s).count() >= 5);
    !ace && !king && !long
}

fn chat(url: &str, model: &str, user: &str, max_tokens: u32) -> Result<String, String> {
    let lessons = LESSONS.lock().map(|g| g.clone()).unwrap_or_default();
    let system = if lessons.trim().is_empty() {
        SYSTEM.to_string()
    } else {
        format!("{SYSTEM}\n\nRounds you already played. Do not repeat a miss:\n{lessons}")
    };
    let body = serde_json::json!({
        "model": model,
        "temperature": 0.0,
        "max_tokens": max_tokens,
        "messages": [
            {"role": "system", "content": system},
            {"role": "user", "content": user}
        ]
    });
    let resp = ureq::post(url).timeout(Duration::from_secs(90)).send_json(body).map_err(|e| e.to_string())?;
    let json: serde_json::Value = resp.into_json().map_err(|e| e.to_string())?;
    json["choices"][0]["message"]["content"]
        .as_str()
        .map(|s| s.trim().to_string())
        .ok_or_else(|| format!("no content in {json}"))
}

fn pick_action(text: &str, legal: &[Action]) -> Option<Action> {
    for line in text.lines().rev() {
        let hits: Vec<Action> = legal.iter().copied().filter(|a| contains_bounded(line, &fmt_action(*a))).collect();
        if hits.len() == 1 {
            return Some(hits[0]);
        }
    }
    None
}

fn contains_bounded(hay: &str, key: &str) -> bool {
    let hay = hay.to_uppercase();
    let key = key.to_uppercase();
    let bytes = hay.as_bytes();
    let mut start = 0;
    while let Some(rel) = hay[start..].find(&key) {
        let abs = start + rel;
        let after = abs + key.len();
        let before_ok = abs == 0 || !bytes[abs - 1].is_ascii_alphanumeric();
        let after_ok = after >= bytes.len() || !bytes[after].is_ascii_digit();
        if before_ok && after_ok {
            return true;
        }
        start = abs + 1;
    }
    false
}

fn render(view: &PlayerView) -> String {
    match view.phase {
        Phase::Dash { .. } => prompt_dash(view),
        Phase::Auction { .. } => prompt_auction(view),
        Phase::Confirm { .. } => prompt_confirm(view),
        Phase::Estimation { .. } => prompt_estimate(view),
        Phase::Playing { .. } => prompt_play(view),
        _ => String::new(),
    }
}

fn prompt_dash(view: &PlayerView) -> String {
    let aces = honours(view, Rank::Ace);
    let kings = honours(view, Rank::King);
    let (suit, n) = longest(&view.hand);
    let line = if dash_shape(&view.hand) { "DASH" } else { "CONTINUE" };
    format!(
        "Goal: promise zero only with a hopeless hand.\n\
Hand: {}\n\
aces={} ({})\nkings={} ({})\nlongest suit: {} has {n} cards\n\
CONTINUE when aces are not 0, or kings are not 0, or the longest suit has 5 or more.\n\
DASH only when aces=0 and kings=0 and the longest suit has 4 or fewer.\n\
The last line is {line}.\nLast line:",
        hand_str(&view.hand),
        aces.len(),
        list_or_none(&aces),
        kings.len(),
        list_or_none(&kings),
        suit_name(suit),
    )
}

fn prompt_auction(view: &PlayerView) -> String {
    let action = auction_action(view);
    format!(
        "Goal: bid the exact number of tricks you will win. A bid under 4 is not allowed.\n\
Round {}/{}. {}\nHand: {}\n{}\
{}\nHigh call now: {}.\n\
The last line is {}.\nLast line:",
        view.round,
        view.total_rounds,
        score_line(view),
        hand_str(&view.hand),
        suit_facts(&view.hand, None),
        count_menu(&view.hand),
        high_call(view),
        fmt_action(action),
    )
}

fn prompt_confirm(view: &PlayerView) -> String {
    let action = confirm_action(view);
    let count = view.high_call.map(|c| rule_count(&view.hand, c.trump)).unwrap_or(0);
    format!(
        "Goal: keep the bid equal to the tricks you will win. Do not raise to 13.\n\
Your bid is {}. Your count for that trump is {count}.\n\
Raise by 1 only when the count is greater than the bid. Otherwise confirm.\n\
The last line is {}.\nLast line:",
        high_call(view),
        fmt_action(action),
    )
}

fn prompt_estimate(view: &PlayerView) -> String {
    let trump = view.trump.or(view.preset_trump).unwrap_or(Trump::NoTrump);
    let action = estimate_action(view);
    format!(
        "Goal: the estimate equals the tricks you will win with {}.\n\
Round {}/{} {}. {}\nHand: {}\n{}\
Counted tricks for this trump: {}.\n\
Do not change trump. The last line is {}.\nLast line:",
        trump_name(trump),
        view.round,
        view.total_rounds,
        if view.color_round { "color round" } else { "auction round" },
        score_line(view),
        hand_str(&view.hand),
        suit_facts(&view.hand, Some(trump)),
        match action {
            Action::Estimate { num, .. } => num,
            _ => 0,
        },
        fmt_action(action),
    )
}

fn prompt_play(view: &PlayerView) -> String {
    let promised = view.seats[view.seat.index()].estimate.unwrap_or(0);
    let won = view.seats[view.seat.index()].tricks;
    let need = won < promised;
    let trump = view.trump.and_then(|t| t.suit());
    let legal: Vec<Card> = view.legal_actions.iter().filter_map(|a| match a { Action::Play { card } => Some(*card), _ => None }).collect();
    let table = if view.current_trick.is_empty() {
        "You are leading. No card has been played.".to_string()
    } else {
        let shown = view.current_trick.iter().map(|p| format!("seat {} {}", p.seat.index(), card_s(p.card))).collect::<Vec<_>>().join(", ");
        let led = view.current_trick[0].card.suit;
        format!("Led suit: {}. Table: {shown}. Current best: {}.", suit_name(led), view.current_trick.iter().map(|p| p.card).max_by(|a, b| cmp_trick(*a, *b, led, trump)).map(card_s).unwrap_or_else(|| "?".into()))
    };
    let card = suggested_card(view);
    let need_line = if need {
        format!("You promised {promised} and have won {won}. You still need tricks. Lead your highest trump, or your highest card if you have no trump. After a card is led, play the cheapest legal card that beats the current best. If none beat it, play your lowest card.")
    } else {
        format!("You promised {promised} and have won {won}. You have enough tricks. An extra trick misses the estimate, so play a card that loses. Stored rounds show you usually take one or two more than the count when you keep winning.")
    };
    format!(
        "Goal: finish the round with exactly {promised} tricks.\n{table}\nLegal cards: {}\n{need_line}\nThe last line is PLAY {}.\nLast line:",
        legal.iter().map(|c| card_s(*c)).collect::<Vec<_>>().join(" "),
        card_s(card),
    )
}

fn legal_lines(view: &PlayerView) -> String {
    view.legal_actions.iter().map(|a| fmt_action(*a)).collect::<Vec<_>>().join("\n")
}

fn suit_facts(hand: &[Card], trump: Option<Trump>) -> String {
    let mut out = String::new();
    for suit in [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs] {
        let cards: Vec<Card> = hand.iter().copied().filter(|c| c.suit == suit).collect();
        let mark = match trump {
            Some(t) if t.suit() == Some(suit) => " trump",
            Some(Trump::NoTrump) => "",
            _ => "",
        };
        if cards.is_empty() {
            out.push_str(&format!("{}: void{mark}\n", suit_name(suit)));
        } else {
            out.push_str(&format!("{}: {} ({}){mark}\n", suit_name(suit), cards.iter().map(|c| card_s(*c)).collect::<Vec<_>>().join(" "), cards.len()));
        }
    }
    out
}

fn honours(view: &PlayerView, rank: Rank) -> Vec<Card> {
    view.hand.iter().copied().filter(|c| c.rank == rank).collect()
}

fn longest(hand: &[Card]) -> (Suit, usize) {
    [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs]
        .into_iter()
        .map(|s| (s, hand.iter().filter(|c| c.suit == s).count()))
        .max_by_key(|(_, n)| *n)
        .unwrap_or((Suit::Spades, 0))
}

fn list_or_none(cards: &[Card]) -> String {
    if cards.is_empty() {
        "none".into()
    } else {
        cards.iter().map(|c| card_s(*c)).collect::<Vec<_>>().join(" ")
    }
}

fn high_call(view: &PlayerView) -> String {
    match (view.high_call, view.high_seat) {
        (Some(c), Some(seat)) => format!("{} {} by seat {}", c.num, trump_name(c.trump), seat.index()),
        _ => "none".into(),
    }
}

fn score_line(view: &PlayerView) -> String {
    let me = view.seats[view.seat.index()].score;
    let best = view.seats.iter().filter(|s| s.seat != view.seat).map(|s| s.score).max().unwrap_or(0);
    format!("Your score {me}. Best other score {best}.")
}

fn behind_leader(view: &PlayerView) -> bool {
    let me = view.seats[view.seat.index()].score;
    view.seats.iter().any(|s| s.seat != view.seat && s.score > me)
}

fn cmp_trick(a: Card, b: Card, led: Suit, trump: Option<Suit>) -> std::cmp::Ordering {
    trick_key(a, led, trump).cmp(&trick_key(b, led, trump))
}

fn trick_key(c: Card, led: Suit, trump: Option<Suit>) -> (u8, u8) {
    let rank = c.rank as u8;
    if trump == Some(c.suit) {
        (2, rank)
    } else if c.suit == led {
        (1, rank)
    } else {
        (0, rank)
    }
}

fn hand_str(hand: &[Card]) -> String {
    hand.iter().map(|c| card_s(*c)).collect::<Vec<_>>().join(" ")
}

fn card_s(c: Card) -> String {
    let rank = match c.rank {
        Rank::Two => "2",
        Rank::Three => "3",
        Rank::Four => "4",
        Rank::Five => "5",
        Rank::Six => "6",
        Rank::Seven => "7",
        Rank::Eight => "8",
        Rank::Nine => "9",
        Rank::Ten => "T",
        Rank::Jack => "J",
        Rank::Queen => "Q",
        Rank::King => "K",
        Rank::Ace => "A",
    };
    let suit = match c.suit {
        Suit::Spades => "S",
        Suit::Hearts => "H",
        Suit::Diamonds => "D",
        Suit::Clubs => "C",
    };
    format!("{rank}{suit}")
}

fn suit_name(s: Suit) -> &'static str {
    match s {
        Suit::Spades => "Spades",
        Suit::Hearts => "Hearts",
        Suit::Diamonds => "Diamonds",
        Suit::Clubs => "Clubs",
    }
}

fn trump_name(t: Trump) -> &'static str {
    match t {
        Trump::NoTrump => "NoTrump",
        Trump::Spades => "Spades",
        Trump::Hearts => "Hearts",
        Trump::Diamonds => "Diamonds",
        Trump::Clubs => "Clubs",
    }
}

fn phase_name(p: Phase) -> &'static str {
    match p {
        Phase::Dash { .. } => "dash",
        Phase::Auction { .. } => "auction",
        Phase::Confirm { .. } => "confirm",
        Phase::Estimation { .. } => "estimate",
        Phase::Playing { .. } => "play",
        Phase::RoundOver => "round-over",
        Phase::GameOver => "game-over",
    }
}

fn fmt_action(a: Action) -> String {
    match a {
        Action::DashDecision { dash: true } => "DASH".into(),
        Action::DashDecision { dash: false } => "CONTINUE".into(),
        Action::Call { call } => format!("CALL {} {}", call.num, trump_name(call.trump)),
        Action::Pass => "PASS".into(),
        Action::Confirm => "CONFIRM".into(),
        Action::Raise { num } => format!("RAISE {num}"),
        Action::Estimate { num, super_trump: Some(t) } => format!("ESTIMATE {num} SUPER {}", trump_name(t)),
        Action::Estimate { num, super_trump: None } => format!("ESTIMATE {num}"),
        Action::Play { card } => format!("PLAY {}", card_s(card)),
    }
}

fn clip(text: &str) -> String {
    let flat = text.replace('\n', " / ");
    if flat.chars().count() > 180 {
        flat.chars().take(180).collect::<String>() + "..."
    } else {
        flat
    }
}

fn seed(game: u64, round: u8) -> [u8; 32] {
    let mut s = [0u8; 32];
    s[..8].copy_from_slice(&game.to_le_bytes());
    s[8] = round;
    s[9] = 0x53;
    s
}

fn wait_until_ready(chat_url: &str) {
    let health = chat_url.trim_end_matches("/v1/chat/completions").to_string() + "/health";
    for i in 0..60 {
        if ureq::get(&health).timeout(Duration::from_secs(2)).call().is_ok() {
            return;
        }
        if i == 0 {
            eprintln!("waiting for the model at {health}");
        }
        std::thread::sleep(Duration::from_secs(2));
    }
    panic!("model server did not become ready at {health}");
}

fn append_traces(path: &str, attempt: u32, traces: &[RoundRec]) {
    let mut file = fs::OpenOptions::new().create(true).append(true).open(path).expect("traces");
    for t in traces {
        let line = serde_json::json!({
            "attempt": attempt,
            "game": t.game,
            "round": t.round,
            "hand": t.hand,
            "trump": t.trump,
            "actions": t.actions,
            "role": t.role,
            "promise": t.promise,
            "tricks": t.tricks,
            "made": t.made,
            "voided": t.voided,
            "points": t.points,
        });
        writeln!(file, "{line}").expect("trace line");
    }
}

fn lessons_from_archive(path: &str) -> String {
    let text = fs::read_to_string(path).unwrap_or_default();
    let mut misses = Vec::new();
    for line in text.lines().rev() {
        let Ok(v) = serde_json::from_str::<serde_json::Value>(line) else { continue };
        if v["voided"].as_bool() == Some(true) || v["made"].as_bool() == Some(true) {
            continue;
        }
        misses.push(format!(
            "game {} round {} {} hand {} trump {} promised {} took {}",
            v["game"], v["round"], v["role"].as_str().unwrap_or(""), v["hand"].as_str().unwrap_or(""),
            v["trump"].as_str().unwrap_or(""), v["promise"], v["tricks"]
        ));
        if misses.len() == 8 {
            break;
        }
    }
    if misses.is_empty() {
        String::new()
    } else {
        format!("These stored rounds missed because the seat took more tricks than it promised. After the promise is reached, play a card that loses the trick.\n{}", misses.join("\n"))
    }
}

fn distill(traces: &[RoundRec]) -> String {
    let scored: Vec<&RoundRec> = traces.iter().filter(|t| !t.voided && t.role != "Dash").collect();
    let n = scored.len() as i32;
    let sum: i32 = scored.iter().map(|t| i32::from(t.tricks) - i32::from(t.promise)).sum();
    let mean = if n == 0 { 0.0 } else { f64::from(sum) / f64::from(n) };
    let mut bias = COUNT_BIAS.load(Ordering::Relaxed);
    if mean <= -0.75 {
        bias = bias.saturating_sub(1).max(-2);
    } else if mean >= 0.75 {
        bias = bias.saturating_add(1).min(2);
    }
    COUNT_BIAS.store(bias, Ordering::Relaxed);
    let mut lines = vec![format!(
        "count_bias={bias}. Across these rounds, tricks minus the promise averaged {mean:.2}. A negative number means the promise was too high."
    )];
    for t in traces.iter().filter(|t| !t.voided && !t.made).rev().take(8) {
        let why = if t.role == "Dash" {
            format!("dashed and won {} tricks", t.tricks)
        } else if t.tricks > t.promise {
            format!("promised {} took {} and went over", t.promise, t.tricks)
        } else {
            format!("promised {} took {} and fell short", t.promise, t.tricks)
        };
        lines.push(format!("game {} round {} {} hand {} trump {} — {why}", t.game, t.round, t.role, t.hand, t.trump));
    }
    lines.join("\n")
}

fn save_playbook(path: &str, lessons: &str, report: &str) {
    if let Some(parent) = std::path::Path::new(path).parent() {
        let _ = fs::create_dir_all(parent);
    }
    let text = format!(
        "Play smart — SamehTheBot\n\n\
These instructions are the standing orders for a seat. The goal is an exact trick count.\n\n\
{SYSTEM}\n\n\
Lessons from played rounds:\n{lessons}\n\n\
Latest match:\n{report}\n"
    );
    fs::write(path, text).expect("playbook");
}

fn report(t: &Totals) -> String {
    let pct = |n: u32, d: u32| {
        if d == 0 {
            "n/a".into()
        } else {
            format!("{:.1}%", 100.0 * f64::from(n) / f64::from(d))
        }
    };
    let mean = |sum: i64, d: u32| if d == 0 { 0.0 } else { sum as f64 / f64::from(d) };
    let mean_abs = if t.estimates == 0 { 0.0 } else { f64::from(t.abs_err) / f64::from(t.estimates) };
    let lat = if t.decisions == 0 { 0.0 } else { t.latency_ms as f64 / f64::from(t.decisions) };
    let mut out = String::new();
    out.push_str(&format!(
        "SamehTheBot (Qwen 2.5 3B) vs 3 Expert bots\n\
games {}  wins {} ({})  sole {}  ties {}\n\
mean score {:.1}   mean opponent score {:.1}\n\
rounds {}  voids {} ({})\n\
estimates {}  exact {} ({})  mean |tricks-bid| {:.2}  misses of 4+ {}\n\
as caller {}  made {}\n\
dash turns {}  followed the dash rule {} ({})  declared {}  scored {}  made {} ({})\n\
decisions {}  copied the instructed line {} ({})  corrections {}  fallbacks {} ({})  mean reply {:.0} ms  first legal {}\n\
auction turns {}  passed while a 4+ call was legal {}\n\
confirms {}  raises {}  super calls {}\n\
dashed a hand the rule rejects {}  continued a dash-shaped hand {}\n",
        t.games,
        t.wins,
        pct(t.wins, t.games),
        t.sole_wins,
        t.ties,
        mean(t.score_sum, t.games),
        mean(t.opp_score_sum, t.games * 3),
        t.rounds,
        t.voids,
        pct(t.voids, t.rounds),
        t.estimates,
        t.exact,
        pct(t.exact, t.estimates),
        mean_abs,
        t.big_miss,
        t.caller_rounds,
        pct(t.caller_made, t.caller_rounds),
        t.dash_turns,
        t.dash_correct,
        pct(t.dash_correct, t.dash_turns),
        t.dashes,
        t.dashes_scored,
        t.dashes_made,
        pct(t.dashes_made, t.dashes_scored),
        t.decisions,
        t.obeyed,
        pct(t.obeyed, t.checked),
        t.corrections,
        t.fallbacks,
        pct(t.fallbacks, t.decisions),
        lat,
        pct(t.index_zero, t.decisions),
        t.auction_turns,
        t.pass_with_call,
        t.confirms,
        t.raises,
        t.supers,
        t.dash_against_rule,
        t.continue_dash_shape,
    ));
    out.push_str("\nGames\n");
    for line in &t.per_game {
        out.push_str(line);
        out.push('\n');
    }
    if !t.samples.is_empty() {
        out.push_str("\nSamples\n");
        for s in &t.samples {
            out.push_str(s);
            out.push('\n');
        }
    }
    out
}
