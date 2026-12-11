mod helpers;

use helpers::{register_user, TestApp};
use serde_json::{json, Value};
use uuid::Uuid;

// ── Helper: insert a test store item directly into the DB ─────────────────────

async fn insert_test_store_item(app: &TestApp, name: &str, price_coins: i32) -> Uuid {
    sqlx::query_scalar!(
        "INSERT INTO store_items (name, type, price_coins, metadata) \
         VALUES ($1, $2, $3, '{}') RETURNING id",
        name,
        "card_deck",
        price_coins,
    )
    .fetch_one(&app.db)
    .await
    .expect("insert test store item failed")
}

// ── 1. GET /api/store/items returns an array ──────────────────────────────────

#[tokio::test]
async fn get_store_items_returns_array() {
    let app = TestApp::spawn().await;

    let res = app
        .http
        .get(format!("{}/api/store/items", app.address))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 200);

    let body: Value = res.json().await.unwrap();
    assert!(body["error"].is_null(), "error should be null: {:?}", body);

    let data = body["data"].as_array().expect("data should be an array");

    // If there are any items, validate the shape of each entry.
    for item in data {
        assert!(item["id"].is_string(), "item id should be a string: {:?}", item);
        assert!(item["name"].is_string(), "item name should be a string: {:?}", item);
        assert!(item["type"].is_string(), "item type should be a string: {:?}", item);
        // price_coins and price_usd may be null (optional fields), so we only
        // check they exist as keys in the object.
        assert!(
            item.get("price_coins").is_some(),
            "item should have a price_coins field: {:?}",
            item
        );
        assert!(
            item.get("price_usd").is_some(),
            "item should have a price_usd field: {:?}",
            item
        );
        assert!(
            item["metadata"].is_object(),
            "item metadata should be an object: {:?}",
            item
        );
    }
}

// ── 2. POST /api/store/purchase without auth returns 401 ─────────────────────

#[tokio::test]
async fn purchase_requires_auth() {
    let app = TestApp::spawn().await;
    let random_item_id = Uuid::new_v4();

    let res = app
        .http
        .post(format!("{}/api/store/purchase", app.address))
        // No Authorization header
        .json(&json!({ "item_id": random_item_id }))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 401);
}

// ── 3. Purchase a non-existent item returns 404 ───────────────────────────────

#[tokio::test]
async fn purchase_nonexistent_item_returns_404() {
    let app = TestApp::spawn().await;
    let (_user_id, token) = register_user(&app, "purchase_404").await;
    let random_item_id = Uuid::new_v4();

    let res = app
        .http
        .post(format!("{}/api/store/purchase", app.address))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "item_id": random_item_id }))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 404);
}

// ── 4. Successful purchase deducts coins and adds the row to user_inventory ───

#[tokio::test]
async fn purchase_deducts_coins_and_adds_to_inventory() {
    let app = TestApp::spawn().await;

    // Insert a test item priced at 100 coins.
    let item_name = format!("test_deck_{}", &Uuid::new_v4().to_string()[..8]);
    let item_id = insert_test_store_item(&app, &item_name, 100).await;

    // Register a fresh user (starts with 500 coins).
    let (user_id, token) = register_user(&app, "purchase_ok").await;

    let res = app
        .http
        .post(format!("{}/api/store/purchase", app.address))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "item_id": item_id }))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 200);

    let body: Value = res.json().await.unwrap();
    assert!(body["error"].is_null(), "error should be null: {:?}", body);

    let data = &body["data"];
    assert_eq!(
        data["coins_remaining"].as_i64().unwrap(),
        400,
        "coins_remaining should be 500 - 100 = 400"
    );
    assert_eq!(
        data["item_id"].as_str().unwrap(),
        item_id.to_string(),
        "item_id in response should match the purchased item"
    );

    // Verify the inventory row was actually written to the DB.
    let user_uuid: Uuid = user_id.parse().expect("user_id should be a valid UUID");
    let inventory_count: i64 = sqlx::query_scalar!(
        "SELECT COUNT(*) FROM user_inventory WHERE user_id = $1 AND item_id = $2",
        user_uuid,
        item_id,
    )
    .fetch_one(&app.db)
    .await
    .expect("inventory query failed")
    .unwrap_or(0);

    assert_eq!(
        inventory_count, 1,
        "user_inventory should contain exactly one row for this purchase"
    );
}

// ── 5. Purchase when user has insufficient coins returns 400 ──────────────────

#[tokio::test]
async fn purchase_insufficient_coins_returns_400() {
    let app = TestApp::spawn().await;

    // Insert a very expensive item.
    let item_name = format!("expensive_deck_{}", &Uuid::new_v4().to_string()[..8]);
    let item_id = insert_test_store_item(&app, &item_name, 10_000).await;

    // Register a fresh user (starts with 500 coins — not enough).
    let (_user_id, token) = register_user(&app, "purchase_broke").await;

    let res = app
        .http
        .post(format!("{}/api/store/purchase", app.address))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "item_id": item_id }))
        .send()
        .await
        .unwrap();

    assert_eq!(res.status().as_u16(), 400);
}

// ── 6. Purchasing an already-owned item returns 400 ───────────────────────────

#[tokio::test]
async fn purchase_already_owned_item_returns_400() {
    let app = TestApp::spawn().await;

    // Insert a test item priced at 100 coins.
    let item_name = format!("dup_deck_{}", &Uuid::new_v4().to_string()[..8]);
    let item_id = insert_test_store_item(&app, &item_name, 100).await;

    // Register a fresh user (starts with 500 coins).
    let (_user_id, token) = register_user(&app, "purchase_dup").await;

    // First purchase — should succeed.
    let first_res = app
        .http
        .post(format!("{}/api/store/purchase", app.address))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "item_id": item_id }))
        .send()
        .await
        .unwrap();

    assert_eq!(
        first_res.status().as_u16(),
        200,
        "first purchase should succeed"
    );

    // Second purchase of the same item — should fail with 400.
    let second_res = app
        .http
        .post(format!("{}/api/store/purchase", app.address))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "item_id": item_id }))
        .send()
        .await
        .unwrap();

    assert_eq!(
        second_res.status().as_u16(),
        400,
        "purchasing an already-owned item should return 400"
    );
    // The failed repeat buy must not take coins: 500 - 100 = 400.
    let me: Value = app.http.get(format!("{}/auth/me", app.address)).bearer_auth(&token).send().await.unwrap().json().await.unwrap();
    assert_eq!(me["data"]["coins"].as_i64(), Some(400));
}

#[tokio::test]
async fn overlapping_buys_of_one_item_charge_once() {
    let app = TestApp::spawn().await;
    let item_id = insert_test_store_item(&app, &format!("race_deck_{}", &Uuid::new_v4().to_string()[..8]), 100).await;
    let (_uid, token) = register_user(&app, "purchase_race").await;
    let buy = || app.http.post(format!("{}/api/store/purchase", app.address)).bearer_auth(&token).json(&json!({ "item_id": item_id })).send();
    let (a, b, c) = tokio::join!(buy(), buy(), buy());
    let mut codes = vec![a.unwrap().status().as_u16(), b.unwrap().status().as_u16(), c.unwrap().status().as_u16()];
    codes.sort();
    assert_eq!(codes, vec![200, 400, 400]);
    let me: Value = app.http.get(format!("{}/auth/me", app.address)).bearer_auth(&token).send().await.unwrap().json().await.unwrap();
    assert_eq!(me["data"]["coins"].as_i64(), Some(400));
}

// ── Avatar items are not for sale (PLAY2 P2.2) ───────────────────────────────

#[tokio::test]
async fn avatar_items_are_hidden_from_the_list_and_refused_as_not_found() {
    let app = TestApp::spawn().await;
    let name = format!("avatar_item_{}", &Uuid::new_v4().to_string()[..8]);
    let id: Uuid = sqlx::query_scalar("INSERT INTO store_items (name, type, price_coins, metadata) VALUES ($1, 'avatar_item', 10, '{}') RETURNING id")
        .bind(&name)
        .fetch_one(&app.db)
        .await
        .unwrap();
    let (_, token) = register_user(&app, "avatar_buyer").await;
    let list: Value = app.http.get(format!("{}/api/store/items", app.address)).send().await.unwrap().json().await.unwrap();
    assert!(list["data"].as_array().unwrap().iter().all(|i| i["name"] != name.as_str()));
    let res = app
        .http
        .post(format!("{}/api/store/purchase", app.address))
        .header("Authorization", format!("Bearer {}", token))
        .json(&json!({ "item_id": id }))
        .send()
        .await
        .unwrap();
    assert_eq!(res.status().as_u16(), 404);
    sqlx::query("DELETE FROM store_items WHERE id = $1").bind(id).execute(&app.db).await.unwrap();
}
