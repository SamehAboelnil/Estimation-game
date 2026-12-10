//! Finished-game persistence (AD23).
use crate::results::{self, GameTag};
use crate::room::FinishedGame;
use sqlx::PgPool;
use uuid::Uuid;

/// XP floor for a finished game (D24) and for an early explicit leaver (D27).
pub const XP_FLOOR: i32 = 10;

/// XP for a final score (D24): `max(10, 50 + score / 10)`, integer division toward zero.
pub fn xp_for(score: i32) -> i32 {
    (50 + score / 10).max(XP_FLOOR)
}

/// XP for a seat: the floor for a player who explicitly left before round 18 (D27), else [`xp_for`].
pub fn xp_for_seat(score: i32, left_early: bool) -> i32 {
    if left_early {
        XP_FLOOR
    } else {
        xp_for(score)
    }
}

/// `games.void_reason` of a weekly game the Expert took over (D53).
pub const TAKEOVER_VOID: &str = "taken over";

/// D53: a weekly game in which a human who did not leave explicitly was taken over by the Expert
/// (away over 60 s) never counts, even if they came back. Shorter drops count normally.
fn is_taken_over_weekly(game: &FinishedGame) -> bool {
    game.tag == GameTag::Weekly && game.seats.iter().any(|s| s.user_id.is_some() && s.taken_over && !s.left_early)
}

/// Saves a finished game and awards XP to its humans, in one transaction.
/// The insert is keyed on `room_id`; XP and counters change only when a row was inserted.
/// Returns whether this call inserted the game.
pub async fn record_finished_game(pool: &PgPool, game: &FinishedGame) -> sqlx::Result<bool> {
    let score_of = |i: usize| game.result.scores.get(i).copied().unwrap_or(0);
    let humans: Vec<(Uuid, usize, bool)> = game
        .seats
        .iter()
        .filter_map(|s| s.user_id.map(|u| (u, s.seat.index(), s.left_early)))
        .collect();
    let players: Vec<Uuid> = humans.iter().map(|h| h.0).collect();
    let winner_id = game
        .result
        .winners
        .iter()
        .find_map(|w| game.seats.iter().find(|s| s.seat == *w).and_then(|s| s.user_id));
    let scores = serde_json::json!(game.result.scores);
    let seats = serde_json::json!(game.seats);
    let duration = i32::try_from((game.finished_at - game.started_at).num_seconds()).ok();

    let mut tx = pool.begin().await?;
    let game_id = sqlx::query_scalar!(
        r#"INSERT INTO games (players, scores, winner_id, duration_seconds, room_id, seats)
           VALUES ($1, $2, $3, $4, $5, $6)
           ON CONFLICT (room_id) DO NOTHING
           RETURNING id"#,
        &players,
        scores,
        winner_id,
        duration,
        game.room_id,
        seats,
    )
    .fetch_optional(&mut *tx)
    .await?;
    let inserted = game_id.is_some();
    if let Some(game_id) = game_id {
        let placings = results::placings(&game.result.scores, &humans);
        results::record(&mut tx, game_id, game.tag, game.started_at, &placings).await?;
        if is_taken_over_weekly(game) {
            // D53: the Expert took over a weekly player's seat; the game is kept but never ranked.
            sqlx::query!("UPDATE games SET void_reason = $2 WHERE id = $1", game_id, TAKEOVER_VOID)
                .execute(&mut *tx)
                .await?;
        }
        for (user_id, idx, left_early) in humans {
            let xp = xp_for_seat(score_of(idx), left_early);
            let won = game.result.winners.iter().any(|w| w.index() == idx);
            sqlx::query!(
                r#"UPDATE users
                   SET xp = xp + $2,
                       level = LEAST(1 + (xp + $2) / 1000, 100),
                       games_played = games_played + 1,
                       games_won = games_won + $3
                   WHERE id = $1"#,
                user_id,
                xp,
                i32::from(won),
            )
            .execute(&mut *tx)
            .await?;
        }
    }
    tx.commit().await?;
    Ok(inserted)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn xp_formula_d24() {
        assert_eq!(xp_for(0), 50);
        assert_eq!(xp_for(200), 70);
        assert_eq!(xp_for(-199), 31);
        assert_eq!(xp_for(-400), 10);
        assert_eq!(xp_for(-2000), 10);
    }

    #[test]
    fn early_leaver_gets_floor_only_d27() {
        assert_eq!(xp_for_seat(500, true), 10);
        assert_eq!(xp_for_seat(-500, true), 10);
        assert_eq!(xp_for_seat(500, false), 100);
    }
}
