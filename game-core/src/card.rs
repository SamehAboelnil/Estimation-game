use serde::{Deserialize, Serialize};
use std::fmt;

/// The four suits.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Suit {
    Spades,
    Hearts,
    Diamonds,
    Clubs,
}

impl Suit {
    /// Bidding strength: lower value = stronger suit in the auction.
    /// No Trump (Open ☀️) has strength 0 but is represented externally as `None`.
    /// Spades = 1 > Hearts = 2 > Diamonds = 3 > Clubs = 4.
    pub fn bidding_strength(self) -> u8 {
        match self {
            Suit::Spades => 1,
            Suit::Hearts => 2,
            Suit::Diamonds => 3,
            Suit::Clubs => 4,
        }
    }

    /// Display order for hand sorting: Hearts(0) → Spades(1) → Diamonds(2) → Clubs(3).
    /// Produces alternating red/black/red/black colour pattern.
    pub fn display_order(self) -> u8 {
        match self {
            Suit::Hearts   => 0,
            Suit::Spades   => 1,
            Suit::Diamonds => 2,
            Suit::Clubs    => 3,
        }
    }
}

/// Card ranks ordered Two (lowest) to Ace (highest).
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash, PartialOrd, Ord)]
pub enum Rank {
    Two,
    Three,
    Four,
    Five,
    Six,
    Seven,
    Eight,
    Nine,
    Ten,
    Jack,
    Queen,
    King,
    Ace,
}

/// A single playing card.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Card {
    pub suit: Suit,
    pub rank: Rank,
}

impl Card {
    pub fn new(suit: Suit, rank: Rank) -> Self {
        Self { suit, rank }
    }

    /// Returns true if this card is trump for the given trump suit.
    /// `trump: None` means a no-trump round — no card is trump.
    pub fn is_trump_for(&self, trump: Option<Suit>) -> bool {
        trump == Some(self.suit)
    }
}

impl fmt::Display for Card {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        let rank = match self.rank {
            Rank::Two => "2",
            Rank::Three => "3",
            Rank::Four => "4",
            Rank::Five => "5",
            Rank::Six => "6",
            Rank::Seven => "7",
            Rank::Eight => "8",
            Rank::Nine => "9",
            Rank::Ten => "10",
            Rank::Jack => "J",
            Rank::Queen => "Q",
            Rank::King => "K",
            Rank::Ace => "A",
        };
        let suit = match self.suit {
            Suit::Spades => "♠",
            Suit::Hearts => "♥",
            Suit::Diamonds => "♦",
            Suit::Clubs => "♣",
        };
        write!(f, "{}{}", rank, suit)
    }
}

/// Sorts a hand in place: suits ♠ ♥ ♣ ♦, each Ace down to Two.
pub fn sort_hand(hand: &mut [Card]) {
    fn suit_key(s: Suit) -> u8 {
        match s {
            Suit::Spades => 0,
            Suit::Hearts => 1,
            Suit::Clubs => 2,
            Suit::Diamonds => 3,
        }
    }
    hand.sort_by(|a, b| {
        suit_key(a.suit)
            .cmp(&suit_key(b.suit))
            .then(b.rank.cmp(&a.rank))
    });
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn sort_hand_order() {
        let mut h = vec![
            Card::new(Suit::Diamonds, Rank::Ace),
            Card::new(Suit::Clubs, Rank::Two),
            Card::new(Suit::Hearts, Rank::Five),
            Card::new(Suit::Spades, Rank::Two),
            Card::new(Suit::Spades, Rank::Ace),
            Card::new(Suit::Clubs, Rank::King),
        ];
        sort_hand(&mut h);
        let s: Vec<String> = h.iter().map(|c| c.to_string()).collect();
        assert_eq!(s, ["A♠", "2♠", "5♥", "K♣", "2♣", "A♦"]);
    }

    #[test]
    fn rank_ordering() {
        assert!(Rank::Two < Rank::Three);
        assert!(Rank::King < Rank::Ace);
        assert!(Rank::Ten > Rank::Nine);
    }

    #[test]
    fn display_ace_of_spades() {
        assert_eq!(Card::new(Suit::Spades, Rank::Ace).to_string(), "A♠");
    }

    #[test]
    fn display_ten_of_hearts() {
        assert_eq!(Card::new(Suit::Hearts, Rank::Ten).to_string(), "10♥");
    }

    #[test]
    fn is_trump_for_configurable_suit() {
        assert!(Card::new(Suit::Spades, Rank::Two).is_trump_for(Some(Suit::Spades)));
        assert!(!Card::new(Suit::Hearts, Rank::Ace).is_trump_for(Some(Suit::Spades)));
        assert!(!Card::new(Suit::Spades, Rank::Two).is_trump_for(None)); // no-trump round
        assert!(Card::new(Suit::Hearts, Rank::Ace).is_trump_for(Some(Suit::Hearts)));
    }

    #[test]
    fn suit_bidding_strength_ordering() {
        assert!(Suit::Spades.bidding_strength() < Suit::Hearts.bidding_strength());
        assert!(Suit::Hearts.bidding_strength() < Suit::Diamonds.bidding_strength());
        assert!(Suit::Diamonds.bidding_strength() < Suit::Clubs.bidding_strength());
    }
}
