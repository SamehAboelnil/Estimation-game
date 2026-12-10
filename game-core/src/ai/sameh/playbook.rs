//! The fixed playbook of policy `playbook-v1` (count bias +1, no drift). It is the baseline
//! the search policy is measured against, and the default move the search must beat by a margin.
use crate::ai::eval::{best_trump, evaluate_hand};
use crate::{Action, Call, Card, PlayerView, Phase, Rank, Role, Suit, Trump};

/// Tricks added to the raw `evaluate_hand` count before estimating (measured, docs/sameh-the-bot.md).
pub const COUNT_BIAS: i16 = 1;

/// The playbook's action for this view, or `None` if it is not a decision phase.
pub fn playbook_action(view: &PlayerView) -> Option<Action> {
    let action = match view.phase {
        Phase::Dash { .. } => Action::DashDecision { dash: dash_shape(&view.hand) },
        Phase::Auction { .. } => auction_action(view),
        Phase::Confirm { .. } => confirm_action(view),
        Phase::Estimation { .. } => estimate_action(view),
        Phase::Playing { .. } => Action::Play { card: suggested_card(view)? },
        _ => return None,
    };
    if view.legal_actions.contains(&action) {
        Some(action)
    } else {
        None
    }
}

/// Raw count for a trump (the Expert counter).
pub fn rule_count(hand: &[Card], trump: Trump) -> u8 {
    evaluate_hand(hand, trump.suit()).trick_potential
}

fn auction_action(view: &PlayerView) -> Action {
    let (trump, n) = best_trump(&view.hand);
    if n < 4 {
        return Action::Pass;
    }
    let calls: Vec<Call> = view
        .legal_actions
        .iter()
        .filter_map(|a| match a {
            Action::Call { call } => Some(*call),
            _ => None,
        })
        .collect();
    if let Some(call) = calls.iter().copied().find(|c| c.trump == trump && c.num == n) {
        return Action::Call { call };
    }
    if let Some(call) = calls
        .iter()
        .copied()
        .filter(|c| c.trump == trump)
        .min_by_key(|c| (i16::from(c.num) - i16::from(n)).abs())
    {
        return Action::Call { call };
    }
    calls
        .into_iter()
        .min_by_key(|c| (i16::from(c.num) - i16::from(n)).unsigned_abs())
        .map_or(Action::Pass, |call| Action::Call { call })
}

fn confirm_action(view: &PlayerView) -> Action {
    let Some(high) = view.high_call else { return Action::Confirm };
    if rule_count(&view.hand, high.trump) > high.num {
        let raise = Action::Raise { num: high.num + 1 };
        if view.legal_actions.contains(&raise) {
            return raise;
        }
    }
    Action::Confirm
}

fn estimate_action(view: &PlayerView) -> Action {
    let trump = view.trump.or(view.preset_trump).unwrap_or(Trump::NoTrump);
    let raw = i16::from(rule_count(&view.hand, trump)) + COUNT_BIAS;
    let mut n = u8::try_from(raw.clamp(0, 13)).unwrap_or(0);
    if view.round == view.total_rounds && behind_leader(view) {
        n = n.saturating_add(1).min(13);
    }
    let num = view
        .legal_actions
        .iter()
        .filter_map(|a| match a {
            Action::Estimate { num, super_trump: None } => Some(*num),
            _ => None,
        })
        .min_by_key(|p| (i16::from(*p) - i16::from(n)).abs())
        .unwrap_or(n);
    Action::Estimate { num, super_trump: None }
}

fn behind_leader(view: &PlayerView) -> bool {
    let me = view.seats[view.seat.index()].score;
    view.seats.iter().any(|s| s.seat != view.seat && s.score > me)
}

fn legal_cards(view: &PlayerView) -> Vec<Card> {
    view.legal_actions
        .iter()
        .filter_map(|a| match a {
            Action::Play { card } => Some(*card),
            _ => None,
        })
        .collect()
}

fn suggested_card(view: &PlayerView) -> Option<Card> {
    let legal = legal_cards(view);
    if legal.len() <= 1 {
        return legal.first().copied();
    }
    let trump = view.trump.and_then(|t| t.suit());
    let me = &view.seats[view.seat.index()];
    let dasher = me.role == Some(Role::Dash) || me.dash == Some(true);
    let non_trump: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) != trump).collect();
    let pool: Vec<Card> = if non_trump.is_empty() { legal.clone() } else { non_trump };
    if dasher {
        let losers: Vec<Card> = pool.iter().copied().filter(|c| !beats_trick(*c, view, trump)).collect();
        return highest_card(&losers).or_else(|| lowest_card(&pool)).or(Some(legal[0]));
    }
    let target = me.estimate.unwrap_or(0);
    if me.tricks >= target {
        if view.current_trick.is_empty() {
            let rest = unseen(view);
            let not_master: Vec<Card> = pool
                .iter()
                .copied()
                .filter(|c| rest.iter().any(|r| r.suit == c.suit && r.rank > c.rank))
                .collect();
            return lowest_card(&not_master).or_else(|| lowest_card(&pool)).or(Some(legal[0]));
        }
        let losers: Vec<Card> = pool.iter().copied().filter(|c| !beats_trick(*c, view, trump)).collect();
        return lowest_card(&losers).or_else(|| lowest_card(&pool)).or(Some(legal[0]));
    }
    if view.current_trick.is_empty() {
        Some(lead_card(&legal, trump, &unseen(view)))
    } else {
        Some(follow_card(&legal, view, trump))
    }
}

/// Cards neither in the viewer's hand nor played this round.
pub fn unseen(view: &PlayerView) -> Vec<Card> {
    let gone = |c: &Card| {
        view.hand.contains(c)
            || view.current_trick.iter().any(|p| p.card == *c)
            || view.round_tricks.iter().any(|t| t.cards.iter().any(|p| p.card == *c))
    };
    all_cards().into_iter().filter(|c| !gone(c)).collect()
}

/// The whole deck.
pub fn all_cards() -> Vec<Card> {
    const RANKS: [Rank; 13] = [
        Rank::Two, Rank::Three, Rank::Four, Rank::Five, Rank::Six, Rank::Seven, Rank::Eight, Rank::Nine,
        Rank::Ten, Rank::Jack, Rank::Queen, Rank::King, Rank::Ace,
    ];
    [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs]
        .into_iter()
        .flat_map(|s| RANKS.into_iter().map(move |r| Card::new(s, r)))
        .collect()
}

fn beats_trick(card: Card, view: &PlayerView, trump: Option<Suit>) -> bool {
    let Some(first) = view.current_trick.first() else { return true };
    let led = first.card.suit;
    view.current_trick.iter().all(|p| trick_key(card, led, trump) > trick_key(p.card, led, trump))
}

fn trick_key(c: Card, led: Suit, trump: Option<Suit>) -> (u8, u8) {
    let rank = c.rank as u8;
    if trump == Some(c.suit) {
        (2, rank)
    } else if c.suit == led {
        (1, rank)
    } else {
        (0, rank)
    }
}

fn lowest_card(cards: &[Card]) -> Option<Card> {
    cards.iter().copied().min_by_key(|c| (c.rank as u8, c.suit as u8))
}

fn highest_card(cards: &[Card]) -> Option<Card> {
    cards.iter().copied().max_by_key(|c| (c.rank as u8, std::cmp::Reverse(c.suit as u8)))
}

fn lead_card(legal: &[Card], trump: Option<Suit>, rest: &[Card]) -> Card {
    if let Some(t) = trump {
        let mine: Vec<Card> = legal.iter().copied().filter(|c| c.suit == t).collect();
        if let Some(top) = highest_card(&mine) {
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
    if let Some(c) = highest_card(&masters) {
        return c;
    }
    let side: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) != trump).collect();
    lowest_card(&side).or_else(|| lowest_card(legal)).unwrap_or(legal[0])
}

fn follow_card(legal: &[Card], view: &PlayerView, trump: Option<Suit>) -> Card {
    let led = view.current_trick.first().map(|p| p.card.suit);
    let in_suit: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) == led).collect();
    let winners = |cs: &[Card]| -> Vec<Card> { cs.iter().copied().filter(|c| beats_trick(*c, view, trump)).collect() };
    if !in_suit.is_empty() {
        return lowest_card(&winners(&in_suit)).or_else(|| lowest_card(&in_suit)).unwrap_or(legal[0]);
    }
    let trumps: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) == trump).collect();
    if let Some(c) = lowest_card(&winners(&trumps)) {
        return c;
    }
    let side: Vec<Card> = legal.iter().copied().filter(|c| Some(c.suit) != trump).collect();
    lowest_card(&side).or_else(|| lowest_card(legal)).unwrap_or(legal[0])
}

/// Dash only with no ace, no king and no suit of five or more.
pub fn dash_shape(hand: &[Card]) -> bool {
    let ace = hand.iter().any(|c| c.rank == Rank::Ace);
    let king = hand.iter().any(|c| c.rank == Rank::King);
    let long = [Suit::Spades, Suit::Hearts, Suit::Diamonds, Suit::Clubs]
        .into_iter()
        .any(|s| hand.iter().filter(|c| c.suit == s).count() >= 5);
    !ace && !king && !long
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dash_shape_rules() {
        let h = |s: &[(Suit, Rank)]| s.iter().map(|(a, b)| Card::new(*a, *b)).collect::<Vec<_>>();
        assert!(dash_shape(&h(&[(Suit::Spades, Rank::Queen), (Suit::Hearts, Rank::Two)])));
        assert!(!dash_shape(&h(&[(Suit::Spades, Rank::Ace)])));
        assert!(!dash_shape(&h(&[(Suit::Spades, Rank::King)])));
    }

    #[test]
    fn deck_has_52_cards() {
        assert_eq!(all_cards().len(), 52);
    }
}
