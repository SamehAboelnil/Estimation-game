//! Wire protocol between client and server (AD20). TypeScript bindings are generated
//! from these types by `tests/ts_drift.rs`.
use crate::avatar::Avatar;
use game_core::{Action, Event, PlayerView, Seat};
use serde::{Deserialize, Serialize};
use ts_rs::TS;
use uuid::Uuid;

/// Messages a client may send.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
#[serde(tag = "type", content = "payload")]
pub enum ClientMsg {
    /// Perform a game action.
    Act {
        /// The action.
        action: Action,
    },
    /// Say a preset phrase.
    Phrase {
        /// The phrase id.
        phrase: PhraseId,
    },
    /// Leave the room.
    Leave,
    /// Keep-alive; ignored.
    Ping,
}

/// Messages the server sends.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
#[serde(tag = "type", content = "payload")]
#[allow(clippy::large_enum_variant)] // one View per change; boxing would add allocation for no gain
pub enum ServerMsg {
    /// Full lobby snapshot.
    RoomState(RoomStateMsg),
    /// One atomic game update: the seat's view plus the public events that led to it.
    View(ViewMsg),
    /// A rejected request.
    Error(ErrorMsg),
    /// A preset phrase said by a seat.
    Phrase(PhraseMsg),
}

/// A seat's redacted view plus the public events of the change.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
pub struct ViewMsg {
    /// The receiving seat's view.
    pub view: PlayerView,
    /// Public events, identical for every seat.
    pub events: Vec<Event>,
    /// Milliseconds from send time until the pending human turn deadline fires (AD28);
    /// `None` when the pending turn is a safe/bot move or no human is on the clock.
    pub deadline_ms: Option<u32>,
}

/// An error reply.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
pub struct ErrorMsg {
    /// Machine-readable code, e.g. `NotYourTurn` or `BAD_MESSAGE`.
    pub code: String,
    /// Human-readable description.
    pub message: String,
}

/// A phrase broadcast.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, TS)]
pub struct PhraseMsg {
    /// The speaking seat.
    pub seat: Seat,
    /// The phrase id.
    pub phrase: PhraseId,
}

/// Preset phrase ids (D22); the client owns the text.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, TS)]
pub enum PhraseId {
    /// "Hello".
    Hello,
    /// "Good luck".
    GoodLuck,
    /// "Well played".
    WellPlayed,
    /// "Thanks".
    Thanks,
    /// "Oops".
    Oops,
    /// "Good game".
    GoodGame,
}

/// Lifecycle of a room.
#[derive(Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq, TS)]
pub enum RoomStatus {
    /// Waiting for players.
    Waiting,
    /// All seats filled, countdown running.
    Starting,
    /// Game running.
    InProgress,
    /// Game over.
    Finished,
}

/// Who sits in a seat.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, TS)]
pub enum SeatOccupant {
    /// Nobody.
    Empty,
    /// A human player.
    Human {
        /// Account id.
        user_id: Uuid,
        /// Display name.
        username: String,
        /// Whether a connection is attached.
        connected: bool,
        /// The avatar the player joined with.
        avatar: Avatar,
    },
    /// A bot.
    Bot,
    /// The bot named SamehTheBot (D45).
    SamehTheBot,
}

/// Lobby snapshot.
#[derive(Serialize, Deserialize, Clone, Debug, PartialEq, Eq, TS)]
pub struct RoomStateMsg {
    /// Room id.
    pub room_id: Uuid,
    /// Lifecycle status.
    pub status: RoomStatus,
    /// Exactly four occupants, indexed by seat.
    pub seats: Vec<SeatOccupant>,
    /// Whether the room is private.
    pub private: bool,
    /// Invite code, if any.
    pub invite_code: Option<String>,
    /// Turn timer in seconds.
    pub turn_seconds: u16,
    /// Milliseconds until the game starts, while `Starting`.
    pub starts_in_ms: Option<u32>,
    /// Seat of the host (lowest human seat) while Waiting or Starting.
    pub host: Option<u8>,
    /// Milliseconds until bots fill the empty seats, while Waiting.
    pub bots_in_ms: Option<u32>,
    /// Milliseconds until the host may start with bots; `None` means now.
    pub start_in_ms: Option<u32>,
}

#[cfg(test)]
mod tests {
    use super::*;
    use game_core::Action;
    use serde_json::json;

    #[test]
    fn act_pass_json_shape() {
        let m = ClientMsg::Act { action: Action::Pass };
        let v = serde_json::to_value(&m).expect("serialize");
        assert_eq!(v, json!({"type":"Act","payload":{"action":{"type":"Pass"}}}));
        let back: ClientMsg = serde_json::from_value(v).expect("deserialize");
        assert_eq!(back, m);
    }

    #[test]
    fn unit_client_msgs_and_phrase() {
        assert_eq!(serde_json::to_value(ClientMsg::Ping).expect("s"), json!({"type":"Ping"}));
        let p = ClientMsg::Phrase { phrase: PhraseId::GoodGame };
        assert_eq!(
            serde_json::to_value(p).expect("s"),
            json!({"type":"Phrase","payload":{"phrase":"GoodGame"}})
        );
    }

    #[test]
    fn seat_is_a_number_in_phrase_msg() {
        let seat = Seat::new(2).expect("seat");
        let m = ServerMsg::Phrase(PhraseMsg { seat, phrase: PhraseId::Hello });
        assert_eq!(
            serde_json::to_value(m).expect("s"),
            json!({"type":"Phrase","payload":{"seat":2,"phrase":"Hello"}})
        );
    }

    #[test]
    fn room_state_json_shape() {
        let id = Uuid::nil();
        let m = ServerMsg::RoomState(RoomStateMsg {
            room_id: id,
            status: RoomStatus::Waiting,
            seats: vec![
                SeatOccupant::Human { user_id: id, username: "a".into(), connected: true, avatar: Avatar { face: 1, color: 2 } },
                SeatOccupant::Bot,
                SeatOccupant::Empty,
                SeatOccupant::Empty,
            ],
            private: false,
            invite_code: None,
            turn_seconds: 10,
            starts_in_ms: None,
            host: None,
            bots_in_ms: None,
            start_in_ms: None,
        });
        let v = serde_json::to_value(&m).expect("s");
        assert_eq!(v["type"], "RoomState");
        assert_eq!(v["payload"]["status"], "Waiting");
        assert_eq!(v["payload"]["seats"][1], json!("Bot"));
        assert_eq!(v["payload"]["seats"][0]["Human"]["username"], "a");
        assert_eq!(v["payload"]["invite_code"], serde_json::Value::Null);
    }

    #[test]
    fn view_msg_json_shape() {
        let game = game_core::Game::new(game_core::GameConfig::default(), [7u8; 32]);
        let seat = Seat::new(0).expect("seat");
        let m = ServerMsg::View(ViewMsg { view: game.view(seat), events: vec![], deadline_ms: Some(9000) });
        let v = serde_json::to_value(&m).expect("s");
        assert_eq!(v["type"], "View");
        assert_eq!(v["payload"]["deadline_ms"], 9000);
        assert_eq!(v["payload"]["events"], json!([]));
        assert_eq!(v["payload"]["view"]["seat"], 0);
        let back: ServerMsg = serde_json::from_value(v).expect("d");
        assert_eq!(back, m);
    }
}
