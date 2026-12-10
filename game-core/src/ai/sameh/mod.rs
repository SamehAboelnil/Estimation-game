//! SamehTheBot (D45, AD51, AD52): his own policy behind one pure signature.
//!
//! `decide` is a pure function of a [`PlayerView`], the round's public action log and [`Params`]:
//! no I/O, no threads, no clock, no environment. With `budget > 0` it runs the sampled-rollout
//! search of [`search`] (policy [`POLICY`]); with `budget <= 0` it plays the fixed playbook.
use crate::action::Action;
use crate::phase::Phase;
use crate::types::Seat;
use crate::view::PlayerView;
use rand_chacha::rand_core::SeedableRng;
use rand_chacha::ChaCha20Rng;

pub mod fmt;
pub mod playbook;
pub mod policy;
pub mod search;

pub use policy::{llm_choice, llm_prompt, near_ties, Decider, LLM_SYSTEM};

/// The name shown for this bot everywhere.
pub const NAME: &str = "SamehTheBot";

/// Policy version stored in his history records.
pub const POLICY: &str = "search-v2";

/// The current round's public actions, in order (see `Game::round_actions`).
pub type RoundLog = [(Seat, Action)];

/// Tunable numbers. Defaults are the values measured on tuning deals 1000-1199
/// (`scripts/sameh-the-bot/tuning/TUNING.md`); hosts may override them for tuning runs only.
#[derive(Clone, Debug)]
pub struct Params {
    /// Sampled worlds per card-play decision at budget 1.
    pub samples_play: usize,
    /// Sampled worlds per dash / auction / confirm / estimate decision at budget 1.
    pub samples_bid: usize,
    /// A non-default option must beat the playbook option by more than this many points.
    pub switch_margin: f64,
    /// Options within this many points of the chosen one may be shown to a language model.
    pub llm_margin: f64,
    /// Most distinct card candidates evaluated per play decision.
    pub max_cands: usize,
    /// Extra value of winning the game, added in the last round only (points).
    pub win_bonus: f64,
    /// Metropolis steps that pull sampled hands toward ones that explain the opponents'
    /// public bids (they are Expert bots); bidding decisions.
    pub infer_bid: usize,
    /// Same, for card play.
    pub infer_play: usize,
    /// Work budget: multiplies both sample counts (1.0 = full, 0.25 = a quarter of the worlds).
    /// `0` or less means playbook only.
    pub budget: f64,
}

impl Default for Params {
    fn default() -> Self {
        Params {
            samples_play: 48,
            samples_bid: 64,
            switch_margin: 2.0,
            llm_margin: 3.0,
            max_cands: 6,
            win_bonus: 0.0,
            infer_bid: 30,
            infer_play: 10,
            budget: 1.0,
        }
    }
}

impl Params {
    /// Playbook only (budget 0).
    pub fn playbook() -> Self {
        Params { budget: 0.0, ..Params::default() }
    }

    /// Default tuning with the given search budget (`0.0` = playbook only).
    pub fn with_budget(budget: f64) -> Self {
        Params { budget, ..Params::default() }
    }
}

/// An action with its estimated value.
#[derive(Clone, Copy, Debug)]
pub struct Scored {
    /// The action.
    pub action: Action,
    /// Mean value over the sampled worlds (points; round 18 may add the win bonus).
    pub ev: f64,
}

/// A decision with the evidence behind it.
#[derive(Clone, Debug)]
pub struct Move {
    /// The chosen action.
    pub action: Action,
    /// Evaluated options, best first (empty for forced and playbook moves).
    pub options: Vec<Scored>,
    /// Who chose it.
    pub decider: Decider,
    /// Worlds evaluated (0 when nothing was sampled).
    pub worlds: usize,
}

fn scaled(n: usize, budget: f64) -> usize {
    ((n as f64 * budget).round() as usize).max(2)
}

fn playbook_move(view: &PlayerView, decider: Decider) -> Option<Move> {
    let action = playbook::playbook_action(view)
        .or_else(|| {
            let mut rng = ChaCha20Rng::from_seed([0x5a; 32]);
            super::decide(view, &mut rng)
        })
        .or_else(|| view.legal_actions.first().copied())?;
    Some(Move { action, options: Vec::new(), decider, worlds: 0 })
}

/// His move for `view`. `None` iff `view.legal_actions` is empty; otherwise `Move.action` is one
/// of them. Deterministic: same inputs, same move. `log` is the current round's public actions
/// (`Game::round_actions`).
pub fn decide(view: &PlayerView, log: &RoundLog, params: &Params) -> Option<Move> {
    if view.legal_actions.is_empty() {
        return None;
    }
    if params.budget <= 0.0 {
        return playbook_move(view, Decider::Playbook);
    }
    if view.legal_actions.len() == 1 {
        return playbook_move(view, Decider::Forced);
    }
    let Some(default) = playbook::playbook_action(view) else {
        return playbook_move(view, Decider::Fallback);
    };
    let playing = matches!(view.phase, Phase::Playing { .. });
    let (cands, samples, infer) = if playing {
        (
            search::play_candidates(view, default, params.max_cands),
            scaled(params.samples_play, params.budget),
            params.infer_play,
        )
    } else {
        (search::bid_candidates(view, default), scaled(params.samples_bid, params.budget), params.infer_bid)
    };
    if cands.len() <= 1 {
        let action = cands.first().copied().unwrap_or(default);
        return Some(Move { action, options: Vec::new(), decider: Decider::Forced, worlds: 0 });
    }
    Some(match search::search_choose(view, log, default, &cands, samples, infer, params) {
        Some(r) => Move { action: r.base, options: r.options, decider: Decider::Search, worlds: r.worlds },
        None => Move { action: default, options: Vec::new(), decider: Decider::Fallback, worlds: 0 },
    })
}
