// GET /api/store/items, POST /api/store/purchase
use axum::{extract::State, Json};
use serde::Deserialize;
use serde_json::{json, Value};
use uuid::Uuid;
use crate::{auth::AuthUser, error::AppError, state::AppState};

#[derive(Deserialize)]
pub struct PurchaseBody {
    pub item_id: Uuid,
    /// RevenueCat receipt (validated server-side in production).
    /// For coin purchases this field is ignored and coins are deducted directly.
    pub receipt: Option<String>,
}

/// `GET /api/store/items` — returns all store items.
pub async fn list_items(
    State(state): State<AppState>,
) -> Result<Json<Value>, AppError> {
    let rows = sqlx::query!(
        r#"SELECT id, name, type AS item_type, price_coins, price_usd::TEXT as price_usd,
                  metadata
           FROM store_items
           WHERE type <> 'avatar_item'
           ORDER BY price_coins ASC NULLS LAST, name"#
    )
    .fetch_all(&state.pool)
    .await?;

    let items: Vec<Value> = rows
        .iter()
        .map(|r| json!({
            "id":          r.id,
            "name":        r.name,
            "type":        r.item_type,
            "price_coins": r.price_coins,
            "price_usd":   r.price_usd,
            "metadata":    r.metadata,
        }))
        .collect();

    Ok(Json(json!({ "data": items, "error": null })))
}

/// `POST /api/store/purchase` — spend coins to buy an item.
/// For real-money items: receipt validation via RevenueCat is a TODO stub.
pub async fn purchase(
    State(state): State<AppState>,
    auth: AuthUser,
    Json(body): Json<PurchaseBody>,
) -> Result<Json<Value>, AppError> {
    let user_id = auth.0;

    // Fetch the item.
    let item = sqlx::query!(
        "SELECT id, name, price_coins FROM store_items WHERE id = $1 AND type <> 'avatar_item'",
        body.item_id,
    )
    .fetch_optional(&state.pool)
    .await?
    .ok_or(AppError::NotFound)?;

    let price = item.price_coins.ok_or_else(|| {
        AppError::BadRequest(
            "This item requires a real-money purchase (RevenueCat — coming soon)".into(),
        )
    })?;

    // Atomically deduct coins and insert into inventory if enough balance.
    let updated = sqlx::query!(
        r#"WITH deducted AS (
               UPDATE users SET coins = coins - $2
               WHERE id = $1 AND coins >= $2
               RETURNING id
           )
           INSERT INTO user_inventory (user_id, item_id)
           SELECT id, $3 FROM deducted
           ON CONFLICT DO NOTHING
           RETURNING user_id"#,
        user_id,
        price,
        body.item_id,
    )
    .fetch_optional(&state.pool)
    .await?;

    if updated.is_none() {
        return Err(AppError::BadRequest("Not enough coins or item already owned".into()));
    }

    // Return updated coin balance.
    let coins: i32 = sqlx::query_scalar!("SELECT coins FROM users WHERE id = $1", user_id)
        .fetch_one(&state.pool)
        .await?;

    Ok(Json(json!({
        "data": { "item_id": body.item_id, "item_name": item.name, "coins_remaining": coins },
        "error": null
    })))
}
