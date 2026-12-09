use crate::card::{Card, Rank, Suit};
use rand::seq::SliceRandom;
use rand::Rng;
use serde::{Deserialize, Serialize};

/// A standard 52-card deck.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Deck {
    cards: Vec<Card>,
}

impl Deck {
    /// Creates a new, ordered 52-card deck.
    pub fn new() -> Self {
        let suits = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs];
        let ranks = [
            Rank::Two,
            Rank::Three,
            Rank::Four,
            Rank::Five,
            Rank::Six,
            Rank::Seven,
            Rank::Eight,
            Rank::Nine,
            Rank::Ten,
            Rank::Jack,
            Rank::Queen,
            Rank::King,
            Rank::Ace,
        ];
        let cards = suits
            .iter()
            .flat_map(|&s| ranks.iter().map(move |&r| Card::new(s, r)))
            .collect();
        Self { cards }
    }

    /// Shuffles the deck in place (Fisher-Yates via rand).
    pub fn shuffle<R: Rng>(&mut self, rng: &mut R) {
        self.cards.shuffle(rng);
    }

    /// Deals `cards_per_player` cards to each of `num_players` players.
    /// Returns a Vec of hands indexed by player, each sorted by suit display order (♠ ♥ ♣ ♦), then ascending rank (2→A).
    pub fn deal(&mut self, num_players: usize, cards_per_player: usize) -> Vec<Vec<Card>> {
        let mut hands = vec![Vec::new(); num_players];
        for i in 0..(num_players * cards_per_player) {
            if let Some(card) = self.cards.pop() {
                hands[i % num_players].push(card);
            }
        }
        for hand in &mut hands {
            hand.sort_by_key(|c| (c.suit.display_order(), c.rank));
        }
        hands
    }

    /// Number of cards left in the deck.
    pub fn remaining(&self) -> usize {
        self.cards.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use rand::SeedableRng;
    use std::collections::HashSet;

    #[test]
    fn new_deck_has_52_unique_cards() {
        let deck = Deck::new();
        assert_eq!(deck.cards.len(), 52);
        let unique: HashSet<Card> = deck.cards.iter().copied().collect();
        assert_eq!(unique.len(), 52);
    }

    #[test]
    fn deal_returns_correct_counts() {
        let mut deck = Deck::new();
        let hands = deck.deal(4, 13);
        assert_eq!(hands.len(), 4);
        for hand in &hands {
            assert_eq!(hand.len(), 13);
        }
    }

    #[test]
    fn deal_all_cards_are_unique() {
        let mut deck = Deck::new();
        let hands = deck.deal(4, 13);
        let all_cards: HashSet<Card> = hands.iter().flat_map(|h| h.iter().copied()).collect();
        assert_eq!(all_cards.len(), 52);
    }

    #[test]
    fn shuffle_changes_order() {
        let ordered = Deck::new();
        let mut shuffled = Deck::new();
        shuffled.shuffle(&mut rand_chacha::ChaCha20Rng::seed_from_u64(1));
        // Very unlikely (1/52!) to be the same order
        assert_ne!(ordered.cards, shuffled.cards);
    }
}
