use crate::card::{Card, Suit};
use serde::{Deserialize, Serialize};

/// One trick: cards played by each player in turn order.
#[derive(Serialize, Deserialize, Clone, Debug, Default)]
pub struct Trick {
    /// (player_index, card) in play order.
    pub cards_played: Vec<(usize, Card)>,
    pub led_suit: Option<Suit>,
}

impl Trick {
    pub fn new() -> Self {
        Self::default()
    }

    /// Records a card played by `player`.
    pub fn play_card(&mut self, player: usize, card: Card) {
        if self.led_suit.is_none() {
            self.led_suit = Some(card.suit);
        }
        self.cards_played.push((player, card));
    }

    /// Returns the player index who won this trick.
    ///
    /// `trump` is the trump suit for this round (`None` = no-trump / Open ☀️).
    /// Trump beats all non-trump cards; highest trump wins if multiple trump played.
    /// Without trump, highest card of the led suit wins.
    pub fn winner(&self, trump: Option<Suit>) -> Option<usize> {
        let led = self.led_suit?;
        self.cards_played
            .iter()
            .max_by(|(_, a), (_, b)| {
                let a_trump = trump == Some(a.suit);
                let b_trump = trump == Some(b.suit);
                match (a_trump, b_trump) {
                    (true, false) => std::cmp::Ordering::Greater,
                    (false, true) => std::cmp::Ordering::Less,
                    (true, true) => a.rank.cmp(&b.rank),
                    (false, false) => {
                        let a_led = a.suit == led;
                        let b_led = b.suit == led;
                        match (a_led, b_led) {
                            (true, false) => std::cmp::Ordering::Greater,
                            (false, true) => std::cmp::Ordering::Less,
                            _ => a.rank.cmp(&b.rank),
                        }
                    }
                }
            })
            .map(|(player, _)| *player)
    }

    /// Returns true if `card` is a legal play given the current trick and the player's hand.
    ///
    /// Must follow led suit if the player has any card of that suit.
    pub fn is_legal_play(&self, card: Card, hand: &[Card]) -> bool {
        if let Some(led) = self.led_suit {
            let has_led = hand.iter().any(|c| c.suit == led);
            if has_led && card.suit != led {
                return false;
            }
        }
        // Card must be in the hand
        hand.contains(&card)
    }

    pub fn is_complete(&self, num_players: usize) -> bool {
        self.cards_played.len() == num_players
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::card::{Rank, Suit};

    fn card(suit: Suit, rank: Rank) -> Card {
        Card::new(suit, rank)
    }

    #[test]
    fn spade_beats_ace_of_led_suit() {
        let mut trick = Trick::new();
        trick.play_card(0, card(Suit::Hearts, Rank::Ace));
        trick.play_card(1, card(Suit::Spades, Rank::Two)); // trump
        trick.play_card(2, card(Suit::Hearts, Rank::King));
        trick.play_card(3, card(Suit::Hearts, Rank::Queen));
        assert_eq!(trick.winner(Some(Suit::Spades)), Some(1));
    }

    #[test]
    fn highest_of_led_suit_wins_without_trump() {
        let mut trick = Trick::new();
        trick.play_card(0, card(Suit::Clubs, Rank::Five));
        trick.play_card(1, card(Suit::Clubs, Rank::Ace));
        trick.play_card(2, card(Suit::Diamonds, Rank::Ace)); // off-suit, can't win
        trick.play_card(3, card(Suit::Clubs, Rank::King));
        // trump=None (no-trump round) or trump=Hearts (no Hearts played) — same result
        assert_eq!(trick.winner(None), Some(1));
    }

    #[test]
    fn highest_trump_wins() {
        let mut trick = Trick::new();
        trick.play_card(0, card(Suit::Hearts, Rank::Ace));
        trick.play_card(1, card(Suit::Spades, Rank::Three));
        trick.play_card(2, card(Suit::Spades, Rank::King));
        trick.play_card(3, card(Suit::Hearts, Rank::Two));
        assert_eq!(trick.winner(Some(Suit::Spades)), Some(2));
    }

    #[test]
    fn hearts_trump_beats_spades() {
        let mut trick = Trick::new();
        trick.play_card(0, card(Suit::Clubs, Rank::Ace));
        trick.play_card(1, card(Suit::Spades, Rank::Ace));
        trick.play_card(2, card(Suit::Hearts, Rank::Two)); // Hearts are trump
        trick.play_card(3, card(Suit::Clubs, Rank::King));
        assert_eq!(trick.winner(Some(Suit::Hearts)), Some(2));
    }

    #[test]
    fn no_trump_highest_led_suit_wins() {
        let mut trick = Trick::new();
        trick.play_card(0, card(Suit::Hearts, Rank::Ace));
        trick.play_card(1, card(Suit::Spades, Rank::Two)); // Spades are NOT trump
        trick.play_card(2, card(Suit::Hearts, Rank::King));
        trick.play_card(3, card(Suit::Hearts, Rank::Queen));
        // No trump round: Spades off-suit can't win; Hearts Ace wins
        assert_eq!(trick.winner(None), Some(0));
    }

    #[test]
    fn must_follow_suit_when_held() {
        let trick = {
            let mut t = Trick::new();
            t.play_card(0, card(Suit::Hearts, Rank::Five));
            t
        };
        let hand = vec![
            card(Suit::Hearts, Rank::Ace),
            card(Suit::Spades, Rank::King),
        ];
        // Has Hearts — must follow
        assert!(!trick.is_legal_play(card(Suit::Spades, Rank::King), &hand));
        assert!(trick.is_legal_play(card(Suit::Hearts, Rank::Ace), &hand));
    }

    #[test]
    fn can_play_any_card_when_void_in_led_suit() {
        let trick = {
            let mut t = Trick::new();
            t.play_card(0, card(Suit::Hearts, Rank::Five));
            t
        };
        let hand = vec![
            card(Suit::Spades, Rank::King),
            card(Suit::Clubs, Rank::Two),
        ];
        // No Hearts — can play anything
        assert!(trick.is_legal_play(card(Suit::Spades, Rank::King), &hand));
        assert!(trick.is_legal_play(card(Suit::Clubs, Rank::Two), &hand));
    }

    #[test]
    fn first_play_has_no_constraint() {
        let trick = Trick::new();
        let hand = vec![card(Suit::Spades, Rank::Two)];
        assert!(trick.is_legal_play(card(Suit::Spades, Rank::Two), &hand));
    }
}
