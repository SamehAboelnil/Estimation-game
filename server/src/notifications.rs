// Firebase Cloud Messaging (FCM) push notification helpers.
//
// Usage: call `send_push` with a device token and payload.
// The FCM server key is loaded from Config::fcm_server_key.
//
// Real-money integrations (RevenueCat, AdMob) similarly call external APIs
// but require account set-up; see CLAUDE.md Phase 4 for those.

use serde_json::{json, Value};

/// Sends a data push notification to a single FCM device token.
///
/// `server_key`   — from Config::fcm_server_key (Firebase console)
/// `device_token` — the recipient device's FCM registration token
/// `title`        — notification title
/// `body`         — notification body text
/// `data`         — optional extra key/value data payload
pub async fn send_push(
    server_key: &str,
    device_token: &str,
    title: &str,
    body: &str,
    data: Option<Value>,
) -> anyhow::Result<()> {
    if server_key.is_empty() {
        // FCM not configured — skip silently in dev.
        return Ok(());
    }

    let mut payload = json!({
        "to": device_token,
        "notification": {
            "title": title,
            "body": body,
            "sound": "default",
        }
    });

    if let Some(d) = data {
        payload["data"] = d;
    }

    let client = reqwest::Client::new();
    let res = client
        .post("https://fcm.googleapis.com/fcm/send")
        .header("Authorization", format!("key={server_key}"))
        .header("Content-Type", "application/json")
        .json(&payload)
        .send()
        .await?;

    if !res.status().is_success() {
        let status = res.status();
        let text = res.text().await.unwrap_or_default();
        anyhow::bail!("FCM error {status}: {text}");
    }

    Ok(())
}

/// Notifies a player that they have been invited to a game room.
pub async fn notify_game_invite(
    server_key: &str,
    device_token: &str,
    inviter_name: &str,
    room_id: &str,
) -> anyhow::Result<()> {
    send_push(
        server_key,
        device_token,
        "Game Invite",
        &format!("{inviter_name} invited you to play Estimation!"),
        Some(json!({ "type": "game_invite", "room_id": room_id })),
    )
    .await
}
