//! Text forms of cards, trumps and actions, shared by the policy, the LLM prompts and the history.
use crate::{Action, Card, Phase, Rank, Suit, Trump};

/// Two-character card, e.g. `TH` for the ten of hearts.
pub fn card_s(c: Card) -> String {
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
    format!("{rank}{}", suit_letter(c.suit))
}

/// One-letter suit.
pub fn suit_letter(s: Suit) -> &'static str {
    match s {
        Suit::Spades => "S",
        Suit::Hearts => "H",
        Suit::Diamonds => "D",
        Suit::Clubs => "C",
    }
}

/// Space-separated cards.
pub fn hand_str(hand: &[Card]) -> String {
    hand.iter().map(|c| card_s(*c)).collect::<Vec<_>>().join(" ")
}

/// Full trump name.
pub fn trump_name(t: Trump) -> &'static str {
    match t {
        Trump::NoTrump => "NoTrump",
        Trump::Spades => "Spades",
        Trump::Hearts => "Hearts",
        Trump::Diamonds => "Diamonds",
        Trump::Clubs => "Clubs",
    }
}

/// Short lowercase phase label used in history records.
pub fn phase_name(p: Phase) -> &'static str {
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

/// Action as one upper-case line, e.g. `CALL 5 Hearts`, `PLAY 3H`.
pub fn fmt_action(a: Action) -> String {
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

#[cfg(test)]
mod tests {
    use super::*;
    use crate::Call;

    #[test]
    fn action_lines() {
        assert_eq!(fmt_action(Action::Call { call: Call { num: 5, trump: Trump::Hearts } }), "CALL 5 Hearts");
        assert_eq!(fmt_action(Action::Play { card: Card::new(Suit::Hearts, Rank::Ten) }), "PLAY TH");
        assert_eq!(fmt_action(Action::Estimate { num: 3, super_trump: None }), "ESTIMATE 3");
    }
}
