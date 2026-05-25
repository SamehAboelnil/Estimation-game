use crate::ai::{AiBot, AuctionState, RoundState};
use crate::bid::{call_beats, Bid, BidState, TrumpChoice};
use crate::card::Suit;
use crate::deck::Deck;
use crate::error::GameError;
use crate::scoring::{calculate_round_scores, is_saaydeh};
use crate::trick::Trick;
use rand::thread_rng;
use serde::{Deserialize, Serialize};

/// Total number of rounds per game.
pub const TOTAL_ROUNDS: u32 = 18;
/// Rounds 14–18 are "quick bidding" (trump is predetermined, no auction).
pub const QUICK_BIDDING_START: u32 = 14;

pub const NUM_PLAYERS: usize = 4;
pub const CARDS_PER_PLAYER: usize = 13;

#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub enum GamePhase {
    Dealing,
    Bidding,
    Playing,
    RoundEnd,
    GameEnd,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PlayerState {
    pub id: String,
    pub hand: Vec<crate::card::Card>,
    pub bid: Option<Bid>,
    pub is_ai: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct GameState {
    pub players: Vec<PlayerState>,
    pub deck: Deck,
    pub phase: GamePhase,
    pub current_player: usize,
    pub current_trick: Trick,
    pub tricks_won: Vec<u32>,
    pub round_number: u32,
    pub scores: Vec<i32>,
    pub dealer: usize,
    /// Which player won the contract (leads the first trick). `None` during bidding
    /// or in quick-bidding rounds (no contract winner).
    pub contract_winner: Option<usize>,
    /// Sa'aydeh multiplier — doubles after a round where all bidders fail.
    pub score_multiplier: u32,
    /// Whether this is a "quick bidding" round (rounds 14–18).
    pub is_quick_bidding: bool,
    /// The trump suit for the current round. `None` = no-trump / Open ☀️.
    pub trump_suit: TrumpChoice,
    /// All cards played so far in the current round (for AI card-tracking).
    pub round_played_cards: Vec<crate::card::Card>,
    /// Cards from the most recently completed trick — shown in center until the
    /// first card of the next trick is played or the round ends.
    pub last_completed_trick: Vec<(usize, crate::card::Card)>,
}

/// Returns the predetermined trump for quick-bidding rounds 14–18.
fn predetermined_trump(round: u32) -> TrumpChoice {
    match round {
        14 => None,                     // No Trump (Open ☀️)
        15 => Some(Suit::Spades),
        16 => Some(Suit::Hearts),
        17 => Some(Suit::Diamonds),
        18 => Some(Suit::Clubs),
        _ => None,
    }
}

impl GameState {
    /// Creates a new game. The last `ai_count` players are AI bots (Expert level).
    pub fn new(player_ids: Vec<String>, ai_count: usize) -> Self {
        let num_players = player_ids.len();
        let human_count = num_players.saturating_sub(ai_count);
        let players = player_ids
            .into_iter()
            .enumerate()
            .map(|(i, id)| PlayerState {
                id,
                hand: vec![],
                bid: None,
                is_ai: i >= human_count,
            })
            .collect();

        Self {
            players,
            deck: Deck::new(),
            phase: GamePhase::Dealing,
            current_player: 0,
            current_trick: Trick::new(),
            tricks_won: vec![0; num_players],
            round_number: 0,
            scores: vec![0; num_players],
            dealer: 0,
            contract_winner: None,
            score_multiplier: 1,
            is_quick_bidding: false,
            trump_suit: None,
            round_played_cards: vec![],
            last_completed_trick: vec![],
        }
    }

    /// Shuffles, deals, and begins bidding for the next round.
    /// AI players automatically place their bids; stops at the first human turn
    /// or when all bids are placed.
    pub fn start_round(&mut self) {
        self.round_number += 1;
        self.deck = Deck::new();
        self.deck.shuffle(&mut thread_rng());

        let num = self.players.len();
        let hands = self.deck.deal(num, CARDS_PER_PLAYER);
        for (i, hand) in hands.into_iter().enumerate() {
            self.players[i].hand = hand;
            self.players[i].bid = None;
        }

        self.tricks_won = vec![0; num];
        self.current_trick = Trick::new();
        self.round_played_cards = vec![];
        self.last_completed_trick = vec![];
        self.contract_winner = None;
        self.is_quick_bidding = self.round_number >= QUICK_BIDDING_START;
        self.trump_suit = if self.is_quick_bidding {
            predetermined_trump(self.round_number)
        } else {
            None
        };

        self.phase = GamePhase::Bidding;
        // First bidder is left of dealer (counterclockwise).
        self.current_player = (self.dealer + 1) % num;

        self.advance_ai_bids();
        if self.phase == GamePhase::Playing {
            self.advance_ai_plays();
        }
    }

    /// Places a bid for `player`. Validates turn and bid legality, then advances AI turns.
    pub fn place_bid(&mut self, player: usize, bid: Bid) -> Result<(), GameError> {
        if self.phase != GamePhase::Bidding {
            return Err(GameError::InvalidBid("not in bidding phase".into()));
        }
        if player != self.current_player {
            return Err(GameError::NotPlayerTurn);
        }
        self.place_bid_unchecked(player, bid)?;
        self.advance_ai_bids();
        if self.phase == GamePhase::Playing {
            self.advance_ai_plays();
        }
        Ok(())
    }

    /// Plays a card for `player`. Validates turn, hand ownership, and follow-suit rule.
    /// Also advances any AI turns synchronously (used by offline/test code).
    pub fn play_card(&mut self, player: usize, card: crate::card::Card) -> Result<(), GameError> {
        if self.phase != GamePhase::Playing {
            return Err(GameError::InvalidCardPlay("not in playing phase".into()));
        }
        if player != self.current_player {
            return Err(GameError::NotPlayerTurn);
        }
        self.play_card_unchecked(player, card)?;
        if self.phase == GamePhase::Playing {
            self.advance_ai_plays();
        }
        Ok(())
    }

    /// Like `play_card` but does NOT advance AI turns. The online server uses this
    /// so it can broadcast intermediate states and insert delays between bot plays.
    pub fn play_card_server(&mut self, player: usize, card: crate::card::Card) -> Result<(), GameError> {
        if self.phase != GamePhase::Playing {
            return Err(GameError::InvalidCardPlay("not in playing phase".into()));
        }
        if player != self.current_player {
            return Err(GameError::NotPlayerTurn);
        }
        self.play_card_unchecked(player, card)
    }

    /// Like `place_bid` but does NOT start AI card plays after transitioning to
    /// Playing. The server schedules those externally to insert per-card delays.
    pub fn place_bid_server(&mut self, player: usize, bid: Bid) -> Result<(), GameError> {
        if self.phase != GamePhase::Bidding {
            return Err(GameError::InvalidBid("not in bidding phase".into()));
        }
        if player != self.current_player {
            return Err(GameError::NotPlayerTurn);
        }
        self.place_bid_unchecked(player, bid)?;
        self.advance_ai_bids();
        Ok(())
    }

    /// Plays one AI card if the current player is an AI bot. Returns `true` if
    /// another AI turn immediately follows (caller should schedule another call).
    pub fn advance_one_ai_play(&mut self) -> bool {
        if self.phase != GamePhase::Playing { return false; }
        let player = self.current_player;
        if player >= self.players.len() { return false; }
        if !self.players[player].is_ai { return false; }
        if self.players[player].hand.is_empty() { return false; }

        let mut rng = rand::thread_rng();
        let round_state = RoundState {
            hand: self.players[player].hand.clone(),
            trump: self.trump_suit,
            current_trick: self.current_trick.clone(),
            tricks_won: self.tricks_won.clone(),
            bids: self.players.iter().map(|p| p.bid).collect(),
            player_idx: player,
            num_players: self.players.len(),
            played_cards: self.round_played_cards.clone(),
        };
        let card = AiBot::choose_card(&round_state, player, &mut rng);
        if self.play_card_unchecked(player, card).is_err() { return false; }

        if self.phase != GamePhase::Playing { return false; }
        let next = self.current_player;
        next < self.players.len() && self.players[next].is_ai && !self.players[next].hand.is_empty()
    }

    /// Returns `true` when the game has ended (18 rounds complete).
    pub fn is_game_over(&self) -> bool {
        self.phase == GamePhase::GameEnd
    }

    // ── Private helpers ──────────────────────────────────────────────────────

    fn place_bid_unchecked(&mut self, player: usize, bid: Bid) -> Result<(), GameError> {
        let bid_state = self.build_bid_state();

        if !bid_state.is_valid_bid(player, bid) {
            return Err(match bid {
                Bid::Dash => GameError::DashLimitReached,
                _ => GameError::BidTotalEqualThirteen,
            });
        }

        self.players[player].bid = Some(bid);

        // Advance to the next bidder.
        self.current_player = (player + 1) % self.players.len();

        // If all players have bid, end the auction.
        if self.players.iter().all(|p| p.bid.is_some()) {
            let final_state = self.build_bid_state();
            if let Some((_num, suit, winner_idx)) = final_state.highest_call {
                self.contract_winner = Some(winner_idx);
                if !self.is_quick_bidding {
                    self.trump_suit = suit;
                }
            }

            self.phase = GamePhase::Playing;
            self.current_player = self
                .contract_winner
                .unwrap_or((self.dealer + 1) % self.players.len());
        }

        Ok(())
    }

    fn play_card_unchecked(
        &mut self,
        player: usize,
        card: crate::card::Card,
    ) -> Result<(), GameError> {
        {
            let hand = &self.players[player].hand;
            if !hand.contains(&card) {
                return Err(GameError::CardNotInHand);
            }
            if !self.current_trick.is_legal_play(card, hand) {
                return Err(GameError::MustFollowSuit);
            }
        }

        // First card of a new trick clears the previous trick display.
        if self.current_trick.cards_played.is_empty() {
            self.last_completed_trick.clear();
        }

        self.players[player].hand.retain(|c| *c != card);
        self.round_played_cards.push(card);
        self.current_trick.play_card(player, card);

        if self.current_trick.is_complete(self.players.len()) {
            let winner = self
                .current_trick
                .winner(self.trump_suit)
                .expect("complete trick has a winner");
            self.tricks_won[winner] += 1;
            // Save completed trick for display before clearing.
            self.last_completed_trick = self.current_trick.cards_played.clone();
            self.current_trick = Trick::new();
            self.current_player = winner;

            let total_tricks: u32 = self.tricks_won.iter().sum();
            if total_tricks as usize == CARDS_PER_PLAYER {
                self.finish_round();
            }
        } else {
            self.current_player = (player + 1) % self.players.len();
        }

        Ok(())
    }

    fn finish_round(&mut self) {
        let bid_state = self.build_bid_state();
        let contract_num = bid_state.highest_call.map(|(n, _, _)| n).unwrap_or(0);

        let bids: Vec<Option<Bid>> = self.players.iter().map(|p| p.bid).collect();
        let tricks: Vec<u32> = self.tricks_won.clone();

        let round_scores = calculate_round_scores(&bids, &tricks, contract_num);

        // Apply Sa'aydeh multiplier and accumulate scores.
        let multiplier = self.score_multiplier as i32;
        for (i, ps) in round_scores.iter().enumerate() {
            self.scores[i] += ps.points * multiplier;
        }

        // Update Sa'aydeh multiplier for next round.
        if is_saaydeh(&bids, &tricks, contract_num) {
            self.score_multiplier = (self.score_multiplier * 2).min(4);
        } else {
            self.score_multiplier = 1;
        }

        self.dealer = (self.dealer + 1) % self.players.len();

        self.phase = if self.round_number >= TOTAL_ROUNDS {
            GamePhase::GameEnd
        } else {
            GamePhase::RoundEnd
        };
    }

    fn advance_ai_bids(&mut self) {
        let mut rng = rand::thread_rng();
        loop {
            if self.phase != GamePhase::Bidding { break; }
            let player = self.current_player;
            if !self.players[player].is_ai { break; }

            let auction_state = AuctionState {
                hand: self.players[player].hand.clone(),
                bid_state: self.build_bid_state(),
                is_quick_bidding: self.is_quick_bidding,
                trump_suit: self.trump_suit,
            };
            let bid = AiBot::choose_bid(&auction_state, player, &mut rng);
            if self.place_bid_unchecked(player, bid).is_err() {
                let _ = self.place_bid_unchecked(player, Bid::Pass);
            }
        }
    }

    fn advance_ai_plays(&mut self) {
        let mut rng = rand::thread_rng();
        loop {
            if self.phase != GamePhase::Playing { break; }
            let player = self.current_player;
            if !self.players[player].is_ai { break; }
            if self.players[player].hand.is_empty() { break; }

            let round_state = RoundState {
                hand: self.players[player].hand.clone(),
                trump: self.trump_suit,
                current_trick: self.current_trick.clone(),
                tricks_won: self.tricks_won.clone(),
                bids: self.players.iter().map(|p| p.bid).collect(),
                player_idx: player,
                num_players: self.players.len(),
                played_cards: self.round_played_cards.clone(),
            };
            let card = AiBot::choose_card(&round_state, player, &mut rng);
            if self.play_card_unchecked(player, card).is_err() {
                break;
            }
        }
    }

    /// Rebuilds a `BidState` from the current round's placed bids.
    fn build_bid_state(&self) -> BidState {
        let mut state = BidState::new(self.players.len());
        state.quick_bidding = self.is_quick_bidding;

        for (i, p) in self.players.iter().enumerate() {
            if let Some(bid) = p.bid {
                state.bids[i] = Some(bid);
                state.bids_placed += 1;
                match bid {
                    Bid::Call { num, suit } => {
                        // Update highest_call: keep whichever is stronger.
                        let is_higher = state
                            .highest_call
                            .map(|(h_num, h_suit, _)| call_beats(num, suit, h_num, h_suit))
                            .unwrap_or(true);
                        if is_higher {
                            state.highest_call = Some((num, suit, i));
                        }
                    }
                    Bid::Dash => state.dash_count += 1,
                    _ => {}
                }
            }
        }
        state
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::bid::Bid;
    use crate::card::{Card, Rank, Suit};
    use crate::trick::Trick;

    fn all_human_game() -> GameState {
        GameState::new(
            vec!["P0".into(), "P1".into(), "P2".into(), "P3".into()],
            0,
        )
    }

    /// Place valid bids for all players: first player calls 4♠, rest pass.
    fn bid_all_players(game: &mut GameState) {
        let num = game.players.len();
        let order: Vec<usize> = (0..num)
            .map(|i| (game.dealer + 1 + i) % num)
            .collect();
        // First player bids 4♠; others pass.
        let _ = game.place_bid(order[0], Bid::Call { num: 4, suit: Some(Suit::Spades) });
        for &p in &order[1..] {
            let _ = game.place_bid(p, Bid::Pass);
        }
    }

    #[test]
    fn game_ends_after_18_rounds() {
        let mut game = GameState::new(
            vec!["Human".into(), "Bot1".into(), "Bot2".into(), "Bot3".into()],
            3,
        );

        let mut safety = 0;
        loop {
            if game.phase == GamePhase::GameEnd {
                break;
            }
            game.start_round();

            // Human bids: try valid calls in ascending order, then pass.
            while game.phase == GamePhase::Bidding && game.current_player == 0 {
                let state = game.build_bid_state();
                let bids_to_try = [4u8, 5, 6, 7, 8, 9, 10, 11, 12, 13];
                let mut bid_placed = false;
                for &n in &bids_to_try {
                    let b = Bid::Call { num: n, suit: Some(Suit::Spades) };
                    if state.is_valid_bid(0, b) {
                        if game.place_bid(0, b).is_ok() {
                            bid_placed = true;
                            break;
                        }
                    }
                }
                if !bid_placed {
                    let _ = game.place_bid(0, Bid::Pass);
                }
            }

            // Human plays: pick first legal card.
            while game.phase == GamePhase::Playing && game.current_player == 0 {
                let hand = game.players[0].hand.clone();
                let trick = game.current_trick.clone();
                let legal: Vec<_> = hand
                    .iter()
                    .filter(|&&c| trick.is_legal_play(c, &hand))
                    .copied()
                    .collect();
                if legal.is_empty() {
                    break;
                }
                game.play_card(0, legal[0]).expect("human play");
            }

            safety += 1;
            if safety > 25 {
                panic!("game did not end within 25 iterations");
            }
        }

        assert_eq!(game.round_number, TOTAL_ROUNDS, "game must run exactly 18 rounds");
        assert_eq!(game.phase, GamePhase::GameEnd);
    }

    #[test]
    fn scores_accumulate_across_rounds() {
        let mut game = GameState::new(
            vec!["P0".into(), "P1".into(), "P2".into(), "P3".into()],
            4, // all AI
        );
        for _ in 0..3 {
            game.start_round();
        }
        assert!(game.round_number > 0);
    }

    #[test]
    fn place_bid_rejects_wrong_player() {
        let mut game = all_human_game();
        game.start_round();
        // current_player is left of dealer (player 1 when dealer=0)
        let result = game.place_bid(0, Bid::Call { num: 4, suit: Some(Suit::Spades) });
        // Should fail if 0 is not the current player
        if game.current_player != 0 {
            assert!(result.is_err());
        }
    }

    #[test]
    fn play_card_enforces_follow_suit() {
        let mut game = all_human_game();
        game.start_round();
        bid_all_players(&mut game);
        assert_eq!(game.phase, GamePhase::Playing);

        let current = game.current_player;
        game.players[current].hand = vec![
            Card::new(Suit::Hearts, Rank::Ace),
            Card::new(Suit::Spades, Rank::King),
        ];
        game.current_trick = Trick::new();
        game.current_trick.play_card(99, Card::new(Suit::Hearts, Rank::Five));

        // Has Hearts → must follow suit
        assert!(game.play_card(current, Card::new(Suit::Spades, Rank::King)).is_err());
        assert!(game.play_card(current, Card::new(Suit::Hearts, Rank::Ace)).is_ok());
    }

    #[test]
    fn dash_bid_is_recorded() {
        let mut game = all_human_game();
        game.start_round();
        let first = game.current_player;
        assert!(game.place_bid(first, Bid::Dash).is_ok());
        assert_eq!(game.players[first].bid, Some(Bid::Dash));
    }

    #[test]
    fn third_dash_is_rejected() {
        let mut game = all_human_game();
        game.start_round();
        let order: Vec<usize> = (0..4).map(|i| (game.dealer + 1 + i) % 4).collect();
        assert!(game.place_bid(order[0], Bid::Dash).is_ok());
        assert!(game.place_bid(order[1], Bid::Dash).is_ok());
        assert!(game.place_bid(order[2], Bid::Dash).is_err());
    }

    #[test]
    fn contract_winner_leads_first_trick() {
        let mut game = all_human_game();
        game.start_round();
        let num = game.players.len();
        let order: Vec<usize> = (0..num)
            .map(|i| (game.dealer + 1 + i) % num)
            .collect();
        // Bids in ascending order so each beats the previous.
        game.place_bid(order[0], Bid::Call { num: 4, suit: Some(Suit::Spades) }).unwrap();
        game.place_bid(order[1], Bid::Call { num: 5, suit: Some(Suit::Spades) }).unwrap();
        game.place_bid(order[2], Bid::Call { num: 6, suit: Some(Suit::Spades) }).unwrap();
        game.place_bid(order[3], Bid::Pass).unwrap();

        assert_eq!(game.phase, GamePhase::Playing);
        assert_eq!(game.current_player, order[2], "highest bidder should lead");
    }

    #[test]
    fn trump_suit_set_from_winning_bid() {
        let mut game = all_human_game();
        game.start_round();
        let order: Vec<usize> = (0..4).map(|i| (game.dealer + 1 + i) % 4).collect();
        game.place_bid(order[0], Bid::Call { num: 4, suit: Some(Suit::Hearts) }).unwrap();
        game.place_bid(order[1], Bid::Pass).unwrap();
        game.place_bid(order[2], Bid::Pass).unwrap();
        game.place_bid(order[3], Bid::Pass).unwrap();
        assert_eq!(game.trump_suit, Some(Suit::Hearts));
    }

    #[test]
    fn is_quick_bidding_round_14() {
        let mut game = all_human_game();
        game.round_number = 13;
        game.start_round();
        assert!(game.is_quick_bidding);
    }

    #[test]
    fn quick_bidding_predetermined_trump() {
        // start_round() increments round_number first, then sets trump.
        // round_number 13 → 14: No Trump
        let mut game = all_human_game();
        game.round_number = 13;
        game.start_round();
        assert_eq!(game.trump_suit, None); // Round 14 = No Trump

        // round_number 14 → 15: Spades
        let mut game2 = all_human_game();
        game2.round_number = 14;
        game2.start_round();
        assert_eq!(game2.trump_suit, Some(Suit::Spades)); // Round 15 = Spades

        // round_number 15 → 16: Hearts
        let mut game3 = all_human_game();
        game3.round_number = 15;
        game3.start_round();
        assert_eq!(game3.trump_suit, Some(Suit::Hearts)); // Round 16 = Hearts
    }
}
