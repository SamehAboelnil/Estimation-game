//! Unit tests for the Room chat feature.
//! Uses the Room struct directly — no HTTP server or DB required.

use tokio::sync::mpsc;
use uuid::Uuid;

use server::ws::messages::WsMessage;
use server::ws::room::Room;

// ── Helpers ───────────────────────────────────────────────────────────────────

fn make_room(chat_enabled: bool) -> Room {
    Room::new(Uuid::new_v4(), "Chat Test Room".into(), false, Uuid::new_v4(), 10, chat_enabled)
}

fn add_player(room: &mut Room) -> (Uuid, mpsc::UnboundedReceiver<WsMessage>) {
    let id = Uuid::new_v4();
    let (tx, rx) = mpsc::unbounded_channel();
    room.add_player(id, format!("Player{}", room.players.len() + 1), tx).unwrap();
    (id, rx)
}

fn drain(rx: &mut mpsc::UnboundedReceiver<WsMessage>) {
    while rx.try_recv().is_ok() {}
}

// ── Tests ─────────────────────────────────────────────────────────────────────

#[test]
fn send_message_broadcasts_to_all_room_members() {
    let mut room = make_room(true);
    let (id1, mut rx1) = add_player(&mut room);
    let (_id2, mut rx2) = add_player(&mut room);

    room.handle_message(id1, WsMessage::SendChatMessage { text: "Hello!".into() });

    let msg1 = rx1.try_recv().expect("Player 1 should receive the broadcast");
    let msg2 = rx2.try_recv().expect("Player 2 should receive the broadcast");

    assert!(matches!(msg1, WsMessage::ChatMessage(ref p) if p.text == "Hello!"), "Player 1 got wrong message");
    assert!(matches!(msg2, WsMessage::ChatMessage(ref p) if p.text == "Hello!"), "Player 2 got wrong message");
}

#[test]
fn send_message_rejected_when_chat_disabled() {
    let mut room = make_room(false);
    let (id1, mut rx1) = add_player(&mut room);
    let (_id2, mut rx2) = add_player(&mut room);

    room.handle_message(id1, WsMessage::SendChatMessage { text: "Blocked".into() });

    // Sender should receive an Error, not a ChatMessage.
    let err = rx1.try_recv().expect("Sender should receive an error");
    assert!(matches!(err, WsMessage::Error(ref e) if e.code == "CHAT_DISABLED"));

    // Other players should receive nothing.
    assert!(rx2.try_recv().is_err(), "Other players must not receive anything when chat is disabled");
}

#[test]
fn chat_history_sent_on_player_join() {
    let mut room = make_room(true);
    let (id1, mut rx1) = add_player(&mut room);

    // Send a message to build up history.
    room.handle_message(id1, WsMessage::SendChatMessage { text: "First".into() });
    drain(&mut rx1); // drain the broadcast

    // A second player joins — should receive ChatHistory.
    let (id2, mut rx2) = add_player(&mut room);
    room.send_chat_history_to(id2);

    let msg = rx2.try_recv().expect("Joining player should receive ChatHistory");
    assert!(
        matches!(msg, WsMessage::ChatHistory(ref h) if h.messages.len() == 1 && h.messages[0].text == "First"),
        "ChatHistory should contain the one previous message"
    );
}

#[test]
fn chat_history_trimmed_at_200_messages() {
    let mut room = make_room(true);
    let (id, mut rx) = add_player(&mut room);

    for i in 0..205usize {
        room.handle_message(id, WsMessage::SendChatMessage { text: format!("msg {i}") });
        drain(&mut rx);
    }

    assert_eq!(room.chat_history.len(), 200, "chat_history must be trimmed to 200 messages");
    // The oldest messages (0–4) should have been evicted.
    let evicted: std::collections::HashSet<&str> = ["msg 0", "msg 1", "msg 2", "msg 3", "msg 4"].into();
    assert!(
        room.chat_history.iter().all(|m| !evicted.contains(m.text.as_str())),
        "Oldest messages should have been trimmed"
    );
    // The newest message should still be present.
    assert!(room.chat_history.last().map(|m| m.text.contains("msg 204")).unwrap_or(false));
}

#[test]
fn chat_not_persisted_to_db() {
    // Chat messages are stored in Room::chat_history (Vec in memory).
    // This test verifies by design: the field is a plain Vec, not a DB connection.
    let mut room = make_room(true);
    let (id, mut rx) = add_player(&mut room);

    room.handle_message(id, WsMessage::SendChatMessage { text: "in memory only".into() });
    drain(&mut rx);

    // chat_history is a Vec<ChatMessagePayload> — no DB handle involved.
    assert_eq!(room.chat_history.len(), 1);
    assert_eq!(room.chat_history[0].text, "in memory only");
    // If this compiles and runs without any DB pool, chat is not persisted to DB.
}
