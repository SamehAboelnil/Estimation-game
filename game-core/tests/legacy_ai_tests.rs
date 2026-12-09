/// Integration tests for the Expert AI bot (game-core/src/ai.rs).
///
/// All tests use a seeded RNG so results are deterministic.
use game_core::legacy::ai::{evaluate_hand, AiBot, AuctionState, EstimationState, RoundState};
use game_core::legacy::bid::{Bid, BidState};
use game_core::card::{Card, Rank, Suit};
use game_core::trick::Trick;

fn c(suit: Suit, rank: Rank) -> Card { Card::new(suit, rank) }
fn seeded() -> rand::rngs::StdRng { use rand::SeedableRng; rand::rngs::StdRng::seed_from_u64(1337) }

// ── evaluate_hand ─────────────────────────────────────────────────────────────

#[test]
fn four_aces_have_high_trick_potential() {
    let hand = vec![
        c(Suit::Spades, Rank::Ace), c(Suit::Hearts, Rank::Ace),
        c(Suit::Clubs, Rank::Ace), c(Suit::Diamonds, Rank::Ace),
    ];
    let eval = evaluate_hand(&hand, Some(Suit::Spades));
    assert!(eval.trick_potential >= 4);
}

#[test]
fn weak_hand_has_low_trick_potential() {
    let hand = vec![
        c(Suit::Hearts, Rank::Two), c(Suit::Clubs, Rank::Three),
        c(Suit::Diamonds, Rank::Four), c(Suit::Hearts, Rank::Five),
        c(Suit::Clubs, Rank::Six),
    ];
    let eval = evaluate_hand(&hand, Some(Suit::Spades));
    assert!(eval.trick_potential <= 2);
}

#[test]
fn void_suits_detected_correctly() {
    // Hand has Spades and Hearts only — Diamonds and Clubs are void.
    let hand = vec![
        c(Suit::Spades, Rank::Ace), c(Suit::Hearts, Rank::King),
    ];
    // With Clubs as trump, Clubs is not counted as void (it IS trump).
    let eval = evaluate_hand(&hand, Some(Suit::Clubs));
    assert!(eval.void_suits.contains(&Suit::Diamonds));
    // Clubs is trump — excluded from void_suits.
    assert!(!eval.void_suits.contains(&Suit::Clubs));
}

#[test]
fn singleton_suits_detected() {
    let hand = vec![
        c(Suit::Spades, Rank::Ace), // singleton Spades
        c(Suit::Hearts, Rank::Two), c(Suit::Hearts, Rank::Three), // not singleton
    ];
    let eval = evaluate_hand(&hand, None);
    assert!(eval.singleton_suits.contains(&Suit::Spades));
    assert!(!eval.singleton_suits.contains(&Suit::Hearts));
}

#[test]
fn high_trump_count_reflects_trump_honors() {
    let hand = vec![
        c(Suit::Spades, Rank::Ace), c(Suit::Spades, Rank::King), c(Suit::Spades, Rank::Queen),
        c(Suit::Hearts, Rank::Two),
    ];
    let eval = evaluate_hand(&hand, Some(Suit::Spades));
    assert_eq!(eval.high_trumps, 3);
}

// ── choose_bid ────────────────────────────────────────────────────────────────

#[test]
fn very_weak_hand_dashes() {
    let hand = vec![
        c(Suit::Hearts, Rank::Two), c(Suit::Clubs, Rank::Three),
        c(Suit::Diamonds, Rank::Four), c(Suit::Hearts, Rank::Five),
        c(Suit::Clubs, Rank::Six), c(Suit::Diamonds, Rank::Seven),
    ];
    let state = AuctionState {
        hand, bid_state: BidState::new(4),
        is_quick_bidding: false, trump_suit: None,
    };
    assert_eq!(AiBot::choose_bid(&state, 0, &mut seeded()), Bid::Dash);
}

#[test]
fn dash_not_possible_when_limit_reached() {
    let hand = vec![
        c(Suit::Hearts, Rank::Two), c(Suit::Clubs, Rank::Three),
    ];
    let mut bs = BidState::new(4);
    bs.place_bid(0, Bid::Dash);
    bs.place_bid(1, Bid::Dash);
    let state = AuctionState {
        hand, bid_state: bs,
        is_quick_bidding: false, trump_suit: None,
    };
    // Two dashers already — must not dash again.
    let bid = AiBot::choose_bid(&state, 2, &mut seeded());
    assert_ne!(bid, Bid::Dash);
}

#[test]
fn bid_minimum_is_four_in_normal_round() {
    let hand = vec![
        c(Suit::Spades, Rank::Ace), c(Suit::Hearts, Rank::Ace),
        c(Suit::Clubs, Rank::Two), c(Suit::Diamonds, Rank::Three),
    ];
    let state = AuctionState {
        hand, bid_state: BidState::new(4),
        is_quick_bidding: false, trump_suit: None,
    };
    let bid = AiBot::choose_bid(&state, 0, &mut seeded());
    if let Bid::Call { num, .. } = bid {
        assert!(num >= 4, "Normal round minimum is 4, got {num}");
    }
}

#[test]
fn bid_minimum_is_one_in_quick_bidding() {
    let hand = vec![c(Suit::Spades, Rank::Two), c(Suit::Hearts, Rank::Three)];
    let state = AuctionState {
        hand, bid_state: BidState::new(4),
        is_quick_bidding: true, trump_suit: Some(Suit::Spades),
    };
    let bid = AiBot::choose_bid(&state, 0, &mut seeded());
    if let Bid::Call { num, .. } = bid {
        assert!(num >= 1);
    }
}

#[test]
fn bid_beats_current_highest() {
    let hand = vec![
        c(Suit::Spades, Rank::Ace), c(Suit::Hearts, Rank::Ace),
        c(Suit::Clubs, Rank::Ace), c(Suit::Diamonds, Rank::Ace),
        c(Suit::Spades, Rank::King),
    ];
    let mut bs = BidState::new(4);
    bs.place_bid(0, Bid::Call { num: 6, suit: Some(Suit::Spades) });
    let state = AuctionState {
        hand, bid_state: bs,
        is_quick_bidding: false, trump_suit: None,
    };
    // AI at position 1 must either beat 6♠ or pass.
    let bid = AiBot::choose_bid(&state, 1, &mut seeded());
    match bid {
        Bid::Pass => {} // valid
        Bid::Call { num, suit } => {
            use game_core::legacy::bid::call_beats;
            assert!(call_beats(num, suit, 6, Some(Suit::Spades)), "Must beat current highest");
        }
        other => panic!("Unexpected bid: {:?}", other),
    }
}

#[test]
fn last_bidder_does_not_produce_total_thirteen() {
    let hand = vec![
        c(Suit::Spades, Rank::Ace), c(Suit::Hearts, Rank::Ace),
        c(Suit::Clubs, Rank::Ace), c(Suit::Diamonds, Rank::Ace),
        c(Suit::Spades, Rank::King), c(Suit::Hearts, Rank::King),
    ];
    let mut bs = BidState::new(4);
    bs.place_bid(0, Bid::Call { num: 4, suit: Some(Suit::Clubs) });
    bs.place_bid(1, Bid::Pass);
    bs.place_bid(2, Bid::Pass);
    let state = AuctionState {
        hand, bid_state: bs,
        is_quick_bidding: false, trump_suit: None,
    };
    let bid = AiBot::choose_bid(&state, 3, &mut seeded());
    if let Bid::Call { num, .. } = bid {
        assert_ne!(4 + num as u32, 13, "Total must not equal 13");
    }
}

// ── choose_estimation ─────────────────────────────────────────────────────────

#[test]
fn estimation_never_exceeds_winner_bid() {
    let hand = vec![
        c(Suit::Spades, Rank::Ace), c(Suit::Spades, Rank::King),
        c(Suit::Hearts, Rank::Ace), c(Suit::Clubs, Rank::Ace),
        c(Suit::Diamonds, Rank::Ace),
    ];
    let state = EstimationState {
        hand, trump: Some(Suit::Spades),
        winner_bid: 5, current_total: 5,
        is_last_estimator: false, is_final_round: false,
        my_score: 0, scores: vec![0; 4],
    };
    let est = AiBot::choose_estimation(&state, 0, &mut seeded());
    assert!(est <= 5, "Estimation {est} exceeds winner_bid 5");
}

#[test]
fn last_estimator_avoids_thirteen() {
    // Winner bid 7; three estimators already totalled 5 → total = 12.
    // If I estimate 1, total = 13 → must adjust.
    let hand = vec![c(Suit::Hearts, Rank::Two), c(Suit::Clubs, Rank::Three)];
    let state = EstimationState {
        hand, trump: Some(Suit::Diamonds),
        winner_bid: 7, current_total: 12,
        is_last_estimator: true, is_final_round: false,
        my_score: 0, scores: vec![0; 4],
    };
    let est = AiBot::choose_estimation(&state, 0, &mut seeded());
    assert_ne!(12 + est as u32, 13, "Last estimator produced total=13 with est={est}");
}

// ── choose_card ───────────────────────────────────────────────────────────────

#[test]
fn always_returns_legal_card() {
    let hand = vec![c(Suit::Hearts, Rank::Ace), c(Suit::Hearts, Rank::King), c(Suit::Clubs, Rank::Two)];
    let mut trick = Trick::new();
    trick.play_card(0, c(Suit::Hearts, Rank::Five));
    let state = RoundState {
        hand: hand.clone(), trump: Some(Suit::Spades),
        current_trick: trick.clone(), tricks_won: vec![0; 4],
        bids: vec![Some(Bid::Call { num: 4, suit: Some(Suit::Spades) }); 4],
        player_idx: 1, num_players: 4, played_cards: vec![],
    };
    let card = AiBot::choose_card(&state, 1, &mut seeded());
    assert!(trick.is_legal_play(card, &hand), "AI played illegal card: {card}");
}

#[test]
fn bid_met_plays_lowest_card() {
    let hand = vec![c(Suit::Hearts, Rank::Ace), c(Suit::Hearts, Rank::Two)];
    let trick = Trick::new();
    let state = RoundState {
        hand, trump: Some(Suit::Spades),
        current_trick: trick, tricks_won: vec![4, 0, 0, 0],
        bids: vec![Some(Bid::Call { num: 4, suit: Some(Suit::Spades) }); 4],
        player_idx: 0, num_players: 4, played_cards: vec![],
    };
    let card = AiBot::choose_card(&state, 0, &mut seeded());
    assert_eq!(card.rank, Rank::Two, "Should duck with lowest card when bid met");
}

#[test]
fn dasher_follows_suit_legally() {
    let hand = vec![c(Suit::Hearts, Rank::Ace), c(Suit::Hearts, Rank::Three)];
    let mut trick = Trick::new();
    trick.play_card(0, c(Suit::Hearts, Rank::Seven));
    let state = RoundState {
        hand: hand.clone(), trump: Some(Suit::Spades),
        current_trick: trick.clone(), tricks_won: vec![0; 4],
        bids: vec![Some(Bid::Dash); 4],
        player_idx: 1, num_players: 4, played_cards: vec![],
    };
    let card = AiBot::choose_card(&state, 1, &mut seeded());
    assert!(trick.is_legal_play(card, &hand));
}

#[test]
fn needs_tricks_leads_high_card() {
    let hand = vec![c(Suit::Hearts, Rank::Ace), c(Suit::Hearts, Rank::Two)];
    let trick = Trick::new();
    let state = RoundState {
        hand, trump: Some(Suit::Spades),
        current_trick: trick, tricks_won: vec![0; 4],
        bids: vec![Some(Bid::Call { num: 4, suit: Some(Suit::Spades) }); 4],
        player_idx: 0, num_players: 4, played_cards: vec![],
    };
    let card = AiBot::choose_card(&state, 0, &mut seeded());
    // Should lead high (Ace) when needing tricks and leading.
    assert_eq!(card.rank, Rank::Ace);
}

#[test]
fn trumps_in_when_void_in_led_suit_needs_tricks() {
    // Void in led suit (Hearts), has trump (Spades), needs tricks.
    let hand = vec![c(Suit::Spades, Rank::Five), c(Suit::Clubs, Rank::Two)];
    let mut trick = Trick::new();
    trick.play_card(0, c(Suit::Hearts, Rank::King)); // led Hearts
    let state = RoundState {
        hand: hand.clone(), trump: Some(Suit::Spades),
        current_trick: trick.clone(), tricks_won: vec![0; 4],
        bids: vec![Some(Bid::Call { num: 4, suit: Some(Suit::Spades) }); 4],
        player_idx: 1, num_players: 4, played_cards: vec![],
    };
    let card = AiBot::choose_card(&state, 1, &mut seeded());
    // Should trump in (Spades Five) to win the trick.
    assert_eq!(card.suit, Suit::Spades);
}
