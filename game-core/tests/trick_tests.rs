use game_core::card::{Card, Rank, Suit};
use game_core::trick::Trick;

fn c(suit: Suit, rank: Rank) -> Card {
    Card::new(suit, rank)
}

// ── Trump wins ────────────────────────────────────────────────────────────

#[test]
fn spade_beats_ace_of_led_suit() {
    let mut trick = Trick::new();
    trick.play_card(0, c(Suit::Hearts, Rank::Ace));
    trick.play_card(1, c(Suit::Spades, Rank::Two)); // trump
    trick.play_card(2, c(Suit::Hearts, Rank::King));
    trick.play_card(3, c(Suit::Hearts, Rank::Queen));
    assert_eq!(trick.winner(Some(Suit::Spades)), Some(1));
}

#[test]
fn highest_trump_wins() {
    let mut trick = Trick::new();
    trick.play_card(0, c(Suit::Hearts, Rank::Ace));
    trick.play_card(1, c(Suit::Spades, Rank::Three));
    trick.play_card(2, c(Suit::Spades, Rank::King));
    trick.play_card(3, c(Suit::Hearts, Rank::Two));
    assert_eq!(trick.winner(Some(Suit::Spades)), Some(2));
}

#[test]
fn hearts_trump_beats_spade_ace() {
    let mut trick = Trick::new();
    trick.play_card(0, c(Suit::Clubs, Rank::Ace)); // led suit
    trick.play_card(1, c(Suit::Spades, Rank::Ace));
    trick.play_card(2, c(Suit::Hearts, Rank::Two)); // Hearts are trump
    trick.play_card(3, c(Suit::Clubs, Rank::King));
    assert_eq!(trick.winner(Some(Suit::Hearts)), Some(2));
}

// ── No-trump round ────────────────────────────────────────────────────────

#[test]
fn highest_led_suit_wins_no_trump() {
    let mut trick = Trick::new();
    trick.play_card(0, c(Suit::Clubs, Rank::Five));
    trick.play_card(1, c(Suit::Clubs, Rank::Ace));
    trick.play_card(2, c(Suit::Diamonds, Rank::Ace)); // off-suit, cannot win
    trick.play_card(3, c(Suit::Clubs, Rank::King));
    assert_eq!(trick.winner(None), Some(1));
}

#[test]
fn spade_does_not_trump_in_no_trump_round() {
    let mut trick = Trick::new();
    trick.play_card(0, c(Suit::Hearts, Rank::Ace));
    trick.play_card(1, c(Suit::Spades, Rank::Two)); // Spades NOT trump
    trick.play_card(2, c(Suit::Hearts, Rank::King));
    trick.play_card(3, c(Suit::Hearts, Rank::Queen));
    // No trump: Spades off-suit cannot win; Hearts Ace wins
    assert_eq!(trick.winner(None), Some(0));
}

// ── Follow-suit enforcement ───────────────────────────────────────────────

#[test]
fn follow_suit_enforced() {
    let mut trick = Trick::new();
    trick.play_card(0, c(Suit::Hearts, Rank::Five));

    let hand = vec![c(Suit::Hearts, Rank::Ace), c(Suit::Spades, Rank::King)];
    assert!(!trick.is_legal_play(c(Suit::Spades, Rank::King), &hand));
    assert!(trick.is_legal_play(c(Suit::Hearts, Rank::Ace), &hand));
}

#[test]
fn void_in_led_suit_may_play_any() {
    let mut trick = Trick::new();
    trick.play_card(0, c(Suit::Hearts, Rank::Five));

    let hand = vec![c(Suit::Spades, Rank::King), c(Suit::Clubs, Rank::Two)];
    assert!(trick.is_legal_play(c(Suit::Spades, Rank::King), &hand));
    assert!(trick.is_legal_play(c(Suit::Clubs, Rank::Two), &hand));
}
