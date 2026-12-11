//! One results model for club rank and the weekly tournament (AD54).
//!
//! A ranking is a set of finished games matching a filter, turned into points by place.
//! Nothing is stored twice: totals are computed on read by the pure [`rank`].
use crate::avatar::{self, Avatar};
use chrono::{DateTime, Utc};
use serde::Serialize;
use sqlx::PgPool;
use std::collections::HashMap;
use ts_rs::TS;
use uuid::Uuid;

/// `games.event` value of a weekly-tournament game.
pub const WEEKLY: &str = "weekly";

/// What a room's games count toward.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum GameTag {
    /// An ordinary game: counts toward nothing.
    #[default]
    None,
    /// A game played at a club's table.
    Club(Uuid),
    /// A weekly-tournament game.
    Weekly,
}

/// One human's result in a finished game.
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Placing {
    /// The account.
    pub user_id: Uuid,
    /// Place 1..=4, shared by tied seats (they all hold the best place of the group).
    pub place: i16,
    /// How many seats share this place (1 when alone).
    pub tied: i16,
    /// Final score.
    pub score: i32,
    /// Explicitly left before the end (D27).
    pub left_early: bool,
}

/// Places among all four seats, bots included. Equal scores share the best place.
/// An early leaver (D27) is always place 4, tied 1; other players' places are unchanged.
/// `humans`: (user, seat index, left_early). A seat index outside `scores` scores 0.
pub fn placings(scores: &[i32], humans: &[(Uuid, usize, bool)]) -> Vec<Placing> {
    let score_of = |i: usize| scores.get(i).copied().unwrap_or(0);
    humans
        .iter()
        .map(|&(user_id, idx, left_early)| {
            let s = score_of(idx);
            let seats = scores.len().max(4);
            let better = (0..seats).filter(|&j| j != idx && score_of(j) > s).count();
            let same = (0..seats).filter(|&j| j != idx && score_of(j) == s).count();
            let (place, tied) = if left_early { (4, 1) } else { (better + 1, same + 1) };
            Placing { user_id, place: place as i16, tied: tied as i16, score: s, left_early }
        })
        .collect()
}

/// Tags the games row and adds its players. Call in the transaction that inserted the row, only when it inserted.
///
/// For `Club(id)` the club row is first locked `FOR KEY SHARE`: a club deleted mid-game then
/// leaves `club_id` NULL instead of failing the insert and losing everyone's result.
pub async fn record(
    tx: &mut sqlx::PgConnection,
    game_id: Uuid,
    tag: GameTag,
    started_at: DateTime<Utc>,
    placings: &[Placing],
) -> sqlx::Result<()> {
    let club_id = match tag {
        GameTag::Club(id) => {
            sqlx::query_scalar!("SELECT id FROM clubs WHERE id = $1 FOR KEY SHARE", id)
                .fetch_optional(&mut *tx)
                .await?
        }
        _ => None,
    };
    let event = matches!(tag, GameTag::Weekly).then_some(WEEKLY);
    sqlx::query!(
        "UPDATE games SET started_at = $2, event = $3, club_id = $4 WHERE id = $1",
        game_id,
        started_at,
        event,
        club_id,
    )
    .execute(&mut *tx)
    .await?;
    for p in placings {
        sqlx::query!(
            r#"INSERT INTO game_players (game_id, user_id, place, tied, score, left_early)
               VALUES ($1, $2, $3, $4, $5, $6)
               ON CONFLICT (game_id, user_id) DO NOTHING"#,
            game_id,
            p.user_id,
            p.place,
            p.tied,
            p.score,
            p.left_early,
        )
        .execute(&mut *tx)
        .await?;
    }
    Ok(())
}

/// How tournament ties in points are broken.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Order {
    /// Points, then more wins, then fewer games.
    Wins,
    /// Points, then the summed score of counted games, then the best place.
    Score,
}

/// Points per place, how many games count, and the tie-break.
#[derive(Clone, Copy, Debug)]
pub struct Rule {
    /// Points for places 1..=4.
    pub points: [i32; 4],
    /// Only a player's best N games count; `None` = all.
    pub best_of: Option<usize>,
    /// Tie-break after points.
    pub order: Order,
}

/// Club rank: 3/2/1/0, all games, ordered by wins.
pub const CLUB_RULE: Rule = Rule { points: [3, 2, 1, 0], best_of: None, order: Order::Wins };
/// Weekly tournament: 10/6/3/1, best three games, ordered by score.
pub const WEEKLY_RULE: Rule = Rule { points: [10, 6, 3, 1], best_of: Some(3), order: Order::Score };

/// One human's result in one finished game, as read for ranking.
#[derive(Clone, Debug)]
pub struct ResultRow {
    /// The account.
    pub user_id: Uuid,
    /// Current username.
    pub username: String,
    /// Place 1..=4.
    pub place: i16,
    /// Seats sharing the place.
    pub tied: i16,
    /// Final score.
    pub score: i32,
}

/// One line of a ranking table.
#[derive(Clone, Debug, PartialEq, Serialize, serde::Deserialize, TS)]
pub struct BoardRow {
    /// 1-based; players equal on every key share a rank.
    pub rank: u32,
    /// The account.
    pub user_id: Uuid,
    /// Current username.
    pub username: String,
    /// Avatar; `rank` fills the computed default, `with_avatars` the real one.
    pub avatar: Avatar,
    /// All finished games.
    pub games: u32,
    /// Counted games won (place 1, shared or not).
    pub wins: u32,
    /// Points of the counted games.
    pub points: f64,
    /// Summed score of the counted games.
    pub score: i32,
}

struct Acc {
    username: String,
    /// (twelfths of points, score, place) per game.
    games: Vec<(i64, i32, i16)>,
}

/// Points of one game in twelfths: the shared places averaged, exactly (`tied` divides 12).
fn twelfths(rule: &Rule, place: i16, tied: i16) -> i64 {
    let tied = i64::from(tied.clamp(1, 4));
    let first = usize::try_from(place.clamp(1, 4) - 1).unwrap_or(0);
    let sum: i64 = (first..(first + tied as usize).min(4)).map(|i| i64::from(rule.points[i])).sum();
    12 * sum / tied
}

/// Pure: groups, scores, orders, shares ranks on full ties. Best-of picks by points, then score.
/// `games` is all finished games; `points`, `score` and the best place use the counted ones.
/// Order is points, then the rule's [`Order`]. Points are added in exact twelfths.
pub fn rank(rows: &[ResultRow], rule: &Rule) -> Vec<BoardRow> {
    let mut by_user: HashMap<Uuid, Acc> = HashMap::new();
    for r in rows {
        by_user
            .entry(r.user_id)
            .or_insert_with(|| Acc { username: r.username.clone(), games: Vec::new() })
            .games
            .push((twelfths(rule, r.place, r.tied), r.score, r.place));
    }
    // (sort key, tie-free identity, row without rank)
    let mut out: Vec<((i64, i64, i64), BoardRow)> = by_user
        .into_iter()
        .map(|(user_id, mut acc)| {
            let total = acc.games.len();
            acc.games.sort_by(|a, b| (b.0, b.1).cmp(&(a.0, a.1)));
            let counted = &acc.games[..rule.best_of.map_or(total, |n| n.min(total))];
            let pts: i64 = counted.iter().map(|g| g.0).sum();
            let score: i32 = counted.iter().map(|g| g.1).sum();
            let wins = counted.iter().filter(|g| g.2 == 1).count() as u32;
            let best = counted.iter().map(|g| i64::from(g.2)).min().unwrap_or(4);
            let key = match rule.order {
                Order::Wins => (-pts, -i64::from(wins), total as i64),
                Order::Score => (-pts, -i64::from(score), best),
            };
            let row = BoardRow {
                rank: 0,
                user_id,
                avatar: avatar::of(&serde_json::Value::Null, user_id),
                username: acc.username,
                games: total as u32,
                wins,
                points: pts as f64 / 12.0,
                score,
            };
            (key, row)
        })
        .collect();
    out.sort_by(|a, b| a.0.cmp(&b.0).then_with(|| a.1.username.cmp(&b.1.username)).then(a.1.user_id.cmp(&b.1.user_id)));
    let mut prev: Option<(i64, i64, i64)> = None;
    let mut rank = 0u32;
    out.into_iter()
        .enumerate()
        .map(|(i, (key, mut row))| {
            if prev != Some(key) {
                rank = i as u32 + 1;
                prev = Some(key);
            }
            row.rank = rank;
            row
        })
        .collect()
}

/// Replaces the default avatars of a board with the accounts' own.
pub async fn with_avatars(pool: &PgPool, rows: &mut [BoardRow]) -> sqlx::Result<()> {
    let ids: Vec<Uuid> = rows.iter().map(|r| r.user_id).collect();
    let map = avatar::lookup(pool, &ids).await?;
    for r in rows.iter_mut() {
        if let Some(a) = map.get(&r.user_id) {
            r.avatar = *a;
        }
    }
    Ok(())
}

/// Club games that count: not voided, at least two humans; current live members only.
/// Bots, `sim_*` and deleted accounts are excluded by the `ranked_users` view.
pub async fn club_rows(pool: &PgPool, club: Uuid) -> sqlx::Result<Vec<ResultRow>> {
    let rows = sqlx::query!(
        r#"SELECT gp.user_id AS "user_id!", u.username AS "username!",
                  gp.place AS "place!", gp.tied AS "tied!", gp.score AS "score!"
           FROM games g
           JOIN game_players gp ON gp.game_id = g.id
           JOIN ranked_users u ON u.id = gp.user_id
           JOIN club_members cm ON cm.club_id = g.club_id AND cm.user_id = gp.user_id
                                AND cm.status IN ('owner', 'member')
           WHERE g.club_id = $1 AND g.void_reason IS NULL
             AND (SELECT count(*) FROM game_players x WHERE x.game_id = g.id) >= 2"#,
        club
    )
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| ResultRow { user_id: r.user_id, username: r.username, place: r.place, tied: r.tied, score: r.score })
        .collect())
}

/// Weekly games: not voided, `from <= started_at < to`, `created_at <= finish_by` (created_at = when it finished).
pub async fn weekly_rows(
    pool: &PgPool,
    from: DateTime<Utc>,
    to: DateTime<Utc>,
    finish_by: DateTime<Utc>,
) -> sqlx::Result<Vec<ResultRow>> {
    let rows = sqlx::query!(
        r#"SELECT gp.user_id AS "user_id!", u.username AS "username!",
                  gp.place AS "place!", gp.tied AS "tied!", gp.score AS "score!"
           FROM games g
           JOIN game_players gp ON gp.game_id = g.id
           JOIN ranked_users u ON u.id = gp.user_id
           WHERE g.event = 'weekly' AND g.void_reason IS NULL
             AND g.started_at >= $1 AND g.started_at < $2 AND g.created_at <= $3"#,
        from,
        to,
        finish_by
    )
    .fetch_all(pool)
    .await?;
    Ok(rows
        .into_iter()
        .map(|r| ResultRow { user_id: r.user_id, username: r.username, place: r.place, tied: r.tied, score: r.score })
        .collect())
}

#[cfg(test)]
mod tests {
    use super::*;

    fn ids(n: usize) -> Vec<Uuid> {
        (0..n).map(|_| Uuid::new_v4()).collect()
    }

    fn places(scores: &[i32], left: &[bool]) -> Vec<(i16, i16)> {
        let u = ids(scores.len());
        let humans: Vec<_> = u.iter().enumerate().map(|(i, id)| (*id, i, left[i])).collect();
        placings(scores, &humans).iter().map(|p| (p.place, p.tied)).collect()
    }

    #[test]
    fn no_tie() {
        assert_eq!(places(&[10, 40, 30, 20], &[false; 4]), vec![(4, 1), (1, 1), (2, 1), (3, 1)]);
    }

    #[test]
    fn two_tied_first_and_two_tied_middle() {
        assert_eq!(places(&[40, 40, 10, 5], &[false; 4]), vec![(1, 2), (1, 2), (3, 1), (4, 1)]);
        assert_eq!(places(&[40, 20, 20, 5], &[false; 4]), vec![(1, 1), (2, 2), (2, 2), (4, 1)]);
    }

    #[test]
    fn three_and_four_tied() {
        assert_eq!(places(&[7, 7, 7, 1], &[false; 4]), vec![(1, 3), (1, 3), (1, 3), (4, 1)]);
        assert_eq!(places(&[0, 0, 0, 0], &[false; 4]), vec![(1, 4); 4]);
        assert_eq!(places(&[5, 1, 1, 1], &[false; 4]), vec![(1, 1), (2, 3), (2, 3), (2, 3)]);
    }

    #[test]
    fn leaver_with_top_score_is_fourth_and_others_keep_places() {
        let p = places(&[90, 40, 30, 20], &[true, false, false, false]);
        assert_eq!(p, vec![(4, 1), (2, 1), (3, 1), (4, 1)]);
    }

    fn row(u: Uuid, name: &str, place: i16, tied: i16, score: i32) -> ResultRow {
        ResultRow { user_id: u, username: name.into(), place, tied, score }
    }

    #[test]
    fn weekly_two_tied_first_get_eight_each() {
        let u = ids(2);
        let b = rank(&[row(u[0], "a", 1, 2, 10), row(u[1], "b", 1, 2, 10)], &WEEKLY_RULE);
        assert_eq!(b[0].points, 8.0);
        assert_eq!(b[1].points, 8.0);
        assert_eq!((b[0].rank, b[1].rank), (1, 1));
    }

    #[test]
    fn best_of_three_keeps_22_of_ten_one_six_three_six() {
        let u = Uuid::new_v4();
        let rows = [(1, 10), (4, 1), (2, 6), (3, 3), (2, 6)]
            .iter()
            .map(|&(place, _)| row(u, "a", place, 1, 100))
            .collect::<Vec<_>>();
        let b = rank(&rows, &WEEKLY_RULE);
        assert_eq!(b[0].points, 22.0);
        assert_eq!(b[0].games, 5);
    }

    #[test]
    fn tie_on_points_goes_to_higher_summed_score_else_shared_rank() {
        let u = ids(3);
        // a and b: 16 points each (10 + 6); c: one win only.
        let rows = [
            row(u[0], "a", 1, 1, 300), row(u[0], "a", 2, 1, 200),
            row(u[1], "b", 1, 1, 100), row(u[1], "b", 2, 1, 100),
            row(u[2], "c", 3, 1, 0),
        ];
        let b = rank(&rows, &WEEKLY_RULE);
        assert_eq!((b[0].username.as_str(), b[0].rank), ("a", 1));
        assert_eq!((b[1].username.as_str(), b[1].rank), ("b", 2));
        assert_eq!(b[2].rank, 3);
        let rows = [
            row(u[0], "a", 1, 1, 100), row(u[0], "a", 2, 1, 100),
            row(u[1], "b", 1, 1, 100), row(u[1], "b", 2, 1, 100),
        ];
        let b = rank(&rows, &WEEKLY_RULE);
        assert_eq!((b[0].rank, b[1].rank), (1, 1));
    }

    #[test]
    fn club_two_tied_for_first_get_two_and_a_half() {
        let u = ids(2);
        let b = rank(&[row(u[0], "a", 1, 2, 5), row(u[1], "b", 1, 2, 5)], &CLUB_RULE);
        assert_eq!(b[0].points, 2.5);
        assert_eq!(b[0].rank, 1);
        assert_eq!(b[1].rank, 1);
    }

    #[test]
    fn club_orders_by_wins_then_fewer_games() {
        let u = ids(3);
        // a: 3+0 = 3 (1 win, 2 games); b: 2+1 = 3 (0 wins); c: 3 (1 win, 1 game)
        let rows = [
            row(u[0], "a", 1, 1, 0), row(u[0], "a", 4, 1, 0),
            row(u[1], "b", 2, 1, 0), row(u[1], "b", 3, 1, 0),
            row(u[2], "c", 1, 1, 0),
        ];
        let b = rank(&rows, &CLUB_RULE);
        let order: Vec<_> = b.iter().map(|r| r.username.as_str()).collect();
        assert_eq!(order, vec!["c", "a", "b"]);
        assert_eq!(b.iter().map(|r| r.rank).collect::<Vec<_>>(), vec![1, 2, 3]);
    }

    #[test]
    fn three_way_shares_sum_exactly() {
        let u = ids(4);
        // three tied for 1st share (10+6+3)/3 each; the sum of all four players' points is 20.
        let rows = [
            row(u[0], "a", 1, 3, 0), row(u[1], "b", 1, 3, 0), row(u[2], "c", 1, 3, 0), row(u[3], "d", 4, 1, 0),
        ];
        let b = rank(&rows, &WEEKLY_RULE);
        let total: f64 = b.iter().map(|r| r.points).sum();
        assert!((total - 20.0).abs() < 1e-9, "{total}");
        assert!((b[0].points - 19.0 / 3.0).abs() < 1e-9);
        let all4 = rank(&[row(u[0], "a", 1, 4, 0)], &WEEKLY_RULE);
        assert!((all4[0].points - 5.0).abs() < 1e-9);
    }
}
