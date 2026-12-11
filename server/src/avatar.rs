//! Player avatars (PLAY2 P2.1, AD60c): a face and a colour id. The default is computed
//! from the account id and never stored.
use serde::{Deserialize, Serialize};
use serde_json::Value;
use ts_rs::TS;
use uuid::Uuid;

/// Number of faces.
pub const FACES: u8 = 24;
/// Number of colours.
pub const COLORS: u8 = 12;

/// An avatar choice: `face` is `0..=23`, `color` is `0..=11`.
#[derive(TS, Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)]
#[serde(deny_unknown_fields)]
pub struct Avatar {
    /// Face id, `0..=23`.
    pub face: u8,
    /// Colour id, `0..=11`.
    pub color: u8,
}

/// Strict parse: both ids in range and no other keys. `None` for anything else.
pub fn parse(v: &Value) -> Option<Avatar> {
    let a: Avatar = serde_json::from_value(v.clone()).ok()?;
    (a.face < FACES && a.color < COLORS).then_some(a)
}

/// The stored avatar if `config` parses, else the stable default for `id`.
pub fn of(config: &Value, id: Uuid) -> Avatar {
    parse(config).unwrap_or_else(|| {
        let b = id.as_bytes();
        Avatar { face: b[0] % FACES, color: b[1] % COLORS }
    })
}

/// Avatars of many accounts in one query; an account that is missing gets its computed default.
pub async fn lookup(pool: &sqlx::PgPool, ids: &[Uuid]) -> sqlx::Result<std::collections::HashMap<Uuid, Avatar>> {
    let rows = sqlx::query!("SELECT id, avatar_config FROM users WHERE id = ANY($1)", ids).fetch_all(pool).await?;
    let mut map: std::collections::HashMap<Uuid, Avatar> =
        rows.into_iter().map(|r| (r.id, of(&r.avatar_config, r.id))).collect();
    for id in ids {
        map.entry(*id).or_insert_with(|| of(&Value::Null, *id));
    }
    Ok(map)
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn parse_is_strict() {
        assert_eq!(parse(&json!({"face":23,"color":11})), Some(Avatar { face: 23, color: 11 }));
        assert_eq!(parse(&json!({"face":24,"color":0})), None);
        assert_eq!(parse(&json!({"face":0,"color":12})), None);
        assert_eq!(parse(&json!({"face":0,"color":0,"x":1})), None);
        assert_eq!(parse(&json!({"face":-1,"color":0})), None);
        assert_eq!(parse(&json!({"face":0})), None);
        assert_eq!(parse(&json!({})), None);
        assert_eq!(parse(&json!("x")), None);
    }

    #[test]
    fn default_is_stable_and_in_range() {
        let id = Uuid::from_bytes([200, 100, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]);
        let a = of(&json!({}), id);
        assert_eq!(a, Avatar { face: 200 % 24, color: 100 % 12 });
        assert_eq!(a, of(&json!({"face":99}), id));
        let set = of(&json!({"face":3,"color":4}), id);
        assert_eq!(set, Avatar { face: 3, color: 4 });
    }
}
