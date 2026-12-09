//! Auction helpers.
use crate::round::RoundState;
use crate::types::{Call, Seat, Trump};

/// First seat at or after `from` (play order) that is not a dasher.
pub(crate) fn first_non_dasher(r: &RoundState, from: Seat) -> Seat {
    if r.is_dasher(from) {
        r.next_nd(from)
    } else {
        from
    }
}

/// Next seat to act in the auction after `actor`: non-dasher, not passed, not the leader.
pub(crate) fn next_bidder(r: &RoundState, actor: Seat) -> Option<Seat> {
    let leader = r.high.map(|(s, _)| s);
    let mut c = actor;
    for _ in 0..3 {
        c = c.next();
        if !r.is_dasher(c) && !r.passed[c.index()] && Some(c) != leader {
            return Some(c);
        }
    }
    None
}

/// Whether `call` is a well-formed call number.
pub(crate) fn call_in_range(call: &Call) -> bool {
    (4..=13).contains(&call.num)
}

/// Every call that beats `high` (or every legal opening call).
pub(crate) fn beating_calls(high: Option<Call>) -> Vec<Call> {
    let trumps = [
        Trump::Clubs,
        Trump::Diamonds,
        Trump::Hearts,
        Trump::Spades,
        Trump::NoTrump,
    ];
    let mut v = Vec::new();
    for num in 4..=13u8 {
        for trump in trumps {
            let c = Call { num, trump };
            if high.is_none_or(|h| c > h) {
                v.push(c);
            }
        }
    }
    v
}
