//! Human-like timing model for simbots (AD47). Pure: no network, no clock. Which action a
//! simbot takes always comes from `ai::decide`; this module only decides *when* and *whether*.
use game_core::{Action, Event, Phase, PlayerView, Seat};
use rand::Rng;
use rand_chacha::ChaCha20Rng;
use std::time::{Duration, Instant};

/// Safety margin kept before the server deadline.
pub const DEADLINE_MARGIN: Duration = Duration::from_millis(700);
/// Minimum client-side gap between two phrases (D43; the server allows one per 3 s).
pub const PHRASE_GAP: Duration = Duration::from_millis(3500);

/// Knobs of one simbot's behaviour.
#[derive(Clone, Debug, PartialEq)]
pub struct HumanProfile {
    /// Scales think times (1.0 = human pace).
    pub pace: f64,
    /// Per-decision probability of not acting at all, so the server's safe action fires (D13).
    pub sit_out: f64,
    /// Per-decision probability of dropping the socket.
    pub drop: f64,
    /// Fraction of drops that stay away 65-80 s, crossing the 60 s bot takeover.
    pub long_drop: f64,
    /// Per-game probability of leaving for good (D27).
    pub leave: f64,
    /// Whether to send D22 preset phrases (D43).
    pub phrases: bool,
}

impl Default for HumanProfile {
    fn default() -> Self {
        HumanProfile { pace: 1.0, sit_out: 0.03, drop: 0.01, long_drop: 0.2, leave: 0.0, phrases: true }
    }
}

/// The kind of decision a seat faces; selects the think-time band.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DecisionKind {
    /// Dash Call or Continue.
    Dash,
    /// Auction call or pass.
    Auction,
    /// Confirm or raise.
    Confirm,
    /// Estimate.
    Estimate,
    /// Play a card; `forced` when only one card is legal.
    Play {
        /// Exactly one legal action.
        forced: bool,
    },
}

/// The decision the view asks for, or `None` when it is not this seat's turn.
pub fn decision_kind(view: &PlayerView) -> Option<DecisionKind> {
    if view.legal_actions.is_empty() {
        return None;
    }
    match view.phase {
        Phase::Dash { .. } => Some(DecisionKind::Dash),
        Phase::Auction { .. } => Some(DecisionKind::Auction),
        Phase::Confirm { .. } => Some(DecisionKind::Confirm),
        Phase::Estimation { .. } => Some(DecisionKind::Estimate),
        Phase::Playing { .. } => Some(DecisionKind::Play { forced: view.legal_actions.len() == 1 }),
        Phase::RoundOver | Phase::GameOver => None,
    }
}

/// Identity of one decision: a pending action planned for another key is stale.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct DecisionKey {
    round: u8,
    phase: String,
    hand: usize,
    legal: Vec<Action>,
}

/// The key of the decision `view` asks for, or `None` when it is not this seat's turn.
pub fn decision_key(view: &PlayerView) -> Option<DecisionKey> {
    decision_kind(view)?;
    Some(DecisionKey { round: view.round, phase: format!("{:?}", view.phase), hand: view.hand.len(), legal: view.legal_actions.clone() })
}

/// When to act, as an offset from the view's receipt.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Timing {
    /// Act after this delay.
    ActAt(Duration),
    /// Do not act; the server's safe action must fire.
    SitOut,
}

fn band(k: DecisionKind) -> (f64, f64) {
    match k {
        DecisionKind::Dash => (1.5, 4.0),
        DecisionKind::Auction => (2.0, 6.0),
        DecisionKind::Confirm => (1.0, 3.0),
        DecisionKind::Estimate => (2.0, 6.0),
        DecisionKind::Play { forced: false } => (0.8, 3.0),
        DecisionKind::Play { forced: true } => (0.4, 1.2),
    }
}

/// Chooses when to act. `turn` is the room's turn length; `deadline_ms - turn` is the UI pause
/// (deal preview, trick sweep) that is waited first. The result never exceeds the deadline
/// minus [`DEADLINE_MARGIN`].
pub fn plan_decision(p: &HumanProfile, k: DecisionKind, turn: Duration, deadline_ms: Option<u32>, rng: &mut ChaCha20Rng) -> Timing {
    if rng.gen_bool(p.sit_out.clamp(0.0, 1.0)) {
        return Timing::SitOut;
    }
    let (lo, hi) = band(k);
    let mut secs = rng.gen_range(lo..hi);
    if rng.gen_bool(0.1) {
        secs *= 2.0; // "thinking": the long tail
    }
    let think = Duration::from_secs_f64(secs * p.pace.max(0.0));
    match deadline_ms {
        None => Timing::ActAt(think),
        Some(d) => {
            let d = Duration::from_millis(u64::from(d));
            let pause = d.saturating_sub(turn);
            Timing::ActAt((pause + think).min(d.saturating_sub(DEADLINE_MARGIN)))
        }
    }
}

/// What to do about a decision about to be sent.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum DropPlan {
    /// Act normally.
    None,
    /// Close the socket and reconnect after this long (1-8 s).
    Short(Duration),
    /// Stay away 65-80 s, past the 60 s takeover.
    Long(Duration),
}

/// Rolls a socket drop for one decision.
pub fn plan_drop(p: &HumanProfile, rng: &mut ChaCha20Rng) -> DropPlan {
    if !rng.gen_bool(p.drop.clamp(0.0, 1.0)) {
        return DropPlan::None;
    }
    if rng.gen_bool(p.long_drop.clamp(0.0, 1.0)) {
        DropPlan::Long(Duration::from_millis(rng.gen_range(65_000..=80_000)))
    } else {
        DropPlan::Short(Duration::from_millis(rng.gen_range(1_000..=8_000)))
    }
}

/// Rolls whether this simbot leaves the game, and at which round (2-17, final).
pub fn plan_leave(p: &HumanProfile, rng: &mut ChaCha20Rng) -> Option<u8> {
    rng.gen_bool(p.leave.clamp(0.0, 1.0)).then(|| rng.gen_range(2..=17))
}

/// Events that may prompt a phrase.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Trigger {
    /// Just sat down.
    Seated,
    /// Another seat won a trick.
    TrickLostToOther,
    /// The deadline passed without our action.
    MissedDeadline,
    /// The game ended.
    GameOver,
}

/// The D22 phrase ids a simbot may send; nothing else is ever sent (D43).
pub const PHRASE_IDS: [&str; 6] = ["Hello", "GoodLuck", "WellPlayed", "Thanks", "Oops", "GoodGame"];

/// Client-side rate gate and chooser for phrases.
#[derive(Default)]
pub struct PhraseGate {
    last: Option<Instant>,
}

impl PhraseGate {
    /// Maybe returns a phrase id for `t`; never two within [`PHRASE_GAP`].
    pub fn pick(&mut self, t: Trigger, now: Instant, rng: &mut ChaCha20Rng) -> Option<&'static str> {
        if self.last.is_some_and(|l| now.saturating_duration_since(l) < PHRASE_GAP) {
            return None;
        }
        let (prob, ids): (f64, &[&'static str]) = match t {
            Trigger::Seated => (0.30, &["Hello", "GoodLuck"]),
            Trigger::TrickLostToOther => (0.03, &["WellPlayed"]),
            Trigger::MissedDeadline => (0.30, &["Oops"]),
            Trigger::GameOver => (0.50, &["GoodGame"]),
        };
        if !rng.gen_bool(prob) {
            return None;
        }
        let id = ids[rng.gen_range(0..ids.len())];
        self.last = Some(now);
        Some(id)
    }
}

/// True when `events` contain a trick won by a seat other than `me`.
pub fn trick_lost_to_other(events: &[Event], me: Seat) -> bool {
    events.iter().any(|e| matches!(e, Event::TrickWon { trick, .. } if trick.winner != me))
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::SeedableRng;

    const KINDS: [DecisionKind; 6] = [
        DecisionKind::Dash,
        DecisionKind::Auction,
        DecisionKind::Confirm,
        DecisionKind::Estimate,
        DecisionKind::Play { forced: false },
        DecisionKind::Play { forced: true },
    ];

    fn rng(seed: u64) -> ChaCha20Rng {
        ChaCha20Rng::seed_from_u64(seed)
    }

    fn no_sit(pace: f64) -> HumanProfile {
        HumanProfile { sit_out: 0.0, pace, ..HumanProfile::default() }
    }

    #[test]
    fn think_time_is_inside_its_band_without_deadline() {
        let mut r = rng(1);
        for pace in [0.15, 1.0, 2.0] {
            for k in KINDS {
                let (lo, hi) = band(k);
                for _ in 0..500 {
                    let Timing::ActAt(d) = plan_decision(&no_sit(pace), k, Duration::from_secs(10), None, &mut r) else {
                        panic!("sit_out is 0")
                    };
                    let s = d.as_secs_f64();
                    assert!(s >= lo * pace - 1e-9 && s <= hi * pace * 2.0 + 1e-9, "{k:?} pace {pace}: {s}");
                }
            }
        }
    }

    #[test]
    fn never_later_than_deadline_minus_margin() {
        let mut r = rng(2);
        for pace in [0.15, 1.0, 3.0] {
            for k in KINDS {
                for deadline in [900u32, 2_000, 5_000, 10_000, 20_000] {
                    for _ in 0..200 {
                        let Timing::ActAt(d) = plan_decision(&no_sit(pace), k, Duration::from_secs(5), Some(deadline), &mut r) else {
                            panic!("sit_out is 0")
                        };
                        assert!(d <= Duration::from_millis(u64::from(deadline)).saturating_sub(DEADLINE_MARGIN), "{k:?} {deadline}: {d:?}");
                    }
                }
            }
        }
    }

    #[test]
    fn ui_pause_is_waited_first() {
        // turn 10 s, deadline 14 s left => 4 s pause before thinking; pace tiny so think ~ 0.
        let mut r = rng(3);
        let p = no_sit(0.001);
        for _ in 0..100 {
            let Timing::ActAt(d) = plan_decision(&p, DecisionKind::Dash, Duration::from_secs(10), Some(14_000), &mut r) else {
                panic!("sit_out is 0")
            };
            assert!(d >= Duration::from_secs(4), "{d:?}");
            assert!(d < Duration::from_millis(4_100), "{d:?}");
        }
    }

    #[test]
    fn sit_out_frequency_matches_the_profile() {
        let mut r = rng(4);
        let p = HumanProfile { sit_out: 0.03, ..HumanProfile::default() };
        let n = 10_000;
        let hits = (0..n).filter(|_| plan_decision(&p, DecisionKind::Dash, Duration::from_secs(5), Some(8_000), &mut r) == Timing::SitOut).count();
        let f = hits as f64 / f64::from(n);
        assert!((f - 0.03).abs() <= 0.01, "{f}");
    }

    #[test]
    fn same_seed_same_plan() {
        let p = HumanProfile::default();
        let plans = |seed| {
            let mut r = rng(seed);
            (0..50).map(|_| plan_decision(&p, DecisionKind::Auction, Duration::from_secs(10), Some(15_000), &mut r)).collect::<Vec<_>>()
        };
        assert_eq!(plans(9), plans(9));
        assert_ne!(plans(9), plans(10));
    }

    #[test]
    fn drops_follow_the_profile() {
        let mut r = rng(5);
        let p = HumanProfile { drop: 0.5, long_drop: 0.5, ..HumanProfile::default() };
        let (mut short, mut long) = (0, 0);
        for _ in 0..2_000 {
            match plan_drop(&p, &mut r) {
                DropPlan::None => {}
                DropPlan::Short(d) => {
                    short += 1;
                    assert!((1..=8).contains(&d.as_secs()));
                }
                DropPlan::Long(d) => {
                    long += 1;
                    assert!(d >= Duration::from_secs(65) && d <= Duration::from_secs(80));
                }
            }
        }
        assert!(short > 300 && long > 300, "{short} {long}");
        let none = HumanProfile { drop: 0.0, ..HumanProfile::default() };
        assert_eq!(plan_drop(&none, &mut r), DropPlan::None);
    }

    #[test]
    fn leave_round_is_in_range_and_off_by_default() {
        let mut r = rng(6);
        assert_eq!(plan_leave(&HumanProfile::default(), &mut r), None);
        let always = HumanProfile { leave: 1.0, ..HumanProfile::default() };
        for _ in 0..200 {
            assert!(plan_leave(&always, &mut r).is_some_and(|x| (2..=17).contains(&x)));
        }
    }

    #[test]
    fn phrase_gate_spaces_phrases_and_uses_only_d22_ids() {
        let mut r = rng(7);
        let mut gate = PhraseGate::default();
        let t0 = Instant::now();
        let mut last: Option<Instant> = None;
        let mut sent = 0;
        for i in 0..20_000u64 {
            let now = t0 + Duration::from_millis(i * 100);
            let trig = [Trigger::Seated, Trigger::TrickLostToOther, Trigger::MissedDeadline, Trigger::GameOver][(i % 4) as usize];
            if let Some(id) = gate.pick(trig, now, &mut r) {
                assert!(PHRASE_IDS.contains(&id), "{id}");
                if let Some(l) = last {
                    assert!(now - l >= PHRASE_GAP);
                }
                last = Some(now);
                sent += 1;
            }
        }
        assert!(sent > 10);
    }

    fn play_view(hand: usize, legal: Vec<Action>) -> PlayerView {
        let game = game_core::Game::new(game_core::GameConfig::default(), [1u8; 32]);
        let mut v = game.view(Seat::new(0).expect("seat"));
        v.round = 3;
        v.phase = Phase::Playing { turn: Seat::new(0).expect("seat") };
        v.hand = game_core::deal([7u8; 32])[0].iter().copied().take(hand).collect();
        v.legal_actions = legal;
        v
    }

    #[test]
    fn decision_key_changes_after_a_trick_is_won_and_a_new_lead_is_due() {
        let c = |i: usize| Action::Play { card: game_core::deal([7u8; 32])[0][i] };
        let before = play_view(5, vec![c(0), c(1)]);
        assert_eq!(decision_kind(&before), Some(DecisionKind::Play { forced: false }));
        let k1 = decision_key(&before).expect("my turn");
        // Our card was played and the trick won by us: same round and phase, new lead, fewer cards.
        let after = play_view(4, vec![c(1)]);
        let k2 = decision_key(&after).expect("my turn again");
        assert_ne!(k1, k2);
        assert_eq!(decision_kind(&after), Some(DecisionKind::Play { forced: true }));
        // Not my turn: no key at all.
        assert_eq!(decision_key(&play_view(4, vec![])), None);
        // Identical view, identical key.
        assert_eq!(decision_key(&before), decision_key(&play_view(5, vec![c(0), c(1)])));
    }
}
