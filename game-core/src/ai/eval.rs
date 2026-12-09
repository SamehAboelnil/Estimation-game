//! Hand evaluation, ported from `legacy::ai::evaluate_hand`.
use crate::card::{Card, Rank, Suit};
use crate::types::Trump;

const SUITS: [Suit; 4] = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs];
const TRUMPS: [Trump; 5] = [Trump::NoTrump, Trump::Spades, Trump::Hearts, Trump::Diamonds, Trump::Clubs];

/// Summary of a hand's strength for a given trump.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct HandEval {
    /// Estimated number of tricks this hand can win.
    pub trick_potential: u8,
    /// Count of A, K, Q held in the trump suit.
    pub high_trumps: u8,
    /// Non-trump suits in which the hand has no cards.
    pub void_suits: Vec<Suit>,
    /// Suits in which the hand has exactly one card.
    pub singleton_suits: Vec<Suit>,
}

fn count(hand: &[Card], suit: Suit) -> usize {
    hand.iter().filter(|c| c.suit == suit).count()
}

/// Port of `legacy::ai::evaluate_hand`; `trump = None` means No Trump.
pub fn evaluate_hand(hand: &[Card], trump: Option<Suit>) -> HandEval {
    let mut potential: u8 = 0;
    let mut high_trumps: u8 = 0;
    let mut void_suits = Vec::new();
    let mut singleton_suits = Vec::new();
    for suit in SUITS {
        let n = count(hand, suit);
        match n {
            0 if trump != Some(suit) => void_suits.push(suit),
            1 => singleton_suits.push(suit),
            _ => {}
        }
        if n == 0 {
            continue;
        }
        let has = |r: Rank| hand.iter().any(|c| c.suit == suit && c.rank == r);
        let (ace, king, queen) = (has(Rank::Ace), has(Rank::King), has(Rank::Queen));
        if ace {
            potential += 1;
        }
        if king && (ace || n >= 3) {
            potential += 1;
        }
        if trump == Some(suit) {
            high_trumps += u8::from(ace) + u8::from(king) + u8::from(queen);
        }
    }
    if let Some(t) = trump {
        let trumps = count(hand, t);
        potential = potential.saturating_add(u8::try_from(void_suits.len().min(trumps)).unwrap_or(0));
    }
    HandEval { trick_potential: potential.min(13), high_trumps, void_suits, singleton_suits }
}

/// Best trump to name for this hand: max (potential, Trump strength) over all five `Trump`s.
pub fn best_trump(hand: &[Card]) -> (Trump, u8) {
    TRUMPS
        .into_iter()
        .map(|t| (evaluate_hand(hand, t.suit()).trick_potential, t))
        .max()
        .map_or((Trump::NoTrump, 0), |(p, t)| (t, p))
}

/// Dash-viable before trump is known: no Ace, no King, longest suit <= 4.
pub fn dash_viable(hand: &[Card]) -> bool {
    !hand.iter().any(|c| matches!(c.rank, Rank::Ace | Rank::King))
        && SUITS.into_iter().all(|s| count(hand, s) <= 4)
}
