//! Pure checkers for the soak harness (AD40, checks 1-4). Nothing here touches the network,
//! so every rule is unit-tested against fixtures.
use game_core::fairness::{audit_deal, seed_from_hex};
use game_core::{deal, Card, Event, FinalResult, PlayerView, RoundResult, Seat};
use game_core::CompletedTrick;
use serde::Serialize;
use std::collections::{BTreeSet, HashMap};
use std::time::Instant;

/// Which check a failure belongs to.
#[derive(Serialize, Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
#[serde(rename_all = "snake_case")]
pub enum Check {
    /// No view for too long, or the game never ended.
    Stall,
    /// Hand size disagrees with the public card count, or a held card is not in the dealt hand.
    HiddenInfo,
    /// Commit-reveal audit failed.
    Fairness,
    /// Score arithmetic disagrees with the reported round or final result.
    Scores,
    /// The `games` row is missing, duplicated or different from the final result.
    Persistence,
    /// `/metrics` disagrees with what the run did (check 6).
    Metrics,
    /// The game could not be set up (register, create, join, connect).
    Setup,
}

/// One failed check with a human-readable detail.
#[derive(Serialize, Clone, Debug, PartialEq, Eq)]
pub struct Failure {
    /// The check that failed.
    pub check: Check,
    /// What went wrong.
    pub detail: String,
}

impl Failure {
    /// Builds a failure.
    pub fn new(check: Check, detail: impl Into<String>) -> Self {
        Failure { check, detail: detail.into() }
    }
}

/// A source of monotonic milliseconds (fakeable in tests).
pub trait Clock {
    /// Milliseconds since an arbitrary fixed origin.
    fn now_ms(&self) -> u64;
}

/// The real clock.
pub struct SystemClock(Instant);

impl SystemClock {
    /// Starts a clock at "now".
    pub fn new() -> Self {
        SystemClock(Instant::now())
    }
}

impl Default for SystemClock {
    fn default() -> Self {
        Self::new()
    }
}

impl Clock for SystemClock {
    fn now_ms(&self) -> u64 {
        u64::try_from(self.0.elapsed().as_millis()).unwrap_or(u64::MAX)
    }
}

/// Detects "no view for `limit_ms`" (check 1). Inactive until the first view arrives.
pub struct StallDetector {
    limit_ms: u64,
    last_view_ms: Option<u64>,
}

impl StallDetector {
    /// Creates a detector that trips after `limit_ms` without a view.
    pub fn new(limit_ms: u64) -> Self {
        StallDetector { limit_ms, last_view_ms: None }
    }

    /// Records that a view arrived at `now_ms`.
    pub fn on_view(&mut self, now_ms: u64) {
        self.last_view_ms = Some(now_ms);
    }

    /// Whether more than `limit_ms` passed since the last view.
    pub fn stalled(&self, now_ms: u64) -> bool {
        self.last_view_ms.is_some_and(|t| now_ms.saturating_sub(t) > self.limit_ms)
    }
}

/// Tracks cumulative scores across `RoundScored` events (check 4).
pub struct ScoreTracker {
    scores: Vec<i32>,
}

impl Default for ScoreTracker {
    fn default() -> Self {
        ScoreTracker { scores: vec![0; 4] }
    }
}

impl ScoreTracker {
    /// The cumulative scores implied by the events seen so far.
    pub fn scores(&self) -> &[i32] {
        &self.scores
    }

    /// Checks one scored round and advances the tracked scores to `scores_after`.
    pub fn on_round_scored(&mut self, r: &RoundResult) -> Vec<Failure> {
        let mut out = Vec::new();
        let mut fail = |d: String| out.push(Failure::new(Check::Scores, d));
        if r.scores_after.len() != 4 || r.players.len() != 4 {
            fail(format!("round {}: expected 4 players and scores", r.round));
            return out;
        }
        for (i, prev) in self.scores.iter().enumerate() {
            let Some(p) = r.players.iter().find(|p| p.seat.index() == i) else {
                fail(format!("round {}: no result for seat {i}", r.round));
                continue;
            };
            let delta = r.scores_after[i] - prev;
            if delta != p.total {
                fail(format!("round {} seat {i}: score moved {delta}, total says {}", r.round, p.total));
            }
            let expected = if r.saaydeh {
                0
            } else {
                (p.base + p.call_bonus + p.sole_bonus + p.risk + p.dash) * i32::from(p.multiplier)
            };
            if p.total != expected {
                fail(format!("round {} seat {i}: total {} != multiplier x parts = {expected}", r.round, p.total));
            }
        }
        self.scores = r.scores_after.clone();
        out
    }

    /// Adopts the scores of a view; used after a rejoin, when the events in between were missed.
    pub fn resync(&mut self, v: &PlayerView) {
        if v.seats.len() == 4 {
            self.scores = v.seats.iter().map(|s| s.score).collect();
        }
    }

    /// Checks the final result against the last `scores_after` (or unchanged scores).
    pub fn on_game_over(&self, f: &FinalResult) -> Vec<Failure> {
        if f.scores == self.scores {
            vec![]
        } else {
            vec![Failure::new(Check::Scores, format!("final {:?} != last scores {:?}", f.scores, self.scores))]
        }
    }

    /// Checks that the public per-seat scores in a view match the tracked scores.
    pub fn check_view(&self, v: &PlayerView) -> Vec<Failure> {
        let seen: Vec<i32> = v.seats.iter().map(|s| s.score).collect();
        if seen == self.scores {
            vec![]
        } else {
            vec![Failure::new(Check::Scores, format!("round {}: view scores {seen:?} != tracked {:?}", v.round, self.scores))]
        }
    }
}

#[derive(Default)]
struct RoundRec {
    commitment: Option<String>,
    hand_at_deal: Option<Vec<Card>>,
    held: Vec<Card>,
    tricks: Vec<CompletedTrick>,
}

/// Tracks hand counts and the commit-reveal audit for one seat (checks 2 and 3).
pub struct FairnessTracker {
    seat: Seat,
    rounds: HashMap<u8, RoundRec>,
    event_round: Option<u8>,
    ended: BTreeSet<u8>,
    revealed: BTreeSet<u8>,
    first_round: Option<u8>,
    reveals: u32,
}

impl FairnessTracker {
    /// A tracker for the client playing `seat`.
    pub fn new(seat: Seat) -> Self {
        FairnessTracker {
            seat,
            rounds: HashMap::new(),
            event_round: None,
            ended: BTreeSet::new(),
            revealed: BTreeSet::new(),
            first_round: None,
            reveals: 0,
        }
    }

    /// Number of audited reveals so far.
    pub fn reveals(&self) -> u32 {
        self.reveals
    }

    /// Call before the events of a message: anchors the round counter on the first view.
    pub fn anchor(&mut self, v: &PlayerView) {
        if self.event_round.is_none() {
            self.event_round = Some(v.round);
        }
        if self.first_round.is_none() {
            self.first_round = Some(v.round);
        }
    }

    /// After a rejoin: events of the away period are lost, so continue from the view's round.
    pub fn resync(&mut self, v: &PlayerView) {
        self.event_round = Some(v.round);
    }

    /// Processes one public event.
    pub fn on_event(&mut self, ev: &Event) -> Vec<Failure> {
        let mut out = Vec::new();
        match ev {
            Event::RoundStarted { round, .. } => self.event_round = Some(*round),
            Event::TrickWon { trick, .. } => {
                if let Some(r) = self.event_round {
                    self.rounds.entry(r).or_default().tricks.push(trick.clone());
                }
            }
            Event::RoundScored { result } => {
                self.ended.insert(result.round);
            }
            Event::RoundVoid { round, .. } => {
                self.ended.insert(*round);
            }
            Event::DealRevealed { round, seed, commitment } => {
                self.reveals += 1;
                if !self.ended.contains(round) {
                    out.push(Failure::new(Check::Fairness, format!("round {round}: seed revealed before the round ended")));
                }
                if !self.revealed.insert(*round) {
                    out.push(Failure::new(Check::Fairness, format!("round {round}: seed revealed twice")));
                }
                out.extend(self.audit(*round, seed, commitment));
            }
            _ => {}
        }
        out
    }

    fn audit(&mut self, round: u8, seed_hex: &str, revealed_commitment: &str) -> Vec<Failure> {
        let fail = |d: String| vec![Failure::new(Check::Fairness, format!("round {round}: {d}"))];
        let Some(rec) = self.rounds.remove(&round) else {
            return fail("reveal for a round with no recorded deal".into());
        };
        let Some(seen) = rec.commitment.as_deref() else {
            return fail("no commitment was seen at the deal".into());
        };
        let Ok(seed) = seed_from_hex(seed_hex) else {
            return fail("revealed seed is not 64 hex characters".into());
        };
        let mut out = Vec::new();
        if revealed_commitment != seen {
            out.extend(fail("DealRevealed.commitment differs from the commitment seen at the deal".into()));
        }
        let a = audit_deal(&seed, seen, self.seat, rec.hand_at_deal.as_deref(), &rec.tricks);
        if !a.commitment_ok {
            out.extend(fail("sha256(seed) does not match the commitment".into()));
        }
        if a.hand_ok == Some(false) {
            out.push(Failure::new(Check::Fairness, format!("round {round}: hand at deal differs from deal(seed)")));
        }
        if !a.plays_ok {
            out.extend(fail("a played card was not in the dealer's hand for that seat".into()));
        }
        let dealt = &deal(seed)[self.seat.index()];
        if let Some(c) = rec.held.iter().find(|c| !dealt.contains(c)) {
            out.push(Failure::new(Check::HiddenInfo, format!("round {round}: held card {c:?} not in deal(seed)")));
        }
        out
    }

    /// Processes the view of a message (after its events).
    pub fn on_view(&mut self, v: &PlayerView) -> Vec<Failure> {
        let mut out = Vec::new();
        let counted = v.seats.get(v.seat.index()).map(|s| usize::from(s.card_count));
        if counted != Some(v.hand.len()) {
            out.push(Failure::new(
                Check::HiddenInfo,
                format!("round {}: hand has {} cards, public count {counted:?}", v.round, v.hand.len()),
            ));
        }
        let rec = self.rounds.entry(v.round).or_default();
        match (&rec.commitment, &v.deal_commitment) {
            (None, Some(c)) => rec.commitment = Some(c.clone()),
            (Some(a), Some(b)) if a != b => {
                out.push(Failure::new(Check::Fairness, format!("round {}: commitment changed mid-round", v.round)));
            }
            _ => {}
        }
        if rec.hand_at_deal.is_none() && v.hand.len() == 13 {
            rec.hand_at_deal = Some(v.hand.clone());
        }
        for c in &v.hand {
            if !rec.held.contains(c) {
                rec.held.push(*c);
            }
        }
        out
    }

    /// Final consistency check at `GameOver`: every round whose end the client saw was revealed
    /// (compared per round, so a duplicate cannot hide a missing one), and the client saw round 1.
    /// A client that first sees a later round leaves the earlier rounds unaudited; that is a
    /// harness setup failure, never a silent pass.
    pub fn finish(&self) -> Vec<Failure> {
        let mut out: Vec<Failure> = self
            .ended
            .difference(&self.revealed)
            .map(|r| Failure::new(Check::Fairness, format!("round {r}: ended without DealRevealed")))
            .collect();
        if let Some(r) = self.first_round.filter(|r| *r != 1) {
            out.push(Failure::new(Check::Setup, format!("client first saw round {r}; earlier rounds were not audited")));
        }
        out
    }
}

/// Sum of every sample of metric `name` (all label sets) in Prometheus text; `None` if absent.
pub fn metric_sum(text: &str, name: &str) -> Option<f64> {
    let mut found = false;
    let mut sum = 0.0;
    for line in text.lines().filter(|l| !l.starts_with('#')) {
        let Some(rest) = line.strip_prefix(name) else { continue };
        if !(rest.starts_with(' ') || rest.starts_with('{')) {
            continue;
        }
        if let Some(v) = line.rsplit(' ').next().and_then(|v| v.parse::<f64>().ok()) {
            found = true;
            sum += v;
        }
    }
    found.then_some(sum)
}

/// Check 6: compares two `/metrics` scrapes taken before and after a run on a dedicated server.
/// `started`/`finished` are the games the run created and saw finish; the gauges must be back at 0.
pub fn check_metrics(before: &str, after: &str, started: usize, finished: usize) -> Vec<Failure> {
    let mut out = Vec::new();
    let mut fail = |d: String| out.push(Failure::new(Check::Metrics, d));
    let delta = |name: &str| metric_sum(after, name).unwrap_or(0.0) - metric_sum(before, name).unwrap_or(0.0);
    // game_autopilot_seats only exists once a human seat has gone Away, so absent means 0.
    for name in ["game_games_started_total", "game_games_finished_total", "game_decision_seconds_count", "game_rooms_active", "game_ws_connections"] {
        if metric_sum(after, name).is_none() {
            fail(format!("series {name} is missing"));
        }
    }
    let (s, f) = (delta("game_games_started_total"), delta("game_games_finished_total"));
    if s != started as f64 {
        fail(format!("game_games_started_total rose by {s}, run started {started}"));
    }
    if f != finished as f64 {
        fail(format!("game_games_finished_total rose by {f}, run finished {finished}"));
    }
    for name in ["game_stuck_total", "game_games_abandoned_total"] {
        let d = delta(name);
        if d != 0.0 {
            fail(format!("{name} rose by {d}"));
        }
    }
    for name in ["game_rooms_active", "game_ws_connections", "game_autopilot_seats"] {
        if let Some(v) = metric_sum(after, name) {
            if v != 0.0 {
                fail(format!("{name} is {v} after the run, expected 0"));
            }
        }
    }
    out
}

#[cfg(test)]
mod tests {
    use super::*;
    use game_core::fairness::{commitment, to_hex};
    use game_core::{OverUnder, PlayerRoundScore, Role, SeatInfo};

    fn seat(i: u8) -> Seat {
        Seat::new(i).expect("seat")
    }

    fn player(i: u8, total: i32, base: i32, mult: u8) -> PlayerRoundScore {
        PlayerRoundScore {
            seat: seat(i),
            role: Role::Caller,
            estimate: 3,
            tricks: 3,
            made: true,
            base,
            call_bonus: 0,
            sole_bonus: 0,
            risk: 0,
            dash: 0,
            multiplier: mult,
            total,
        }
    }

    fn result(saaydeh: bool, bases: [i32; 4], mult: u8) -> RoundResult {
        let total = |b: i32| if saaydeh { 0 } else { b * i32::from(mult) };
        RoundResult {
            round: 1,
            saaydeh,
            estimate_total: 12,
            over_under: OverUnder::Under,
            multiplier: mult,
            next_multiplier: 1,
            players: bases.iter().enumerate().map(|(i, b)| player(i as u8, total(*b), *b, mult)).collect(),
            scores_after: bases.iter().map(|b| total(*b)).collect(),
        }
    }

    #[test]
    fn score_checker_accepts_consistent_round_and_rejects_tampering() {
        let ok = result(false, [13, 11, -5, 0], 2);
        assert!(ScoreTracker::default().on_round_scored(&ok).is_empty(), "consistent round passes");

        let mut bad = ok.clone();
        bad.players[0].total += 1; // tampered total
        let f = ScoreTracker::default().on_round_scored(&bad);
        assert!(f.iter().all(|f| f.check == Check::Scores));
        assert_eq!(f.len(), 2, "delta and multiplier arithmetic both flagged: {f:?}");

        let mut bad2 = ok.clone();
        bad2.scores_after[1] += 5; // tampered cumulative score
        assert_eq!(ScoreTracker::default().on_round_scored(&bad2).len(), 1);
    }

    #[test]
    fn saaydeh_round_scores_zero_even_with_nonzero_parts() {
        let r = result(true, [3, 3, -3, 0], 1);
        assert!(ScoreTracker::default().on_round_scored(&r).is_empty());
        let mut bad = r.clone();
        bad.players[0].total = 3;
        bad.scores_after[0] = 3;
        assert_eq!(ScoreTracker::default().on_round_scored(&bad).len(), 1);
    }

    #[test]
    fn view_scores_must_match_tracked() {
        let mut t = ScoreTracker::default();
        let v = view_for(0, 1, vec![], None);
        assert!(t.check_view(&v).is_empty());
        assert!(t.on_round_scored(&result(false, [4, 0, 0, 0], 1)).is_empty());
        assert_eq!(t.check_view(&v).len(), 1, "view still shows 0 for seat 0");
    }

    #[test]
    fn final_result_must_equal_last_scores() {
        let mut t = ScoreTracker::default();
        let r = result(false, [10, 0, 0, 0], 1);
        assert!(t.on_round_scored(&r).is_empty());
        let good = FinalResult { scores: vec![10, 0, 0, 0], winners: vec![seat(0)] };
        assert!(t.on_game_over(&good).is_empty());
        let bad = FinalResult { scores: vec![11, 0, 0, 0], winners: vec![seat(0)] };
        assert_eq!(t.on_game_over(&bad).len(), 1);
    }

    #[test]
    fn stall_detector_with_fake_clock() {
        struct Fake(std::cell::Cell<u64>);
        impl Clock for Fake {
            fn now_ms(&self) -> u64 {
                self.0.get()
            }
        }
        let clock = Fake(std::cell::Cell::new(0));
        let mut d = StallDetector::new(5_000);
        clock.0.set(100_000);
        assert!(!d.stalled(clock.now_ms()), "inactive before the first view");
        d.on_view(clock.now_ms());
        clock.0.set(105_000);
        assert!(!d.stalled(clock.now_ms()), "exactly at the limit is fine");
        clock.0.set(105_001);
        assert!(d.stalled(clock.now_ms()));
        d.on_view(clock.now_ms());
        assert!(!d.stalled(clock.now_ms()), "a view resets the timer");
    }

    fn view_for(seat_i: u8, round: u8, hand: Vec<Card>, commit: Option<String>) -> PlayerView {
        let game = game_core::Game::new(game_core::GameConfig::default(), [1u8; 32]);
        let mut v = game.view(seat(seat_i));
        v.round = round;
        v.seats = (0..4u8)
            .map(|i| SeatInfo {
                seat: seat(i),
                card_count: u8::try_from(hand.len()).expect("len"),
                dash: None,
                last_call: None,
                passed: false,
                estimate: None,
                super_trump: None,
                role: None,
                tricks: 0,
                score: 0,
                avoid: false,
                standing: None,
            })
            .collect();
        v.hand = hand;
        v.deal_commitment = commit;
        v
    }

    #[test]
    fn hand_count_mismatch_is_flagged() {
        let seed = [9u8; 32];
        let hand = deal(seed)[1].clone();
        let mut t = FairnessTracker::new(seat(1));
        let v = view_for(1, 1, hand.clone(), Some(commitment(&seed)));
        assert!(t.on_view(&v).is_empty());
        let mut bad = v.clone();
        bad.hand.pop();
        let f = t.on_view(&bad);
        assert_eq!(f.len(), 1);
        assert_eq!(f[0].check, Check::HiddenInfo);
    }

    #[test]
    fn audit_passes_for_honest_deal_and_fails_for_tampering() {
        let seed = [9u8; 32];
        let hand = deal(seed)[2].clone();
        let c = commitment(&seed);
        let reveal = Event::DealRevealed { round: 1, seed: to_hex(&seed), commitment: c.clone() };
        let end = Event::RoundVoid { round: 1, next_multiplier: 2 };

        let mut t = FairnessTracker::new(seat(2));
        t.anchor(&view_for(2, 1, hand.clone(), Some(c.clone())));
        assert!(t.on_view(&view_for(2, 1, hand.clone(), Some(c.clone()))).is_empty());
        assert!(t.on_event(&end).is_empty());
        assert!(t.on_event(&reveal).is_empty());
        assert!(t.finish().is_empty());
        assert_eq!(t.reveals(), 1);

        // Wrong commitment shown at deal.
        let mut t = FairnessTracker::new(seat(2));
        t.on_view(&view_for(2, 1, hand.clone(), Some("00".repeat(32))));
        let f = t.on_event(&reveal);
        assert!(f.iter().any(|f| f.check == Check::Fairness), "{f:?}");

        // Hand seen at deal is not the dealt hand.
        let mut t = FairnessTracker::new(seat(2));
        let other = deal(seed)[3].clone();
        t.on_view(&view_for(2, 1, other, Some(c.clone())));
        let f = t.on_event(&reveal);
        assert!(f.iter().any(|f| f.check == Check::Fairness), "{f:?}");
        assert!(f.iter().any(|f| f.check == Check::HiddenInfo), "{f:?}");

        // Reveal with no recorded deal.
        let mut t = FairnessTracker::new(seat(2));
        t.on_event(&end);
        assert_eq!(t.on_event(&reveal).len(), 1);

        // Reveal before the round ended (AD38: seed must stay secret until the end).
        let mut t = FairnessTracker::new(seat(2));
        t.on_view(&view_for(2, 1, hand.clone(), Some(c.clone())));
        let f = t.on_event(&reveal);
        assert!(f.iter().any(|f| f.detail.contains("before the round ended")), "{f:?}");
    }

    #[test]
    fn finish_requires_a_reveal_per_ended_round() {
        let mut t = FairnessTracker::new(seat(0));
        t.on_event(&Event::RoundVoid { round: 1, next_multiplier: 2 });
        assert_eq!(t.finish().len(), 1);
    }

    #[test]
    fn duplicate_reveal_cannot_mask_a_missing_one() {
        let seed = [9u8; 32];
        let c = commitment(&seed);
        let mut t = FairnessTracker::new(seat(0));
        t.anchor(&view_for(0, 1, deal(seed)[0].clone(), Some(c.clone())));
        for r in [1u8, 2] {
            t.on_view(&view_for(0, r, deal(seed)[0].clone(), Some(c.clone())));
            t.on_event(&Event::RoundVoid { round: r, next_multiplier: 2 });
        }
        let reveal = Event::DealRevealed { round: 1, seed: to_hex(&seed), commitment: c.clone() };
        t.on_event(&reveal);
        let f = t.on_event(&reveal);
        assert!(f.iter().any(|f| f.detail.contains("revealed twice")), "{f:?}");
        // Two reveals for two ended rounds, but round 2 was never revealed.
        assert_eq!(t.reveals(), 2);
        let f = t.finish();
        assert!(f.iter().any(|f| f.detail.contains("round 2: ended without DealRevealed")), "{f:?}");
    }

    #[test]
    fn late_first_view_is_a_setup_failure() {
        let seed = [9u8; 32];
        let mut t = FairnessTracker::new(seat(0));
        t.anchor(&view_for(0, 2, deal(seed)[0].clone(), Some(commitment(&seed))));
        let f = t.finish();
        assert_eq!(f.len(), 1);
        assert_eq!(f[0].check, Check::Setup);
    }

    #[test]
    fn resync_continues_from_the_view() {
        let seed = [9u8; 32];
        let hand = deal(seed)[0].clone();
        let mut t = FairnessTracker::new(seat(0));
        t.anchor(&view_for(0, 1, hand.clone(), None));
        let v = view_for(0, 4, hand, None);
        t.resync(&v);
        t.on_event(&Event::TrickWon { trick: CompletedTrick { leader: seat(0), cards: vec![], winner: seat(1) }, number: 1 });
        assert!(t.rounds.contains_key(&4), "tricks must be filed under the resynced round");
        let mut s = ScoreTracker::default();
        let mut v2 = v.clone();
        for (i, seat) in v2.seats.iter_mut().enumerate() {
            seat.score = 10 * i as i32;
        }
        s.resync(&v2);
        assert_eq!(s.scores(), &[0, 10, 20, 30]);
        assert!(s.check_view(&v2).is_empty());
    }

    const SCRAPE_BEFORE: &str = "game_games_started_total 5\ngame_games_finished_total 5\n";
    fn scrape_after(started: u32, rooms: u32) -> String {
        format!(
            "# TYPE x counter\ngame_games_started_total {started}\ngame_games_finished_total {started}\n\
             game_decision_seconds_count{{by=\"bot\"}} 7\ngame_decision_seconds_count{{by=\"safe\"}} 3\n\
             game_rooms_active {rooms}\ngame_ws_connections 0\ngame_autopilot_seats 0\n"
        )
    }

    #[test]
    fn metric_sum_adds_label_sets_and_ignores_prefixes() {
        let t = scrape_after(7, 0);
        assert_eq!(metric_sum(&t, "game_decision_seconds_count"), Some(10.0));
        assert_eq!(metric_sum(&t, "game_games_started_total"), Some(7.0));
        assert_eq!(metric_sum(&t, "game_games"), None);
        assert_eq!(metric_sum(&t, "game_stuck_total"), None);
    }

    #[test]
    fn metrics_check_accepts_a_clean_run_and_flags_drift() {
        assert!(check_metrics(SCRAPE_BEFORE, &scrape_after(7, 0), 2, 2).is_empty());
        let f = check_metrics(SCRAPE_BEFORE, &scrape_after(7, 0), 3, 2);
        assert!(f.iter().any(|f| f.detail.contains("started")), "{f:?}");
        let f = check_metrics(SCRAPE_BEFORE, &scrape_after(7, 1), 2, 2);
        assert!(f.iter().any(|f| f.detail.contains("game_rooms_active")), "{f:?}");
        let stuck = format!("{}game_stuck_total 1\n", scrape_after(7, 0));
        assert!(!check_metrics(SCRAPE_BEFORE, &stuck, 2, 2).is_empty());
        assert!(!check_metrics(SCRAPE_BEFORE, "", 2, 2).is_empty());
    }
}
