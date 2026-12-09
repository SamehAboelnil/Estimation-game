//! Seeded, deterministic dealing (ChaCha20). Pinned so replays stay stable (AD15).
use crate::card::{sort_hand, Card};
use crate::deck::Deck;
use rand::SeedableRng;
use rand_chacha::ChaCha20Rng;

/// Deals four sorted 13-card hands from a seeded shuffle of a fresh deck.
pub fn deal(seed: [u8; 32]) -> [Vec<Card>; 4] {
    let mut rng = ChaCha20Rng::from_seed(seed);
    let mut deck = Deck::new();
    deck.shuffle(&mut rng);
    let mut hands = deck.deal(4, 13);
    for h in &mut hands {
        sort_hand(h);
    }
    let mut it = hands.into_iter();
    let mut next = || it.next().unwrap_or_default();
    [next(), next(), next(), next()]
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::collections::HashSet;

    #[test]
    fn deal_is_52_unique_and_13_each() {
        let hands = deal([1; 32]);
        assert!(hands.iter().all(|h| h.len() == 13));
        let all: HashSet<Card> = hands.iter().flatten().copied().collect();
        assert_eq!(all.len(), 52);
    }

    #[test]
    fn deal_is_deterministic_and_seed_sensitive() {
        assert_eq!(deal([7; 32]), deal([7; 32]));
        assert_ne!(deal([7; 32]), deal([8; 32]));
    }

    #[test]
    fn deal_hands_are_sorted() {
        for h in deal([3; 32]) {
            let mut s = h.clone();
            sort_hand(&mut s);
            assert_eq!(h, s);
        }
    }

    #[test]
    fn deal_snapshot_seed7() {
        // Guards against rand/rand_chacha upgrades changing deals (AD15).
        let hands = deal([7; 32]);
        let s: Vec<String> = hands[0].iter().map(|c| c.to_string()).collect();
        assert_eq!(s.join(" "), "A♠ 6♠ K♥ Q♥ 6♥ 3♥ J♣ 7♣ 5♣ 4♣ K♦ J♦ 8♦");
    }
}
