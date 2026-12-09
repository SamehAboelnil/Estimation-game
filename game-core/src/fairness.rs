//! Hex helpers for deal seeds (shared by the WASM wrapper and, later, commit-reveal).
use crate::card::{sort_hand, Card};
use crate::error::GameError;
use crate::rng::deal;
use crate::types::{CompletedTrick, Seat};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};

/// Lowercase hex SHA-256 of the 32 seed bytes.
pub fn commitment(seed: &[u8; 32]) -> String {
    to_hex(&Sha256::digest(seed))
}

/// What a client can check after the reveal.
#[cfg_attr(feature = "ts", derive(ts_rs::TS))]
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
pub struct DealAudit {
    /// sha256(seed) equals the commitment received at the deal.
    pub commitment_ok: bool,
    /// `deal(seed)[seat]` equals the hand the client saw at the deal (`None` if not captured).
    pub hand_ok: Option<bool>,
    /// Every card in `tricks` was in `deal(seed)` of the seat that played it.
    pub plays_ok: bool,
}

/// Re-deals from `seed` (AD15 shuffle) and checks it against what the client observed.
pub fn audit_deal(
    seed: &[u8; 32],
    commitment_seen: &str,
    seat: Seat,
    hand_at_deal: Option<&[Card]>,
    tricks: &[CompletedTrick],
) -> DealAudit {
    let hands = deal(*seed);
    let commitment_ok = commitment(seed) == commitment_seen;
    let hand_ok = hand_at_deal.map(|h| {
        let mut seen = h.to_vec();
        sort_hand(&mut seen);
        seen == hands[seat.index()]
    });
    let plays_ok = tricks
        .iter()
        .flat_map(|t| t.cards.iter())
        .all(|p| hands[p.seat.index()].contains(&p.card));
    DealAudit { commitment_ok, hand_ok, plays_ok }
}

/// Parses a 64-character hex string (either case) into a 32-byte seed.
/// Anything else fails with [`GameError::InvalidSeed`].
pub fn seed_from_hex(s: &str) -> Result<[u8; 32], GameError> {
    let b = s.as_bytes();
    if b.len() != 64 {
        return Err(GameError::InvalidSeed);
    }
    let mut out = [0u8; 32];
    for (i, pair) in b.chunks(2).enumerate() {
        let hi = nibble(pair[0])?;
        let lo = nibble(pair[1])?;
        out[i] = (hi << 4) | lo;
    }
    Ok(out)
}

fn nibble(c: u8) -> Result<u8, GameError> {
    match c {
        b'0'..=b'9' => Ok(c - b'0'),
        b'a'..=b'f' => Ok(c - b'a' + 10),
        b'A'..=b'F' => Ok(c - b'A' + 10),
        _ => Err(GameError::InvalidSeed),
    }
}

/// Lowercase hex encoding of `b`.
pub fn to_hex(b: &[u8]) -> String {
    const DIGITS: &[u8; 16] = b"0123456789abcdef";
    let mut s = String::with_capacity(b.len() * 2);
    for &x in b {
        s.push(char::from(DIGITS[usize::from(x >> 4)]));
        s.push(char::from(DIGITS[usize::from(x & 15)]));
    }
    s
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn round_trips() {
        let mut seed = [0u8; 32];
        for (i, b) in seed.iter_mut().enumerate() {
            *b = (i as u8).wrapping_mul(37).wrapping_add(11);
        }
        let hex = to_hex(&seed);
        assert_eq!(hex.len(), 64);
        assert_eq!(seed_from_hex(&hex), Ok(seed));
        assert_eq!(seed_from_hex(&hex.to_uppercase()), Ok(seed));
    }

    #[test]
    fn rejects_bad_input() {
        assert_eq!(seed_from_hex(&"a".repeat(63)), Err(GameError::InvalidSeed));
        assert_eq!(seed_from_hex(&"a".repeat(65)), Err(GameError::InvalidSeed));
        assert_eq!(seed_from_hex(&format!("{}g", "a".repeat(63))), Err(GameError::InvalidSeed));
        assert_eq!(seed_from_hex(&format!("{}é", "a".repeat(62))), Err(GameError::InvalidSeed));
    }
}

#[cfg(test)]
mod commitment_tests {
    use super::*;

    #[test]
    fn commitment_known_vector() {
        // Independent: node crypto sha256 of 32 bytes of 0x07.
        assert_eq!(
            commitment(&[7; 32]),
            "4bb06f8e4e3a7715d201d573d0aa423762e55dabd61a2c02278fa56cc6d294e0"
        );
    }
}
