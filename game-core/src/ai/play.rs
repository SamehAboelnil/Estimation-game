//! Card play strategy (M2-T3), ported from `legacy::ai::choose_card`.
//!
//! Dasher: never trump in off-suit, dump the highest non-winning card. Target met: duck with the
//! lowest non-trump. Otherwise lead a master card or follow with the cheapest winner. Unseen
//! cards are derived from the view only (own hand, current trick, completed tricks).
use crate::action::Action;
use crate::card::{Card, Rank, Suit};
use crate::types::{PlayedCard, Role};
use crate::view::PlayerView;

const SUITS: [Suit; 4] = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs];
const RANKS: [Rank; 13] = [
    Rank::Two, Rank::Three, Rank::Four, Rank::Five, Rank::Six, Rank::Seven, Rank::Eight,
    Rank::Nine, Rank::Ten, Rank::Jack, Rank::Queen, Rank::King, Rank::Ace,
];

/// Chooses a card to play. Always returns a legal action when one exists.
pub(crate) fn card(view: &PlayerView) -> Action {
    let legal: Vec<Card> = view
        .legal_actions
        .iter()
        .filter_map(|a| match a {
            Action::Play { card } => Some(*card),
            _ => None,
        })
        .collect();
    match choose(view, &legal) {
        Some(c) => Action::Play { card: c },
        None => super::first_legal(view),
    }
}

/// Cards that no one has played and the viewer does not hold.
fn unseen(view: &PlayerView) -> Vec<Card> {
    let played = |c: &Card| {
        view.hand.contains(c)
            || view.current_trick.iter().any(|p| p.card == *c)
            || view.round_tricks.iter().any(|t| t.cards.iter().any(|p| p.card == *c))
    };
    SUITS
        .iter()
        .flat_map(|&s| RANKS.iter().map(move |&r| Card::new(s, r)))
        .filter(|c| !played(c))
        .collect()
}

/// Would `card` beat every card currently in the trick (true when leading)?
fn would_win(card: Card, trick: &[PlayedCard], trump: Option<Suit>) -> bool {
    let Some(first) = trick.first() else { return true };
    let led = first.card.suit;
    trick.iter().all(|p| {
        let (ct, pt) = (Some(card.suit) == trump, Some(p.card.suit) == trump);
        match (ct, pt) {
            (true, false) => true,
            (false, true) => false,
            (true, true) => card.rank > p.card.rank,
            (false, false) => match (card.suit == led, p.card.suit == led) {
                (true, false) => true,
                (false, true) => false,
                (false, false) => false,
                (true, true) => card.rank > p.card.rank,
            },
        }
    })
}

fn lowest(cards: &[Card]) -> Option<Card> {
    cards.iter().copied().min_by_key(|c| (c.rank, c.suit as u8))
}

fn highest(cards: &[Card]) -> Option<Card> {
    cards.iter().copied().max_by_key(|c| (c.rank, std::cmp::Reverse(c.suit as u8)))
}

fn choose(view: &PlayerView, legal: &[Card]) -> Option<Card> {
    if legal.len() <= 1 {
        return legal.first().copied();
    }
    let trump = view.trump.and_then(|t| t.suit());
    let me = view.seats.get(view.seat.index());
    let dasher = me.is_some_and(|s| s.role == Some(Role::Dash) || s.dash == Some(true));
    let non_trump: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) != trump).collect();
    let pool: &[Card] = if non_trump.is_empty() { legal } else { &non_trump };

    if dasher {
        let losers: Vec<Card> =
            pool.iter().copied().filter(|&c| !would_win(c, &view.current_trick, trump)).collect();
        return highest(&losers).or_else(|| lowest(pool));
    }
    let target = me.and_then(|s| s.estimate).unwrap_or(0);
    let won = me.map_or(0, |s| s.tricks);
    if won >= target {
        return lowest(pool);
    }
    let rest = unseen(view);
    if view.current_trick.is_empty() {
        Some(lead(legal, trump, &rest))
    } else {
        Some(follow(legal, view, trump))
    }
}

fn lead(legal: &[Card], trump: Option<Suit>, rest: &[Card]) -> Card {
    if let Some(t) = trump {
        let mine: Vec<Card> = legal.iter().copied().filter(|c| c.suit == t).collect();
        if let Some(top) = highest(&mine) {
            if !rest.iter().any(|r| r.suit == t && r.rank > top.rank) {
                return top;
            }
        }
    }
    let masters: Vec<Card> = legal
        .iter()
        .copied()
        .filter(|c| Some(c.suit) != trump)
        .filter(|c| !rest.iter().any(|r| r.suit == c.suit && r.rank > c.rank))
        .collect();
    highest(&masters).or_else(|| highest(legal)).unwrap_or(legal[0])
}

fn follow(legal: &[Card], view: &PlayerView, trump: Option<Suit>) -> Card {
    let led = view.current_trick.first().map(|p| p.card.suit);
    let in_suit: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) == led).collect();
    let winners = |cs: &[Card]| -> Vec<Card> {
        cs.iter().copied().filter(|&c| would_win(c, &view.current_trick, trump)).collect()
    };
    if !in_suit.is_empty() {
        return lowest(&winners(&in_suit)).or_else(|| lowest(&in_suit)).unwrap_or(legal[0]);
    }
    let trumps: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) == trump).collect();
    if let Some(c) = lowest(&winners(&trumps)) {
        return c;
    }
    // Cannot win: discard the lowest side card rather than waste a trump.
    let side: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) != trump).collect();
    lowest(&side).or_else(|| lowest(legal)).unwrap_or(legal[0])
}
