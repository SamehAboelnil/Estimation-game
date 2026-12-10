//! Determinised Monte Carlo search for SamehTheBot.
//!
//! HONESTY: every function here takes a [`PlayerView`] and the round's public action log
//! (`&[(Seat, Action)]`, what every seat saw). Nothing here can read the real `Game`: the hidden
//! hands are *sampled* from the cards the seat cannot see, constrained by the cards already played
//! and by suits other seats have shown void in. The sampling seed is a hash of the view and the
//! log, so two games that look identical to this seat give the same decision.
//!
//! Each sampled world is replayed through the real `game-core` engine (so rules and scoring are
//! the engine's), the candidate action is applied, and the round is rolled out with the Expert
//! policy for all four seats. The value of a candidate is the mean of this seat's round points.
use super::playbook::{all_cards, rule_count, unseen};
use super::{Params, RoundLog, Scored};
use crate::ai::decide;
use crate::{sort_hand, Action, Call, Card, Event, Game, PlayedCard, Phase, PlayerView, Seat, Suit, Trump};
use rand::seq::SliceRandom;
use rand::{Rng, SeedableRng};
use rand_chacha::ChaCha20Rng;

/// Public log of one round: every action applied, in order, with the acting seat.
pub type Log = RoundLog;

/// Result of a search.
#[derive(Clone, Debug)]
pub struct SearchResult {
    /// All evaluated options, best first.
    pub options: Vec<Scored>,
    /// The option search plays: the best one, unless the playbook option is within the margin.
    pub base: Action,
    /// Worlds actually evaluated.
    pub worlds: usize,
}

fn suit_idx(s: Suit) -> usize {
    match s {
        Suit::Spades => 0,
        Suit::Hearts => 1,
        Suit::Diamonds => 2,
        Suit::Clubs => 3,
    }
}

/// Cards each seat has already played this round (public).
pub fn played_by(view: &PlayerView) -> [Vec<Card>; 4] {
    let mut out: [Vec<Card>; 4] = Default::default();
    for t in &view.round_tricks {
        for p in &t.cards {
            out[p.seat.index()].push(p.card);
        }
    }
    for p in &view.current_trick {
        out[p.seat.index()].push(p.card);
    }
    out
}

/// `voids[seat][suit]`: the seat failed to follow that suit this round (public).
pub fn voids(view: &PlayerView) -> [[bool; 4]; 4] {
    let mut v = [[false; 4]; 4];
    let mut note = |cards: &[PlayedCard]| {
        if let Some(first) = cards.first() {
            for p in &cards[1..] {
                if p.card.suit != first.card.suit {
                    v[p.seat.index()][suit_idx(first.card.suit)] = true;
                }
            }
        }
    };
    for t in &view.round_tricks {
        note(&t.cards);
    }
    note(&view.current_trick);
    v
}

/// Draws the hidden cards of the three other seats: only cards the viewer cannot see, the right
/// number per seat, none in a suit the seat has shown void in.
pub fn sample_hidden(view: &PlayerView, played: &[Vec<Card>; 4], rng: &mut ChaCha20Rng) -> Option<[Vec<Card>; 4]> {
    let seen: Vec<Card> = view.hand.iter().copied().chain(played.iter().flatten().copied()).collect();
    let mut unknown: Vec<Card> = all_cards().into_iter().filter(|c| !seen.contains(c)).collect();
    let me = view.seat.index();
    let void = voids(view);
    let mut cap = [0usize; 4];
    for s in &view.seats {
        if s.seat.index() != me {
            cap[s.seat.index()] = usize::from(s.card_count);
        }
    }
    if cap.iter().sum::<usize>() != unknown.len() {
        return None;
    }
    for _ in 0..60 {
        unknown.shuffle(rng);
        let mut left = cap;
        let mut out: [Vec<Card>; 4] = Default::default();
        let mut ok = true;
        for c in &unknown {
            let elig: Vec<usize> = (0..4).filter(|i| left[*i] > 0 && !void[*i][suit_idx(c.suit)]).collect();
            let total: usize = elig.iter().map(|i| left[*i]).sum();
            if total == 0 {
                ok = false;
                break;
            }
            let mut pick = rng.gen_range(0..total as u32) as usize;
            let mut chosen = elig[0];
            for i in &elig {
                if pick < left[*i] {
                    chosen = *i;
                    break;
                }
                pick -= left[*i];
            }
            left[chosen] -= 1;
            out[chosen].push(*c);
        }
        if ok {
            return Some(out);
        }
    }
    None
}

/// Round-start hands: hidden cards plus cards already played, every hand sorted like a deal.
pub fn full_hands(view: &PlayerView, played: &[Vec<Card>; 4], hidden: &[Vec<Card>; 4]) -> [Vec<Card>; 4] {
    let mut hands: [Vec<Card>; 4] = Default::default();
    for (i, h) in hands.iter_mut().enumerate() {
        h.extend(played[i].iter().copied());
        if i == view.seat.index() {
            h.extend(view.hand.iter().copied());
        } else {
            h.extend(hidden[i].iter().copied());
        }
        sort_hand(h);
    }
    hands
}

/// A game in the state "round `view.round` is about to be dealt": right opener, multiplier and
/// scores, built only from the view. Cloned per sampled world.
pub fn shell(view: &PlayerView) -> Option<Game> {
    let scores: Vec<i32> = view.seats.iter().map(|s| s.score).collect();
    let scores: [i32; 4] = scores.try_into().ok()?;
    Game::sameh_shell(view.round, view.opener, view.multiplier, scores)
}

/// Deals `hands` into a clone of `shell` and replays the round's public log.
pub fn at_decision(shell: &Game, hands: &[Vec<Card>; 4], log: &Log) -> Option<Game> {
    let mut g = shell.clone();
    g.start_round_with_deal(hands.clone()).ok()?;
    for (s, a) in log {
        g.apply(*s, *a).ok()?;
    }
    Some(g)
}

/// Number of other-seat dash, auction and estimate actions in the log that an Expert holding the
/// sampled hand would not have made. Zero means the world explains the public bidding.
fn mismatches(shell: &Game, view: &PlayerView, log: &Log, hands: &[Vec<Card>; 4]) -> Option<usize> {
    let mut g = shell.clone();
    g.start_round_with_deal(hands.clone()).ok()?;
    let mut rng = ChaCha20Rng::seed_from_u64(7);
    let mut bad = 0;
    for (s, a) in log {
        if matches!(g.phase(), Phase::Playing { .. }) {
            break;
        }
        let checkable = matches!(g.phase(), Phase::Dash { .. } | Phase::Auction { .. } | Phase::Estimation { .. });
        if *s != view.seat && checkable && decide(&g.view(*s), &mut rng) != Some(*a) {
            bad += 1;
        }
        g.apply(*s, *a).ok()?;
    }
    Some(bad)
}

fn refine(
    shell: &Game,
    view: &PlayerView,
    log: &Log,
    played: &[Vec<Card>; 4],
    mut hidden: [Vec<Card>; 4],
    steps: usize,
    rng: &mut ChaCha20Rng,
) -> [Vec<Card>; 4] {
    let me = view.seat.index();
    let void = voids(view);
    let others: Vec<usize> = (0..4).filter(|i| *i != me).collect();
    let mut cur = mismatches(shell, view, log, &full_hands(view, played, &hidden)).unwrap_or(usize::MAX);
    for _ in 0..steps {
        if cur == 0 {
            break;
        }
        let a = others[rng.gen_range(0..others.len() as u32) as usize];
        let b = others[rng.gen_range(0..others.len() as u32) as usize];
        if a == b || hidden[a].is_empty() || hidden[b].is_empty() {
            continue;
        }
        let (ia, ib) = (rng.gen_range(0..hidden[a].len() as u32) as usize, rng.gen_range(0..hidden[b].len() as u32) as usize);
        let (ca, cb) = (hidden[a][ia], hidden[b][ib]);
        if void[b][suit_idx(ca.suit)] || void[a][suit_idx(cb.suit)] {
            continue;
        }
        hidden[a][ia] = cb;
        hidden[b][ib] = ca;
        let m = mismatches(shell, view, log, &full_hands(view, played, &hidden)).unwrap_or(usize::MAX);
        let accept = m <= cur || (m != usize::MAX && rng.gen_bool((-((m - cur) as f64)).exp()));
        if accept {
            cur = m;
        } else {
            hidden[a][ia] = ca;
            hidden[b][ib] = cb;
        }
    }
    hidden
}

/// Outcome of one rollout for the searching seat.
struct Outcome {
    points: i32,
    /// 1.0 sole winner, 0.5 tied for the win, 0.0 otherwise; only set when the game ends.
    win: Option<f64>,
}

/// Applies `first` for `me`, then lets the Expert policy play every seat to the end of the round.
fn rollout(mut g: Game, me: Seat, first: Action, seed: u64) -> Option<Outcome> {
    let mut rng = ChaCha20Rng::seed_from_u64(seed);
    let mut next = Some((me, first));
    let mut points = None;
    let mut win = None;
    for _ in 0..400 {
        let (s, a) = match next.take() {
            Some(x) => x,
            None => {
                let s = g.to_act()?;
                (s, decide(&g.view(s), &mut rng)?)
            }
        };
        for ev in g.apply(s, a).ok()? {
            match ev {
                Event::RoundScored { result } => points = Some(result.players[me.index()].total),
                Event::RoundVoid { .. } => points = Some(0),
                Event::GameOver { result } => {
                    win = Some(if result.winners.contains(&me) {
                        1.0 / result.winners.len() as f64
                    } else {
                        0.0
                    });
                }
                _ => {}
            }
        }
        if let Some(points) = points {
            return Some(Outcome { points, win });
        }
    }
    None
}

/// FNV-1a over the view and the log: the only source of the search's randomness.
pub fn decision_seed(view: &PlayerView, log: &Log) -> u64 {
    let mut h: u64 = 0xcbf2_9ce4_8422_2325;
    let mut eat = |bytes: &[u8]| {
        for b in bytes {
            h ^= u64::from(*b);
            h = h.wrapping_mul(0x0000_0100_0000_01b3);
        }
    };
    // The commitment is derived from the deal seed: never let it influence the search.
    let mut v = view.clone();
    v.deal_commitment = None;
    eat(serde_json::to_string(&v).unwrap_or_default().as_bytes());
    eat(serde_json::to_string(&log).unwrap_or_default().as_bytes());
    h
}

/// Mean value of every candidate over sampled worlds; `None` if no world could be built.
pub fn evaluate(
    view: &PlayerView,
    log: &Log,
    cands: &[Action],
    samples: usize,
    infer_steps: usize,
    p: &Params,
) -> Option<(Vec<f64>, usize)> {
    let shell = shell(view)?;
    let me = view.seat;
    let played = played_by(view);
    let mut rng = ChaCha20Rng::seed_from_u64(decision_seed(view, log));
    let mut sums = vec![0.0f64; cands.len()];
    let mut n = 0usize;
    let mut tries = 0usize;
    let last_round = view.round == view.total_rounds;
    while n < samples && tries < samples * 3 {
        tries += 1;
        let Some(mut hidden) = sample_hidden(view, &played, &mut rng) else { continue };
        if infer_steps > 0 {
            hidden = refine(&shell, view, log, &played, hidden, infer_steps, &mut rng);
        }
        let hands = full_hands(view, &played, &hidden);
        let Some(base) = at_decision(&shell, &hands, log) else { continue };
        if base.to_act() != Some(me) {
            continue;
        }
        let seed: u64 = rng.gen();
        let mut vals = Vec::with_capacity(cands.len());
        for c in cands {
            let Some(o) = rollout(base.clone(), me, *c, seed) else { break };
            let bonus = if last_round { p.win_bonus * o.win.unwrap_or(0.0) } else { 0.0 };
            vals.push(f64::from(o.points) + bonus);
        }
        if vals.len() != cands.len() {
            continue;
        }
        for (s, v) in sums.iter_mut().zip(vals) {
            *s += v;
        }
        n += 1;
    }
    if n == 0 {
        None
    } else {
        Some((sums.into_iter().map(|s| s / n as f64).collect(), n))
    }
}

/// Evaluates `cands` and applies the switch margin against `default`.
pub fn search_choose(
    view: &PlayerView,
    log: &Log,
    default: Action,
    cands: &[Action],
    samples: usize,
    infer_steps: usize,
    p: &Params,
) -> Option<SearchResult> {
    let (evs, worlds) = evaluate(view, log, cands, samples, infer_steps, p)?;
    let mut options: Vec<Scored> = cands.iter().zip(evs).map(|(a, ev)| Scored { action: *a, ev }).collect();
    options.sort_by(|a, b| b.ev.total_cmp(&a.ev));
    let top = options.first()?;
    let default_ev = options.iter().find(|o| o.action == default).map(|o| o.ev);
    let base = match default_ev {
        Some(d) if top.action != default && top.ev - d <= p.switch_margin => default,
        _ => top.action,
    };
    Some(SearchResult { options, base, worlds })
}

fn push_unique(v: &mut Vec<Action>, a: Action, legal: &[Action]) {
    if legal.contains(&a) && !v.contains(&a) {
        v.push(a);
    }
}

/// Candidate actions for a non-play decision. `default` (the playbook move) is always included.
pub fn bid_candidates(view: &PlayerView, default: Action) -> Vec<Action> {
    let legal = &view.legal_actions;
    let mut out = Vec::new();
    push_unique(&mut out, default, legal);
    match view.phase {
        Phase::Dash { .. } => {
            push_unique(&mut out, Action::DashDecision { dash: false }, legal);
            push_unique(&mut out, Action::DashDecision { dash: true }, legal);
        }
        Phase::Auction { .. } => {
            push_unique(&mut out, Action::Pass, legal);
            for t in [Trump::NoTrump, Trump::Spades, Trump::Hearts, Trump::Diamonds, Trump::Clubs] {
                let c = i16::from(rule_count(&view.hand, t));
                for n in (c - 1)..=(c + 1) {
                    if let Ok(num) = u8::try_from(n) {
                        if (4..=13).contains(&num) {
                            push_unique(&mut out, Action::Call { call: Call { num, trump: t } }, legal);
                        }
                    }
                }
            }
        }
        Phase::Confirm { .. } => {
            push_unique(&mut out, Action::Confirm, legal);
            if let Some(h) = view.high_call {
                push_unique(&mut out, Action::Raise { num: h.num + 1 }, legal);
                push_unique(&mut out, Action::Raise { num: h.num + 2 }, legal);
            }
        }
        Phase::Estimation { .. } => {
            let trump = view.trump.or(view.preset_trump).unwrap_or(Trump::NoTrump);
            let rc = i16::from(rule_count(&view.hand, trump));
            for a in legal {
                if let Action::Estimate { num, super_trump: None } = a {
                    if (rc - 2..=rc + 3).contains(&i16::from(*num)) {
                        push_unique(&mut out, *a, legal);
                    }
                }
            }
        }
        _ => {}
    }
    out
}

/// Distinct card candidates: cards of one suit with no live (unseen) card between them are
/// interchangeable, so only one per group is evaluated. The playbook card is always kept.
pub fn play_candidates(view: &PlayerView, default: Action, max: usize) -> Vec<Action> {
    let live = unseen(view);
    let mut legal: Vec<Card> = view
        .legal_actions
        .iter()
        .filter_map(|a| match a {
            Action::Play { card } => Some(*card),
            _ => None,
        })
        .collect();
    legal.sort_by_key(|c| (suit_idx(c.suit), c.rank));
    let default_card = match default {
        Action::Play { card } => Some(card),
        _ => None,
    };
    let mut reps: Vec<Card> = Vec::new();
    let mut prev: Option<Card> = None;
    let mut group_has_default = false;
    for c in legal {
        let new_group = match prev {
            Some(p) => p.suit != c.suit || live.iter().any(|l| l.suit == c.suit && l.rank > p.rank && l.rank < c.rank),
            None => true,
        };
        if new_group {
            reps.push(c);
            group_has_default = false;
        }
        if Some(c) == default_card && !group_has_default {
            if let Some(last) = reps.last_mut() {
                *last = c;
            }
            group_has_default = true;
        }
        prev = Some(c);
    }
    if reps.len() > max {
        let mut keep: Vec<Card> = Vec::new();
        let ends = [reps.first().copied(), reps.last().copied(), default_card];
        keep.extend(ends.into_iter().flatten().filter(|c| reps.contains(c)));
        let stride = reps.len() as f64 / max as f64;
        let mut i = 0.0;
        while keep.len() < max && (i as usize) < reps.len() {
            let c = reps[i as usize];
            if !keep.contains(&c) {
                keep.push(c);
            }
            i += stride.max(1.0);
        }
        reps.retain(|c| keep.contains(c));
    }
    reps.into_iter().map(|card| Action::Play { card }).collect()
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::GameConfig;
    use crate::ai::decide as expert;

    fn seed32(g: u64, r: u8) -> [u8; 32] {
        let mut s = [0u8; 32];
        s[..8].copy_from_slice(&g.to_le_bytes());
        s[8] = r;
        s[9] = 0x53;
        s
    }

    /// Plays a game with the Expert for everyone; calls `probe` before each decision of seat 0.
    fn walk(game_id: u64, rounds: u8, mut probe: impl FnMut(&Game, &PlayerView, &[(Seat, Action)])) {
        let mut g = Game::new(GameConfig::default(), seed32(game_id, 1));
        let mut rng = ChaCha20Rng::seed_from_u64(game_id);
        let mut log: Vec<(Seat, Action)> = Vec::new();
        loop {
            match g.phase() {
                Phase::GameOver => break,
                Phase::RoundOver => {
                    if g.round() >= rounds {
                        break;
                    }
                    log.clear();
                    g.start_round(seed32(game_id, g.round() + 1)).unwrap();
                }
                _ => {
                    let seat = g.to_act().unwrap();
                    let view = g.view(seat);
                    if seat.index() == 0 {
                        probe(&g, &view, &log);
                    }
                    let a = expert(&view, &mut rng).unwrap();
                    g.apply(seat, a).unwrap();
                    log.push((seat, a));
                }
            }
        }
    }

    #[test]
    fn sampled_hidden_cards_respect_counts_voids_and_unseen() {
        let mut checked = 0;
        walk(3, 3, |_, view, _| {
            let played = played_by(view);
            let mut rng = ChaCha20Rng::seed_from_u64(1);
            let hidden = sample_hidden(view, &played, &mut rng).unwrap();
            let void = voids(view);
            for s in 1..4 {
                assert_eq!(hidden[s].len(), usize::from(view.seats[s].card_count));
                for c in &hidden[s] {
                    assert!(!view.hand.contains(c));
                    assert!(!played.iter().flatten().any(|p| p == c));
                    assert!(!void[s][suit_idx(c.suit)]);
                }
            }
            assert!(hidden[0].is_empty());
            checked += 1;
        });
        assert!(checked > 20);
    }

    #[test]
    fn replaying_the_log_over_true_hands_reproduces_the_view() {
        let mut checked = 0;
        walk(5, 2, |game, view, log| {
            let shell = shell(view).unwrap();
            // Round-start hands are public to the test only; the bot never has them.
            let json = serde_json::to_value(game).unwrap();
            let mut hands: [Vec<Card>; 4] = Default::default();
            for (i, h) in hands.iter_mut().enumerate() {
                *h = serde_json::from_value(json["hands"][i].clone()).unwrap();
            }
            let played = played_by(view);
            for (i, h) in hands.iter_mut().enumerate() {
                h.extend(played[i].iter().copied());
                sort_hand(h);
            }
            let sim = at_decision(&shell, &hands, log).unwrap();
            let mut a = sim.view(view.seat);
            let mut b = view.clone();
            a.deal_commitment = None;
            b.deal_commitment = None;
            assert_eq!(a, b);
            checked += 1;
        });
        assert!(checked > 10);
    }

    #[test]
    fn candidates_are_legal_and_include_the_default() {
        let mut checked = 0;
        walk(9, 2, |_, view, _| {
            let Some(default) = crate::ai::sameh::playbook::playbook_action(view) else { return };
            let c = match view.phase {
                Phase::Playing { .. } => play_candidates(view, default, 6),
                _ => bid_candidates(view, default),
            };
            assert!(c.contains(&default), "{default:?} missing from {c:?}");
            assert!(c.iter().all(|a| view.legal_actions.contains(a)));
            checked += 1;
        });
        assert!(checked > 10);
    }

    #[test]
    fn search_returns_a_legal_action_with_values() {
        let p = Params { samples_play: 4, samples_bid: 4, ..Params::default() };
        let mut checked = 0;
        walk(11, 3, |_, view, log| {
            if view.legal_actions.len() < 2 {
                return;
            }
            let Some(default) = crate::ai::sameh::playbook::playbook_action(view) else { return };
            let cands = match view.phase {
                Phase::Playing { .. } => play_candidates(view, default, 6),
                _ => bid_candidates(view, default),
            };
            let r = search_choose(view, log, default, &cands, 4, 0, &p).unwrap();
            assert!(view.legal_actions.contains(&r.base));
            assert!(r.options.windows(2).all(|w| w[0].ev >= w[1].ev));
            checked += 1;
        });
        assert!(checked > 5);
    }

    /// HONESTY: a game identical from seat 0's view, but with the other seats' hidden cards
    /// swapped around, must produce the same view and the same search decision.
    #[test]
    fn decision_ignores_hidden_hands() {
        let p = Params { samples_play: 6, samples_bid: 6, infer_bid: 8, infer_play: 4, ..Params::default() };
        let mut checked_phases = std::collections::HashSet::new();
        let mut total = 0;
        walk(21, 3, |game, view, log| {
            if view.legal_actions.len() < 2 || total >= 40 {
                return;
            }
            let Some(default) = crate::ai::sameh::playbook::playbook_action(view) else { return };
            // Build B: swap hidden cards between seats 1, 2 and 3 in the serialised game.
            let mut json = serde_json::to_value(game).unwrap();
            let mut swapped = 0;
            for (a, b) in [(1usize, 2usize), (2, 3), (3, 1)] {
                let (la, lb) = (json["hands"][a].as_array().unwrap().len(), json["hands"][b].as_array().unwrap().len());
                if la == 0 || lb == 0 {
                    continue;
                }
                let ca = json["hands"][a][0].clone();
                let cb = json["hands"][b][la.min(lb) - 1].clone();
                if ca != cb {
                    json["hands"][a][0] = cb;
                    json["hands"][b][la.min(lb) - 1] = ca;
                    swapped += 1;
                }
            }
            let other: Game = serde_json::from_value(json).unwrap();
            let view_b = other.view(view.seat);
            if swapped == 0 {
                return;
            }
            assert_eq!(view, &view_b, "views must be identical");
            assert_ne!(
                serde_json::to_value(game).unwrap()["hands"],
                serde_json::to_value(&other).unwrap()["hands"]
            );
            let run = |v: &PlayerView| {
                let cands = match v.phase {
                    Phase::Playing { .. } => play_candidates(v, default, 6),
                    _ => bid_candidates(v, default),
                };
                let infer = if matches!(v.phase, Phase::Playing { .. }) { p.infer_play } else { p.infer_bid };
                search_choose(v, log, default, &cands, 6, infer, &p).map(|r| (r.base, r.options.iter().map(|o| (o.action, o.ev.to_bits())).collect::<Vec<_>>()))
            };
            assert_eq!(run(view), run(&view_b));
            let pp = crate::ai::sameh::Params::with_budget(0.1);
            let m = |v: &PlayerView| {
                crate::ai::sameh::decide(v, log, &pp).map(|m| (m.action, m.options.iter().map(|o| o.ev.to_bits()).collect::<Vec<_>>()))
            };
            assert_eq!(m(view), m(&view_b), "public decide must also ignore hidden hands");
            checked_phases.insert(crate::ai::sameh::fmt::phase_name(view.phase));
            total += 1;
        });
        assert!(total >= 10, "only {total} decisions compared");
        for ph in ["dash", "auction", "estimate", "play"] {
            assert!(checked_phases.contains(ph), "phase {ph} not compared: {checked_phases:?}");
        }
    }
}

#[cfg(test)]
mod leak_tests {
    use super::*;
    use crate::GameConfig;

    #[test]
    fn seed_ignores_deal_commitment_and_depends_on_view() {
        let g = Game::new(GameConfig::default(), [9u8; 32]);
        let seat = g.to_act().unwrap();
        let v = g.view(seat);
        assert!(v.deal_commitment.is_some());
        let mut other = v.clone();
        other.deal_commitment = Some("0".repeat(64));
        assert_eq!(decision_seed(&v, &[]), decision_seed(&other, &[]));
        let mut changed = v.clone();
        changed.round += 1;
        assert_ne!(decision_seed(&v, &[]), decision_seed(&changed, &[]));
    }

    #[test]
    fn shell_reports_the_round_state_from_the_view() {
        let g = Game::new(GameConfig::default(), [4u8; 32]);
        let v = g.view(g.to_act().unwrap());
        let s = shell(&v).unwrap();
        assert_eq!(s.phase(), Phase::RoundOver);
        assert_eq!(s.round(), 0);
    }
}
