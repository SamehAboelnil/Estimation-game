use game_core::legacy::bid::{call_beats, Bid, BidState};
use game_core::card::Suit;

fn call(num: u8) -> Bid {
    Bid::Call { num, suit: Some(Suit::Spades) }
}

// ── Minimum call ─────────────────────────────────────────────────────────────

#[test]
fn minimum_call_is_4() {
    let state = BidState::new(4);
    assert!(!state.is_valid_bid(0, Bid::Call { num: 3, suit: Some(Suit::Spades) }));
    assert!(state.is_valid_bid(0, call(4)));
}

// ── Must beat current highest ─────────────────────────────────────────────

#[test]
fn call_must_beat_current_highest() {
    let mut state = BidState::new(4);
    state.place_bid(0, call(5));
    // Same num + same suit = not higher
    assert!(!state.is_valid_bid(1, call(5)));
    // Same num with stronger suit (NoTrump) beats 5♠
    assert!(state.is_valid_bid(1, Bid::Call { num: 5, suit: None }));
    // Higher num always wins
    assert!(state.is_valid_bid(1, call(6)));
}

// ── Total cannot equal 13 ─────────────────────────────────────────────────

#[test]
fn total_cannot_equal_13_last_bidder() {
    let mut state = BidState::new(4);
    state.place_bid(0, call(4));
    state.place_bid(1, Bid::Pass);
    state.place_bid(2, Bid::Pass);
    // 4 + 9 = 13 → rejected
    assert!(!state.is_valid_bid(3, call(9)));
    // 4 + 8 = 12 → valid; 4 + 10 = 14 → valid
    assert!(state.is_valid_bid(3, call(8)));
    assert!(state.is_valid_bid(3, call(10)));
}

// ── With bid ─────────────────────────────────────────────────────────────

#[test]
fn with_requires_previous_number_bid() {
    let mut state = BidState::new(4);
    assert!(!state.is_valid_bid(0, Bid::With));
    state.place_bid(0, call(5));
    assert!(state.is_valid_bid(1, Bid::With));
}

#[test]
fn with_resolves_to_highest_call_number() {
    let mut state = BidState::new(4);
    state.place_bid(0, call(6));
    state.place_bid(1, Bid::With);
    assert_eq!(state.effective_bid(1), 6);
}

// ── Dash ─────────────────────────────────────────────────────────────────

#[test]
fn dash_limited_to_two_per_round() {
    let mut state = BidState::new(4);
    assert!(state.is_valid_bid(0, Bid::Dash));
    state.place_bid(0, Bid::Dash);
    assert!(state.is_valid_bid(1, Bid::Dash));
    state.place_bid(1, Bid::Dash);
    assert!(!state.is_valid_bid(2, Bid::Dash));
}

// ── Pass ─────────────────────────────────────────────────────────────────

#[test]
fn pass_is_always_valid() {
    let state = BidState::new(4);
    assert!(state.is_valid_bid(0, Bid::Pass));
}

#[test]
fn player_cannot_bid_twice() {
    let mut state = BidState::new(4);
    state.place_bid(0, call(4));
    assert!(!state.is_valid_bid(0, call(5)));
}

// ── All bids placed ────────────────────────────────────────────────────────

#[test]
fn all_bids_placed_true_when_complete() {
    let mut state = BidState::new(4);
    state.place_bid(0, call(4));
    state.place_bid(1, call(5)); // must beat 4♠
    state.place_bid(2, Bid::Pass);
    state.place_bid(3, call(6)); // must beat 5♠; 4+5+6=15 ≠ 13 ✓
    assert!(state.all_bids_placed());
}

// ── Suit strength ─────────────────────────────────────────────────────────

#[test]
fn no_trump_strongest_suit() {
    // NoTrump beats Spades at same number
    assert!(call_beats(5, None, 5, Some(Suit::Spades)));
    // Spades beats Hearts
    assert!(call_beats(5, Some(Suit::Spades), 5, Some(Suit::Hearts)));
    // Hearts beats Diamonds
    assert!(call_beats(5, Some(Suit::Hearts), 5, Some(Suit::Diamonds)));
    // Diamonds beats Clubs
    assert!(call_beats(5, Some(Suit::Diamonds), 5, Some(Suit::Clubs)));
}

#[test]
fn higher_num_always_beats_regardless_of_suit() {
    // 6♣ beats 5☀️ because 6 > 5
    assert!(call_beats(6, Some(Suit::Clubs), 5, None));
}

// ── Quick-bidding mode ────────────────────────────────────────────────────

#[test]
fn quick_bidding_allows_low_calls_no_must_beat() {
    let mut state = BidState::new(4);
    state.quick_bidding = true;
    assert!(state.is_valid_bid(0, Bid::Call { num: 1, suit: Some(Suit::Hearts) }));
    assert!(state.is_valid_bid(0, Bid::Call { num: 3, suit: Some(Suit::Hearts) }));
    // Cannot Dash or With in quick bidding
    assert!(!state.is_valid_bid(0, Bid::Dash));
    assert!(!state.is_valid_bid(0, Bid::With));
}

#[test]
fn quick_bidding_total_still_cannot_equal_13() {
    let mut state = BidState::new(4);
    state.quick_bidding = true;
    state.place_bid(0, Bid::Call { num: 4, suit: Some(Suit::Hearts) });
    state.place_bid(1, Bid::Call { num: 4, suit: Some(Suit::Hearts) });
    state.place_bid(2, Bid::Pass);
    // Last bidder: 4+4+0+5 = 13 → rejected
    assert!(!state.is_valid_bid(3, Bid::Call { num: 5, suit: Some(Suit::Hearts) }));
    // 4+4+0+4 = 12 → valid
    assert!(state.is_valid_bid(3, Bid::Call { num: 4, suit: Some(Suit::Hearts) }));
}
