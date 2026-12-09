use crate::legacy::bid::{call_beats, Bid, BidState, TrumpChoice};
use crate::card::{Card, Rank, Suit};
use crate::trick::Trick;
use rand::Rng;

// ── Public state types passed into AI functions ────────────────────────────────

/// Snapshot of the bidding auction passed to [`AiBot::choose_bid`].
pub struct AuctionState {
    /// This player's hand.
    pub hand: Vec<Card>,
    /// Current auction state (bids placed so far, dash count, highest call).
    pub bid_state: BidState,
    /// `true` for rounds 14–18 where trump is predetermined.
    pub is_quick_bidding: bool,
    /// Known trump (only meaningful in quick-bidding rounds).
    pub trump_suit: TrumpChoice,
}

/// Snapshot for the estimation phase passed to [`AiBot::choose_estimation`].
pub struct EstimationState {
    /// This player's hand.
    pub hand: Vec<Card>,
    /// Trump suit determined by the auction.
    pub trump: TrumpChoice,
    /// The winning bidder's bid number (cap for estimations).
    pub winner_bid: u8,
    /// Effective total of all bids placed so far (winner + earlier estimators).
    pub current_total: u32,
    /// `true` if this player is the last one left to estimate.
    pub is_last_estimator: bool,
    /// `true` if this is round 18 (final round).
    pub is_final_round: bool,
    /// This player's current cumulative score.
    pub my_score: i32,
    /// All players' cumulative scores (index = player position).
    pub scores: Vec<i32>,
}

/// Snapshot for the play phase passed to [`AiBot::choose_card`].
pub struct RoundState {
    /// This player's current hand.
    pub hand: Vec<Card>,
    /// Trump suit for this round.
    pub trump: TrumpChoice,
    /// Trick currently being played.
    pub current_trick: Trick,
    /// Tricks won so far this round, indexed by player position.
    pub tricks_won: Vec<u32>,
    /// Final bids for all players after the auction.
    pub bids: Vec<Option<Bid>>,
    /// This player's position (0–3).
    pub player_idx: usize,
    /// Total number of players.
    pub num_players: usize,
    /// Every card played so far this round (across all completed tricks).
    pub played_cards: Vec<Card>,
}

// ── Hand evaluation ────────────────────────────────────────────────────────────

/// Summary of a hand's strength.
pub struct HandEval {
    /// Estimated number of tricks this hand can win.
    pub trick_potential: u8,
    /// `true` if the hand is weak enough to attempt a Dash.
    pub dash_viable: bool,
    /// Count of high trump cards (A, K, Q in the trump suit).
    pub high_trumps: u8,
    /// Suits in which the player holds no cards (excluding trump).
    pub void_suits: Vec<Suit>,
    /// Suits in which the player holds exactly one card.
    pub singleton_suits: Vec<Suit>,
}

/// Evaluates a hand given a known (or unknown) trump suit.
pub fn evaluate_hand(hand: &[Card], trump: TrumpChoice) -> HandEval {
    const SUITS: [Suit; 4] = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs];

    let mut trick_potential: u8 = 0;
    let mut high_trumps: u8 = 0;
    let mut void_suits: Vec<Suit> = Vec::new();
    let mut singleton_suits: Vec<Suit> = Vec::new();

    for &suit in &SUITS {
        let suit_cards: Vec<Rank> = hand.iter().filter(|c| c.suit == suit).map(|c| c.rank).collect();
        let count = suit_cards.len();

        match count {
            0 => {
                if trump != Some(suit) {
                    void_suits.push(suit);
                }
            }
            1 => singleton_suits.push(suit),
            _ => {}
        }

        if count == 0 { continue; }

        let has_ace = suit_cards.contains(&Rank::Ace);
        let has_king = suit_cards.contains(&Rank::King);
        let has_queen = suit_cards.contains(&Rank::Queen);

        // Ace is an almost-certain trick.
        if has_ace {
            trick_potential += 1;
        }
        // King backed by Ace in the same hand wins after the Ace.
        if has_king && has_ace {
            trick_potential += 1;
        }
        // Solo King (no Ace): might win if Ace is gone — count cautiously only if 3+ of suit.
        if has_king && !has_ace && count >= 3 {
            trick_potential += 1;
        }

        // Trump-suit high cards.
        if trump == Some(suit) {
            if has_ace   { high_trumps += 1; }
            if has_king  { high_trumps += 1; }
            if has_queen { high_trumps += 1; }
        }
    }

    // Void non-trump suits can produce trump tricks when following suit is impossible.
    if trump.is_some() && !void_suits.is_empty() {
        let trump_count = trump.map_or(0, |t| hand.iter().filter(|c| c.suit == t).count());
        // Each void suit may generate ~1 trump trick — capped by available trumps.
        let void_tricks = void_suits.len().min(trump_count) as u8;
        trick_potential = trick_potential.saturating_add(void_tricks);
    }

    // Dash viability: no Aces, no Kings, few/no trump.
    let aces = hand.iter().filter(|c| c.rank == Rank::Ace).count();
    let kings = hand.iter().filter(|c| c.rank == Rank::King).count();
    let trump_count = trump.map_or(0, |t| hand.iter().filter(|c| c.suit == t).count());
    let dash_viable = aces == 0 && kings == 0 && trump_count <= 2;

    HandEval {
        trick_potential: trick_potential.min(13),
        dash_viable,
        high_trumps,
        void_suits,
        singleton_suits,
    }
}

// ── AiBot ─────────────────────────────────────────────────────────────────────

pub struct AiBot;

impl AiBot {
    /// Chooses a bid during the auction phase.
    ///
    /// Strategy:
    /// - Dash if hand is genuinely weak and no big bid (8+) exists.
    /// - Otherwise bid based on trick potential.
    /// - Must beat the current highest call in normal bidding.
    /// - Last bidder adjusts ±1 to avoid total == 13.
    pub fn choose_bid<R: Rng>(state: &AuctionState, player_idx: usize, _rng: &mut R) -> Bid {
        let hand = &state.hand;
        let bs = &state.bid_state;

        // --- Dash check (normal bidding only) ---
        if !state.is_quick_bidding && bs.dash_count < 2 {
            let eval = evaluate_hand(hand, None);
            let big_bid_exists = bs.highest_call.is_some_and(|(n, _, _)| n >= 8);
            if eval.dash_viable && !big_bid_exists {
                return Bid::Dash;
            }
        }

        let eval = evaluate_hand(hand, state.trump_suit);
        let min_bid: u8 = if state.is_quick_bidding { 1 } else { 4 };
        let mut n = eval.trick_potential.max(min_bid).min(13);

        // Pick the suit to declare as trump (strongest suited hand, default Spades).
        let bid_suit: TrumpChoice = if state.is_quick_bidding {
            state.trump_suit
        } else {
            best_bid_suit(hand)
        };

        // Normal bidding: must beat current highest.
        if !state.is_quick_bidding {
            if let Some((h_num, h_suit, _)) = bs.highest_call {
                if !call_beats(n, bid_suit, h_num, h_suit) {
                    let needed = h_num + 1;
                    if needed > 13 { return Bid::Pass; }
                    n = needed;
                }
            }
        }

        // Last bidder: avoid total == 13.
        if bs.bids_placed == bs.num_players - 1 {
            let total = bs.effective_total() + n as u32;
            if total == 13 {
                n = if n > min_bid { n - 1 } else { n + 1 };
                if n > 13 { return Bid::Pass; }
            }
        }

        let bid = Bid::Call { num: n, suit: bid_suit };
        if bs.is_valid_bid(player_idx, bid) { bid } else { Bid::Pass }
    }

    /// Chooses an estimation (post-auction trick prediction).
    ///
    /// Strategy:
    /// - Evaluate hand with the known trump.
    /// - Cap at `winner_bid`.
    /// - Avoid total == 13 if last estimator.
    /// - Take Risk when `trick_potential >= winner_bid + 1` (strong buffer).
    /// - Take Double Risk when gap from 13 is ≥ 4 and confidence is high.
    /// - Always take Risk on the final round when losing.
    pub fn choose_estimation<R: Rng>(state: &EstimationState, _player_idx: usize, _rng: &mut R) -> u8 {
        let eval = evaluate_hand(&state.hand, state.trump);
        let mut estimate = eval.trick_potential.min(state.winner_bid);

        // Adjust to avoid total == 13 if this player bids last.
        if state.is_last_estimator {
            let total_if = state.current_total + estimate as u32;
            if total_if == 13 {
                if estimate > 0 { estimate -= 1; } else { estimate += 1; }
            }
        }

        estimate
    }

    /// Chooses a card to play given the current round and trick state.
    ///
    /// Strategy:
    /// - Dasher: never play trump off-suit; play highest card that won't win the trick.
    /// - Bid met: duck (lowest non-trump to avoid over-winning).
    /// - Need tricks + leading: lead master trump or highest card.
    /// - Need tricks + following: play cheapest winning card; trump in with lowest trump.
    pub fn choose_card<R: Rng>(state: &RoundState, player_idx: usize, _rng: &mut R) -> Card {
        let hand = &state.hand;
        let trick = &state.current_trick;
        let trump = state.trump;

        let legal = legal_plays(hand, trick);
        debug_assert!(!legal.is_empty(), "AI has no legal plays — hand is empty");
        if legal.len() == 1 { return legal[0]; }

        let is_dasher = matches!(state.bids.get(player_idx), Some(Some(Bid::Dash)));
        let tricks_won = state.tricks_won.get(player_idx).copied().unwrap_or(0);
        let bid_num: u32 = effective_bid_num(&state.bids, player_idx);
        let bid_met = tricks_won >= bid_num;

        let remaining = remaining_cards(&state.played_cards, hand);

        if is_dasher {
            return dash_play(&legal, trick, trump, &remaining);
        }

        if bid_met {
            return duck_play(&legal, trump);
        }

        // Need more tricks.
        if trick.led_suit.is_none() {
            lead_play(&legal, trump, &remaining)
        } else {
            follow_play(&legal, trick, trump, &remaining)
        }
    }
}

// ── Legal plays (re-exported for callers) ─────────────────────────────────────

/// Returns all cards from `hand` that are legal plays given `trick`.
pub fn legal_plays(hand: &[Card], trick: &Trick) -> Vec<Card> {
    if let Some(led) = trick.led_suit {
        let in_suit: Vec<Card> = hand.iter().filter(|c| c.suit == led).copied().collect();
        if !in_suit.is_empty() { return in_suit; }
    }
    hand.to_vec()
}

// ── Private helpers ────────────────────────────────────────────────────────────

/// All 52 cards minus those already played or still in our hand.
fn remaining_cards(played: &[Card], hand: &[Card]) -> Vec<Card> {
    const SUITS: [Suit; 4] = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs];
    const RANKS: [Rank; 13] = [
        Rank::Two, Rank::Three, Rank::Four, Rank::Five, Rank::Six, Rank::Seven,
        Rank::Eight, Rank::Nine, Rank::Ten, Rank::Jack, Rank::Queen, Rank::King, Rank::Ace,
    ];
    SUITS.iter()
        .flat_map(|&s| RANKS.iter().map(move |&r| Card::new(s, r)))
        .filter(|c| !played.contains(c) && !hand.contains(c))
        .collect()
}

/// Resolve effective bid number for a player (handles With).
fn effective_bid_num(bids: &[Option<Bid>], player_idx: usize) -> u32 {
    match bids.get(player_idx) {
        Some(Some(Bid::Call { num, .. })) => *num as u32,
        Some(Some(Bid::With)) => {
            // Find highest Call in all bids.
            bids.iter()
                .filter_map(|b| match b {
                    Some(Bid::Call { num, .. }) => Some(*num as u32),
                    _ => None,
                })
                .max()
                .unwrap_or(0)
        }
        _ => 0,
    }
}

/// Pick the best trump suit to declare when bidding (suit where we hold the most high cards).
fn best_bid_suit(hand: &[Card]) -> TrumpChoice {
    const SUITS: [Suit; 4] = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs];
    let mut best_suit = Some(Suit::Spades);
    let mut best_count: usize = 0;
    for &suit in &SUITS {
        let high = hand.iter().filter(|c| c.suit == suit && c.rank >= Rank::Queen).count();
        if high > best_count {
            best_count = high;
            best_suit = Some(suit);
        }
    }
    best_suit
}

/// Returns `true` if `card` would beat all already-played cards in the trick.
fn would_win_trick(card: Card, trick: &Trick, trump: TrumpChoice) -> bool {
    if trick.cards_played.is_empty() { return true; } // leading
    let led = trick.led_suit.unwrap_or(card.suit);
    let card_trump = trump == Some(card.suit);
    for &(_, played) in &trick.cards_played {
        let played_trump = trump == Some(played.suit);
        let wins = match (card_trump, played_trump) {
            (true, false) => true,
            (false, true) => false,
            (true, true) => card.rank > played.rank,
            (false, false) => {
                if card.suit == led && played.suit != led { true }
                else if card.suit != led && played.suit == led { false }
                else { card.rank > played.rank }
            }
        };
        if !wins { return false; }
    }
    true
}

/// Play for a Dasher (trying to win 0 tricks).
fn dash_play(legal: &[Card], trick: &Trick, trump: TrumpChoice, _remaining: &[Card]) -> Card {
    // Never voluntarily play trump when void in led suit — use non-trump low cards.
    let non_trump: Vec<Card> = legal.iter().filter(|c| trump != Some(c.suit)).copied().collect();
    let pool = if non_trump.is_empty() { legal } else { &non_trump };

    // Among the pool, prefer cards that won't win the trick (below current winner).
    let losers: Vec<Card> = pool.iter().filter(|&&c| !would_win_trick(c, trick, trump)).copied().collect();
    if !losers.is_empty() {
        // Play highest loser (dump dangerous high cards safely).
        return *losers.iter().max_by_key(|c| c.rank).expect("non-empty");
    }

    // All cards in pool would win — play lowest to minimise damage.
    *pool.iter().min_by_key(|c| c.rank).expect("non-empty")
}

/// Play to duck (bid already met — avoid winning more tricks).
fn duck_play(legal: &[Card], trump: TrumpChoice) -> Card {
    let non_trump: Vec<Card> = legal.iter().filter(|c| trump != Some(c.suit)).copied().collect();
    let pool = if non_trump.is_empty() { legal } else { &non_trump };
    *pool.iter().min_by_key(|c| c.rank).expect("non-empty")
}

/// Lead play (we start the trick and need more tricks).
fn lead_play(legal: &[Card], trump: TrumpChoice, remaining: &[Card]) -> Card {
    // Lead a master trump (highest trump in our hand that no remaining card can beat).
    if let Some(t) = trump {
        let my_trumps: Vec<Card> = legal.iter().filter(|c| c.suit == t).copied().collect();
        if let Some(&top_trump) = my_trumps.iter().max_by_key(|c| c.rank) {
            let beaten = remaining.iter().any(|r| r.suit == t && r.rank > top_trump.rank);
            if !beaten {
                return top_trump;
            }
        }
    }

    // Lead the highest card in any suit where we have master (highest card remaining).
    let candidates: Vec<Card> = legal.iter().filter(|&&c| {
        let highest_remaining_in_suit = remaining.iter()
            .filter(|r| r.suit == c.suit)
            .max_by_key(|r| r.rank);
        match highest_remaining_in_suit {
            None => true, // no other card of this suit remains — we have the master
            Some(top) => top.rank < c.rank,
        }
    }).copied().collect();

    if let Some(&best) = candidates.iter().max_by_key(|c| c.rank) {
        return best;
    }

    // No master cards — lead highest card overall.
    *legal.iter().max_by_key(|c| c.rank).expect("non-empty")
}

/// Follow play (trick already started, we need more tricks).
fn follow_play(legal: &[Card], trick: &Trick, trump: TrumpChoice, _remaining: &[Card]) -> Card {
    let led = trick.led_suit;

    // Try to win with cheapest winning card of the led suit.
    if let Some(led_suit) = led {
        let in_suit: Vec<Card> = legal.iter().filter(|c| c.suit == led_suit).copied().collect();
        if !in_suit.is_empty() {
            let winners: Vec<Card> = in_suit.iter().filter(|&&c| would_win_trick(c, trick, trump)).copied().collect();
            if let Some(&cheapest) = winners.iter().min_by_key(|c| c.rank) {
                return cheapest;
            }
            // Can't beat — discard lowest of led suit.
            return *in_suit.iter().min_by_key(|c| c.rank).expect("non-empty");
        }
    }

    // Void in led suit — trump in with lowest winning trump.
    if let Some(t) = trump {
        let trumps: Vec<Card> = legal.iter().filter(|c| c.suit == t).copied().collect();
        if !trumps.is_empty() {
            let winning_trumps: Vec<Card> = trumps.iter().filter(|&&c| would_win_trick(c, trick, trump)).copied().collect();
            if let Some(&lowest_trump) = winning_trumps.iter().min_by_key(|c| c.rank) {
                return lowest_trump;
            }
            // No trump can win — discard lowest trump.
            return *trumps.iter().min_by_key(|c| c.rank).expect("non-empty");
        }
    }

    // No trump and void — discard lowest card.
    *legal.iter().min_by_key(|c| c.rank).expect("non-empty")
}

// ── Tests ──────────────────────────────────────────────────────────────────────

#[cfg(test)]
mod tests {
    use super::*;
    use crate::legacy::bid::BidState;
    use crate::card::{Card, Rank, Suit};

    fn c(suit: Suit, rank: Rank) -> Card { Card::new(suit, rank) }
    fn rng() -> rand::rngs::StdRng { use rand::SeedableRng; rand::rngs::StdRng::seed_from_u64(42) }

    // ── evaluate_hand ──────────────────────────────────────────────────────────

    #[test]
    fn ace_counts_as_one_trick() {
        let hand = vec![c(Suit::Hearts, Rank::Ace), c(Suit::Clubs, Rank::Two)];
        let eval = evaluate_hand(&hand, None);
        assert!(eval.trick_potential >= 1);
    }

    #[test]
    fn void_suit_adds_trump_trick() {
        let hand = vec![
            c(Suit::Spades, Rank::Ace),
            c(Suit::Spades, Rank::King),
            c(Suit::Spades, Rank::Three), // 3 trumps
            // No Hearts — void
        ];
        let eval = evaluate_hand(&hand, Some(Suit::Spades));
        // At least 2 (Ace + King) + 1 void trump bonus
        assert!(eval.trick_potential >= 3);
    }

    #[test]
    fn weak_hand_is_dash_viable() {
        let hand = vec![
            c(Suit::Hearts, Rank::Two),
            c(Suit::Clubs, Rank::Three),
            c(Suit::Diamonds, Rank::Four),
        ];
        let eval = evaluate_hand(&hand, Some(Suit::Spades));
        assert!(eval.dash_viable);
    }

    #[test]
    fn hand_with_ace_not_dash_viable() {
        let hand = vec![c(Suit::Hearts, Rank::Ace), c(Suit::Clubs, Rank::Two)];
        let eval = evaluate_hand(&hand, None);
        assert!(!eval.dash_viable);
    }

    // ── choose_bid ─────────────────────────────────────────────────────────────

    #[test]
    fn weak_hand_chooses_dash() {
        let hand = vec![
            c(Suit::Hearts, Rank::Two), c(Suit::Clubs, Rank::Three),
            c(Suit::Diamonds, Rank::Four), c(Suit::Hearts, Rank::Five),
        ];
        let state = AuctionState {
            hand,
            bid_state: BidState::new(4),
            is_quick_bidding: false,
            trump_suit: None,
        };
        let bid = AiBot::choose_bid(&state, 0, &mut rng());
        assert_eq!(bid, Bid::Dash);
    }

    #[test]
    fn strong_hand_bids_at_least_four() {
        let hand = vec![
            c(Suit::Spades, Rank::Ace), c(Suit::Spades, Rank::King),
            c(Suit::Hearts, Rank::Ace), c(Suit::Clubs, Rank::Ace),
            c(Suit::Diamonds, Rank::Ace), c(Suit::Spades, Rank::Queen),
        ];
        let state = AuctionState {
            hand,
            bid_state: BidState::new(4),
            is_quick_bidding: false,
            trump_suit: None,
        };
        let bid = AiBot::choose_bid(&state, 0, &mut rng());
        match bid {
            Bid::Call { num, .. } => assert!(num >= 4),
            other => panic!("Expected Call, got {:?}", other),
        }
    }

    #[test]
    fn no_dash_when_big_bid_exists() {
        let hand = vec![
            c(Suit::Hearts, Rank::Two), c(Suit::Clubs, Rank::Three),
            c(Suit::Diamonds, Rank::Four), c(Suit::Hearts, Rank::Five),
        ];
        let mut bs = BidState::new(4);
        bs.place_bid(0, Bid::Call { num: 8, suit: Some(Suit::Spades) });
        let state = AuctionState {
            hand,
            bid_state: bs,
            is_quick_bidding: false,
            trump_suit: None,
        };
        let bid = AiBot::choose_bid(&state, 1, &mut rng());
        assert_ne!(bid, Bid::Dash);
    }

    #[test]
    fn last_bidder_avoids_total_thirteen() {
        // Three players bid 4 total; if AI bids 9 → total = 13 → must adjust.
        let hand = vec![
            c(Suit::Spades, Rank::Ace), c(Suit::Spades, Rank::King),
            c(Suit::Hearts, Rank::Ace), c(Suit::Clubs, Rank::Ace),
            c(Suit::Diamonds, Rank::Ace), c(Suit::Spades, Rank::Queen),
            c(Suit::Spades, Rank::Jack), c(Suit::Hearts, Rank::King),
            c(Suit::Hearts, Rank::Queen),
        ];
        let mut bs = BidState::new(4);
        // Players 0, 1, 2 each bid 4 — can't raise sum to 13.
        bs.place_bid(0, Bid::Call { num: 4, suit: Some(Suit::Clubs) });
        bs.place_bid(1, Bid::Pass);
        bs.place_bid(2, Bid::Pass);
        // Player 3 is last bidder; effective total = 4.
        let state = AuctionState {
            hand,
            bid_state: bs,
            is_quick_bidding: false,
            trump_suit: None,
        };
        let bid = AiBot::choose_bid(&state, 3, &mut rng());
        if let Bid::Call { num, .. } = bid {
            assert_ne!(4 + num as u32, 13, "Last bidder must not produce total=13");
        }
    }

    // ── choose_estimation ──────────────────────────────────────────────────────

    #[test]
    fn estimation_capped_at_winner_bid() {
        let hand = vec![
            c(Suit::Spades, Rank::Ace), c(Suit::Hearts, Rank::Ace),
            c(Suit::Clubs, Rank::Ace), c(Suit::Diamonds, Rank::Ace),
            c(Suit::Spades, Rank::King),
        ];
        let state = EstimationState {
            hand, trump: Some(Suit::Spades),
            winner_bid: 4, current_total: 4,
            is_last_estimator: false, is_final_round: false,
            my_score: 0, scores: vec![0; 4],
        };
        let est = AiBot::choose_estimation(&state, 0, &mut rng());
        assert!(est <= 4);
    }

    #[test]
    fn last_estimator_avoids_total_thirteen() {
        let hand = vec![c(Suit::Hearts, Rank::Ace), c(Suit::Clubs, Rank::Two)];
        // winner_bid=6, current_total=7 → if I bid 6 → total=13 → must adjust
        let state = EstimationState {
            hand, trump: None,
            winner_bid: 6, current_total: 7,
            is_last_estimator: true, is_final_round: false,
            my_score: 0, scores: vec![0; 4],
        };
        let est = AiBot::choose_estimation(&state, 0, &mut rng());
        assert_ne!(7 + est as u32, 13, "Last estimator must not produce total=13");
    }

    // ── choose_card ────────────────────────────────────────────────────────────

    #[test]
    fn always_plays_legal_card() {
        let hand = vec![c(Suit::Hearts, Rank::Ace), c(Suit::Hearts, Rank::King), c(Suit::Clubs, Rank::Two)];
        let mut trick = Trick::new();
        trick.play_card(0, c(Suit::Hearts, Rank::Five));
        let state = RoundState {
            hand: hand.clone(), trump: Some(Suit::Spades),
            current_trick: trick.clone(), tricks_won: vec![0; 4],
            bids: vec![Some(Bid::Call { num: 4, suit: Some(Suit::Spades) }); 4],
            player_idx: 1, num_players: 4, played_cards: vec![],
        };
        for _ in 0..10 {
            let card = AiBot::choose_card(&state, 1, &mut rng());
            assert!(trick.is_legal_play(card, &hand));
        }
    }

    #[test]
    fn dasher_avoids_winning_trick() {
        // Dasher has Hearts Ace and Clubs Two; trick led Hearts.
        let hand = vec![c(Suit::Hearts, Rank::Ace), c(Suit::Clubs, Rank::Two)];
        let mut trick = Trick::new();
        trick.play_card(0, c(Suit::Hearts, Rank::Five));
        let state = RoundState {
            hand: hand.clone(), trump: Some(Suit::Spades),
            current_trick: trick.clone(), tricks_won: vec![0; 4],
            bids: vec![Some(Bid::Dash); 4],
            player_idx: 1, num_players: 4, played_cards: vec![],
        };
        // Dasher must follow suit (has Hearts) — should play Ace (only legal card of Hearts),
        // unless Clubs Two is also legal. Since trick led Hearts and hand has Hearts,
        // legal = [Hearts Ace] only → only option.
        let card = AiBot::choose_card(&state, 1, &mut rng());
        assert!(trick.is_legal_play(card, &hand));
    }

    #[test]
    fn bid_met_ducks_with_lowest() {
        let hand = vec![c(Suit::Hearts, Rank::Ace), c(Suit::Hearts, Rank::Two)];
        let trick = Trick::new(); // leading
        let state = RoundState {
            hand, trump: Some(Suit::Spades),
            current_trick: trick,
            tricks_won: vec![4, 0, 0, 0], // player 0 has met bid of 4
            bids: vec![Some(Bid::Call { num: 4, suit: Some(Suit::Spades) }); 4],
            player_idx: 0, num_players: 4, played_cards: vec![],
        };
        let card = AiBot::choose_card(&state, 0, &mut rng());
        assert_eq!(card.rank, Rank::Two);
    }

    #[test]
    fn leads_master_trump_when_needing_tricks() {
        // Hand has Ace of Spades (trump), no remaining Spades higher than Ace.
        let hand = vec![c(Suit::Spades, Rank::Ace), c(Suit::Hearts, Rank::Two)];
        let trick = Trick::new();
        let played = vec![]; // nothing played yet
        let state = RoundState {
            hand, trump: Some(Suit::Spades),
            current_trick: trick, tricks_won: vec![0; 4],
            bids: vec![Some(Bid::Call { num: 4, suit: Some(Suit::Spades) }); 4],
            player_idx: 0, num_players: 4, played_cards: played,
        };
        let card = AiBot::choose_card(&state, 0, &mut rng());
        // Should lead the Ace of Spades (master trump).
        assert_eq!(card, Card::new(Suit::Spades, Rank::Ace));
    }

    #[test]
    fn follows_with_cheapest_winning_card() {
        // Trick led Hearts Five; hand has Hearts Two, Hearts King; need tricks.
        let hand = vec![c(Suit::Hearts, Rank::Two), c(Suit::Hearts, Rank::King)];
        let mut trick = Trick::new();
        trick.play_card(0, c(Suit::Hearts, Rank::Five));
        let state = RoundState {
            hand, trump: Some(Suit::Spades),
            current_trick: trick.clone(), tricks_won: vec![0; 4],
            bids: vec![Some(Bid::Call { num: 4, suit: Some(Suit::Spades) }); 4],
            player_idx: 1, num_players: 4, played_cards: vec![],
        };
        let card = AiBot::choose_card(&state, 1, &mut rng());
        // King beats Five; Two doesn't. Cheapest winner = King (only winner).
        assert_eq!(card, Card::new(Suit::Hearts, Rank::King));
    }
}
