use crate::card::Suit;
use serde::{Deserialize, Serialize};

/// Trump suit for a call bid. `None` = No Trump (Open ☀️), the strongest suit in the auction.
pub type TrumpChoice = Option<Suit>;

/// Bidding strength of a trump choice: lower value = stronger.
/// No Trump (`None`) = 0, Spades = 1, Hearts = 2, Diamonds = 3, Clubs = 4.
pub fn trump_strength(suit: TrumpChoice) -> u8 {
    match suit {
        None => 0,
        Some(s) => s.bidding_strength(),
    }
}

/// Returns `true` if `(new_num, new_suit)` outbids `(cur_num, cur_suit)` in the auction.
pub fn call_beats(
    new_num: u8,
    new_suit: TrumpChoice,
    cur_num: u8,
    cur_suit: TrumpChoice,
) -> bool {
    new_num > cur_num
        || (new_num == cur_num && trump_strength(new_suit) < trump_strength(cur_suit))
}

/// A player's bid for one round.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
pub enum Bid {
    /// Win exactly `num` tricks (4–13) with `suit` as trump (`None` = No Trump / Open ☀️).
    Call { num: u8, suit: TrumpChoice },
    /// Match the current leader's number and suit exactly — become their partner.
    With,
    /// Commit to winning zero tricks this round (max 2 per round).
    Dash,
    /// Pass — no bid this round.
    Pass,
}

/// Tracks all bids placed in the current round and validates new ones.
#[derive(Debug, Clone)]
pub struct BidState {
    /// Bids indexed by player. `None` = not yet bid.
    pub bids: Vec<Option<Bid>>,
    pub num_players: usize,
    pub bids_placed: usize,
    pub dash_count: u32,
    /// Current highest call: (num, suit, player_index).
    pub highest_call: Option<(u8, TrumpChoice, usize)>,
    /// Quick-bidding mode (rounds 14–18): no auction, players just estimate.
    /// Minimum call drops to 1, no "must beat" requirement.
    pub quick_bidding: bool,
}

impl BidState {
    pub fn new(num_players: usize) -> Self {
        Self {
            bids: vec![None; num_players],
            num_players,
            bids_placed: 0,
            dash_count: 0,
            highest_call: None,
            quick_bidding: false,
        }
    }

    /// Returns `true` if `bid` is valid for `player` at this point in the auction.
    ///
    /// Rules enforced:
    /// - Player must not have already bid.
    /// - `Call`: num in range; must beat current highest (normal) / any 1–13 (quick); total ≠ 13 if last bidder.
    /// - `With`: requires an existing highest call (normal bidding only); total ≠ 13 if last bidder.
    /// - `Dash`: at most 2 per round; not allowed in quick-bidding rounds.
    /// - `Pass`: always valid.
    pub fn is_valid_bid(&self, player: usize, bid: Bid) -> bool {
        if player >= self.num_players || self.bids[player].is_some() {
            return false;
        }
        match bid {
            Bid::Call { num, suit } => {
                let min = if self.quick_bidding { 1 } else { 4 };
                if num < min || num > 13 {
                    return false;
                }
                if !self.quick_bidding {
                    if let Some((h_num, h_suit, _)) = self.highest_call {
                        if !call_beats(num, suit, h_num, h_suit) {
                            return false;
                        }
                    }
                }
                // Last bidder: total of all bids must not equal 13.
                if self.bids_placed == self.num_players - 1
                    && self.effective_total() + num as u32 == 13
                {
                    return false;
                }
                true
            }
            Bid::With => {
                if self.quick_bidding || self.highest_call.is_none() {
                    return false;
                }
                // Last bidder: total must not equal 13.
                if self.bids_placed == self.num_players - 1 {
                    let with_num = self.highest_call.map(|(n, _, _)| n as u32).unwrap_or(0);
                    if self.effective_total() + with_num == 13 {
                        return false;
                    }
                }
                true
            }
            Bid::Dash => !self.quick_bidding && self.dash_count < 2,
            Bid::Pass => true,
        }
    }

    /// Records a bid for `player`. Panics in debug mode if the bid is invalid.
    pub fn place_bid(&mut self, player: usize, bid: Bid) {
        debug_assert!(self.is_valid_bid(player, bid), "attempted to place invalid bid");
        self.bids[player] = Some(bid);
        self.bids_placed += 1;
        match bid {
            Bid::Call { num, suit } => {
                // A valid Call always beats the previous highest (enforced by is_valid_bid).
                self.highest_call = Some((num, suit, player));
            }
            Bid::Dash => self.dash_count += 1,
            _ => {}
        }
    }

    /// Returns `true` when all players have placed a bid.
    pub fn all_bids_placed(&self) -> bool {
        self.bids_placed == self.num_players
    }

    /// Effective numeric bid for a player (resolves `With` to the highest call's number).
    pub fn effective_bid(&self, player: usize) -> u8 {
        match self.bids[player] {
            Some(Bid::Call { num, .. }) => num,
            Some(Bid::With) => self.highest_call.map(|(n, _, _)| n).unwrap_or(0),
            _ => 0,
        }
    }

    /// Effective trump for a player (resolves `With` to the highest call's suit).
    pub fn effective_trump(&self, player: usize) -> TrumpChoice {
        match self.bids[player] {
            Some(Bid::Call { suit, .. }) => suit,
            Some(Bid::With) => self.highest_call.map(|(_, s, _)| s).unwrap_or(None),
            _ => None,
        }
    }

    /// Sum of all effective bids placed so far.
    pub fn effective_total(&self) -> u32 {
        (0..self.num_players)
            .map(|i| self.effective_bid(i) as u32)
            .sum()
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::card::Suit;

    fn call(num: u8) -> Bid {
        Bid::Call { num, suit: Some(Suit::Spades) }
    }

    #[test]
    fn minimum_call_is_4() {
        let state = BidState::new(4);
        assert!(!state.is_valid_bid(0, Bid::Call { num: 3, suit: Some(Suit::Spades) }));
        assert!(state.is_valid_bid(0, call(4)));
    }

    #[test]
    fn call_must_beat_current_highest() {
        let mut state = BidState::new(4);
        state.place_bid(0, call(5));
        // Same num + same suit does not beat 5♠
        assert!(!state.is_valid_bid(1, call(5)));
        // Same num with stronger suit (NoTrump) beats 5♠
        assert!(state.is_valid_bid(1, Bid::Call { num: 5, suit: None }));
        // Higher num always beats
        assert!(state.is_valid_bid(1, call(6)));
    }

    #[test]
    fn total_cannot_equal_13_last_bidder() {
        let mut state = BidState::new(4);
        state.place_bid(0, call(4));
        state.place_bid(1, Bid::Pass);
        state.place_bid(2, Bid::Pass);
        // Last bidder: total so far = 4; calling 9 would make total = 13 → rejected
        assert!(!state.is_valid_bid(3, call(9)));
        // 4 + 8 = 12 → valid; 4 + 10 = 14 → valid
        assert!(state.is_valid_bid(3, call(8)));
        assert!(state.is_valid_bid(3, call(10)));
    }

    #[test]
    fn with_requires_existing_call() {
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

    #[test]
    fn dash_limited_to_two() {
        let mut state = BidState::new(4);
        state.place_bid(0, Bid::Dash);
        state.place_bid(1, Bid::Dash);
        assert!(!state.is_valid_bid(2, Bid::Dash));
    }

    #[test]
    fn pass_is_always_valid() {
        let state = BidState::new(4);
        assert!(state.is_valid_bid(0, Bid::Pass));
    }

    #[test]
    fn suit_strength_ordering() {
        assert!(trump_strength(None) < trump_strength(Some(Suit::Spades)));
        assert!(trump_strength(Some(Suit::Spades)) < trump_strength(Some(Suit::Hearts)));
        assert!(trump_strength(Some(Suit::Hearts)) < trump_strength(Some(Suit::Diamonds)));
        assert!(trump_strength(Some(Suit::Diamonds)) < trump_strength(Some(Suit::Clubs)));
    }

    #[test]
    fn quick_bidding_allows_low_calls() {
        let mut state = BidState::new(4);
        state.quick_bidding = true;
        assert!(state.is_valid_bid(0, Bid::Call { num: 1, suit: Some(Suit::Hearts) }));
        assert!(state.is_valid_bid(0, Bid::Call { num: 2, suit: Some(Suit::Hearts) }));
        assert!(!state.is_valid_bid(0, Bid::Dash));
        assert!(!state.is_valid_bid(0, Bid::With));
    }
}
