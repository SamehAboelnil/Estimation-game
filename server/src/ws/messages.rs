use chrono::{DateTime, Utc};
use game_core::card::Card;
use serde::{Deserialize, Serialize};
use uuid::Uuid;

/// Occupant of a single room slot (position 0–3).
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq)]
#[serde(tag = "type")]
pub enum SlotOccupant {
    Empty,
    Human { user_id: Uuid, username: String },
    Bot,
}

/// All WebSocket messages exchanged between server and client.
/// Uses `serde(tag = "type", content = "payload")` to match the TypeScript discriminated union.
#[derive(Serialize, Deserialize, Clone, Debug)]
#[serde(tag = "type", content = "payload")]
pub enum WsMessage {
    // Server → Client (game events)
    GameState(GameStatePayload),
    PlayerJoined(PlayerPayload),
    PlayerLeft { player_id: Uuid },
    BidPlaced(BidPayload),
    CardPlayed(CardPlayedPayload),
    TrickWon(TrickWonPayload),
    RoundEnd(RoundEndPayload),
    GameEnd(GameEndPayload),
    Error(ErrorPayload),
    // Server → Client (room lobby events)
    RoomState(RoomStatePayload),
    PlayerJoinedRoom(PlayerJoinedRoomPayload),
    PlayerLeftRoom(PlayerLeftRoomPayload),
    RoomStarting(RoomStartingPayload),
    // Server → Client (chat)
    ChatMessage(ChatMessagePayload),
    ChatHistory(ChatHistoryPayload),
    // Client → Server
    PlaceBid { bid: game_core::legacy::bid::Bid },
    PlayCard { card: Card },
    ReadyForNextRound,
    SendChatMessage { text: String },
    LeaveRoom,
    Ping,
}

/// Full game state broadcast to all players after each action.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct GameStatePayload {
    pub room_id: Uuid,
    /// Serialised `game_core::legacy::game::GameState` (allows the frontend to use the same types).
    pub game_state: serde_json::Value,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PlayerPayload {
    pub id: Uuid,
    pub username: String,
    pub position: u8,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct BidPayload {
    pub player_id: Uuid,
    pub amount: i32,
    pub with: bool,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct CardPlayedPayload {
    pub player_id: Uuid,
    pub card: Card,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct TrickWonPayload {
    pub winner_id: Uuid,
    pub tricks_won: u8,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct RoundEndPayload {
    pub scores: Vec<(Uuid, i32)>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct GameEndPayload {
    pub winner_id: Uuid,
    pub final_scores: Vec<(Uuid, i32)>,
}

#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ErrorPayload {
    pub code: String,
    pub message: String,
}

/// Full room state — sent when a player joins/leaves the lobby or requests a catch-up.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct RoomStatePayload {
    pub room_id: Uuid,
    /// Exactly 4 slots (positions 0–3).
    pub slots: Vec<SlotOccupant>,
    /// "Waiting" | "Starting" | "InProgress" | "Finished"
    pub status: String,
    pub invite_code: Option<String>,
}

/// Broadcast when a human player claims a lobby slot.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PlayerJoinedRoomPayload {
    pub room_id: Uuid,
    pub slot: usize,
    pub user_id: Uuid,
    pub username: String,
}

/// Broadcast when a player leaves the lobby or disconnects mid-game.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct PlayerLeftRoomPayload {
    pub room_id: Uuid,
    pub slot: usize,
}

/// Broadcast to all players when the room is full and the game is about to start.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct RoomStartingPayload {
    pub room_id: Uuid,
    pub countdown_seconds: u8,
}

/// A single chat message broadcast to all room members.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ChatMessagePayload {
    pub id: String,
    pub sender_id: Uuid,
    pub username: String,
    pub text: String,
    pub sent_at: DateTime<Utc>,
}

/// Full chat history sent to a player on join / reconnect.
#[derive(Serialize, Deserialize, Clone, Debug)]
pub struct ChatHistoryPayload {
    pub messages: Vec<ChatMessagePayload>,
}
