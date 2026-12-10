//! Who decided, the near-tie set offered to a language model, and the model's prompt and reply
//! parser. All pure: the host owns any HTTP.
use super::{Move, Scored};
use crate::{Phase, PlayerView};

/// Who produced the move.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Decider {
    /// One legal action, or all candidates equivalent.
    Forced,
    /// Chosen by the sampled-rollout search.
    Search,
    /// Search could not build a world; playbook move used.
    Fallback,
    /// The LLM picked among near-tied search options.
    Llm,
    /// Fixed playbook (policy `playbook-v1`).
    Playbook,
}

impl Decider {
    /// Label stored in the history files.
    pub fn label(self) -> &'static str {
        match self {
            Decider::Forced => "forced",
            Decider::Search => "search",
            Decider::Fallback => "fallback",
            Decider::Llm => "llm",
            Decider::Playbook => "playbook",
        }
    }
}

/// Options within `margin` points of the chosen action, best first, at most three.
/// The caller (LLM module) may pick among them; fewer than two means nothing to decide.
pub fn near_ties(m: &Move, margin: f64) -> Vec<Scored> {
    let Some(base) = m.options.iter().find(|o| o.action == m.action) else { return vec![] };
    let mut v: Vec<Scored> = m.options.iter().copied().filter(|o| base.ev - o.ev <= margin).collect();
    v.truncate(3);
    if !v.iter().any(|o| o.action == m.action) {
        v.insert(0, *base);
        v.truncate(3);
    }
    v
}

/// System text for the tie-break model (pure data; the host sends it).
pub const LLM_SYSTEM: &str = "You are SamehTheBot playing the card game Estimation against three bots. \
Scoring: a seat scores only if the tricks it wins equal the number it promised; misses lose points \
equal to the miss. A sampled-rollout search has already rated the options below by expected points \
and found them nearly tied. Pick the option you judge best. Reply with one letter only.";

/// User prompt listing the near-tied options as A), B), C). Pure.
pub fn llm_prompt(view: &PlayerView, options: &[Scored]) -> String {
    use super::fmt::{card_s, fmt_action, hand_str, phase_name, trump_name};
    let me = &view.seats[view.seat.index()];
    let trump = view.trump.or(view.preset_trump).map_or("not set".to_string(), |t| trump_name(t).to_string());
    let mut s = format!(
        "Round {}/{}. Trump: {trump}. Phase: {}. Your hand: {}.\nYou promised {} and have won {}. Your score {}.\n",
        view.round,
        view.total_rounds,
        phase_name(view.phase),
        hand_str(&view.hand),
        me.estimate.map_or("nothing yet".to_string(), |e| e.to_string()),
        me.tricks,
        me.score,
    );
    if matches!(view.phase, Phase::Playing { .. }) && !view.current_trick.is_empty() {
        let t: Vec<String> =
            view.current_trick.iter().map(|p| format!("seat {} {}", p.seat.index(), card_s(p.card))).collect();
        s.push_str(&format!("On the table: {}.\n", t.join(", ")));
    }
    s.push_str("Options (expected round points from search):\n");
    for (i, o) in options.iter().enumerate() {
        s.push_str(&format!("{}) {}  ({:+.1})\n", (b'A' + i as u8) as char, fmt_action(o.action), o.ev));
    }
    s.push_str("Answer with one letter.");
    s
}

/// Index of the option the reply names, or `None` if the reply is not a clear single letter. Pure.
pub fn llm_choice(text: &str, n: usize) -> Option<usize> {
    let t = text.trim();
    let first = t.chars().find(|c| c.is_ascii_alphabetic())?.to_ascii_uppercase();
    let idx = (first as u8 - b'A') as usize;
    let up = t.to_uppercase();
    let standalone = t.chars().filter(|c| c.is_ascii_alphabetic()).count() == 1
        || up.starts_with(&format!("{first})"))
        || up.starts_with(&format!("{first}."));
    (idx < n && standalone).then_some(idx)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn letters_parse() {
        assert_eq!(llm_choice("B", 3), Some(1));
        assert_eq!(llm_choice(" a\n", 2), Some(0));
        assert_eq!(llm_choice("C) PLAY 3H", 3), Some(2));
        assert_eq!(llm_choice("D", 3), None);
        assert_eq!(llm_choice("Option", 3), None);
        assert_eq!(llm_choice("", 3), None);
    }
}
