//! Hex helpers for deal seeds (shared by the WASM wrapper and, later, commit-reveal).
use crate::error::GameError;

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
