use std::collections::HashMap;
use std::sync::Arc;
use chrono::{DateTime, Utc};
use game_core::game::{GamePhase, GameState, NUM_PLAYERS};
use tokio::sync::{mpsc, RwLock};
use tokio_util::sync::CancellationToken;
use uuid::Uuid;
use crate::ws::messages::{
    ChatHistoryPayload, ChatMessagePayload, ErrorPayload, GameEndPayload,
    PlayerLeftRoomPayload, RoomStartingPayload, RoomStatePayload, SlotOccupant, WsMessage,
};

/// Lifecycle of a room (replaces old `RoomPhase`).
#[derive(Debug, Clone, PartialEq, Eq)]
pub enum RoomStatus {
    Waiting,
    Starting,
    InProgress,
    Finished,
}

impl RoomStatus {
    pub fn as_str(&self) -> &'static str {
        match self {
            RoomStatus::Waiting    => "Waiting",
            RoomStatus::Starting   => "Starting",
            RoomStatus::InProgress => "InProgress",
            RoomStatus::Finished   => "Finished",
        }
    }
}

/// One connected (or temporarily disconnected) player.
pub struct PlayerSession {
    #[allow(dead_code)]
    pub user_id: Uuid,
    #[allow(dead_code)]
    pub username: String,
    /// Channel to push outgoing WsMessages to this player's WebSocket write task.
    pub sender: mpsc::UnboundedSender<WsMessage>,
    pub connected: bool,
}

/// A live game room held entirely in memory.
pub struct Room {
    pub id: Uuid,
    pub name: String,
    pub private: bool,
    pub status: RoomStatus,
    #[allow(dead_code)]
    pub creator_id: Uuid,
    /// Slot occupants — fixed positions 0–3.
    pub slots: [SlotOccupant; 4],
    /// Connected human players (WS delivery channel).
    pub players: HashMap<Uuid, PlayerSession>,
    /// Ordered list of player UUIDs (index = position in game); bots use Uuid::nil().
    pub order: Vec<Uuid>,
    pub game_state: Option<GameState>,
    pub invite_code: Option<String>,
    pub created_at: DateTime<Utc>,
    /// Seconds each player has to take their turn.
    pub turn_seconds: u16,
    /// Whether players may send chat messages.
    pub chat_enabled: bool,
    /// In-memory chat history (max 200 messages, not persisted to DB).
    pub chat_history: Vec<ChatMessagePayload>,
    /// Cancels the 60-second bot auto-fill timer when the room reaches 4 humans first.
    pub bot_fill_cancel: Option<CancellationToken>,
}

impl Room {
    pub fn new(id: Uuid, name: String, private: bool, creator_id: Uuid, turn_seconds: u16, chat_enabled: bool) -> Self {
        Self {
            id,
            name,
            private,
            status: RoomStatus::Waiting,
            creator_id,
            slots: [
                SlotOccupant::Empty,
                SlotOccupant::Empty,
                SlotOccupant::Empty,
                SlotOccupant::Empty,
            ],
            players: HashMap::new(),
            order: Vec::new(),
            game_state: None,
            invite_code: None,
            created_at: Utc::now(),
            turn_seconds,
            chat_enabled,
            chat_history: Vec::new(),
            bot_fill_cancel: None,
        }
    }

    /// Spawns a 60-second background task that fills any empty slots with bots.
    ///
    /// If the room reaches 4 players before the timer fires, cancel via the stored token.
    /// Safe to call only once per room (calling again replaces the old token).
    pub fn schedule_bot_fill(
        &mut self,
        room_id: Uuid,
        rooms: Arc<RwLock<HashMap<Uuid, Room>>>,
        delay_secs: u64,
    ) {
        let token = CancellationToken::new();
        self.bot_fill_cancel = Some(token.clone());

        tokio::spawn(async move {
            tokio::select! {
                _ = token.cancelled() => {
                    // Room filled with humans before timer expired — nothing to do.
                }
                _ = tokio::time::sleep(std::time::Duration::from_secs(delay_secs)) => {
                    let mut rooms_guard = rooms.write().await;
                    let room = match rooms_guard.get_mut(&room_id) {
                        Some(r) => r,
                        None => return,
                    };

                    // Only act if the room is still waiting.
                    if room.status != RoomStatus::Waiting {
                        return;
                    }

                    // Fill every empty slot with a Bot.
                    for slot in room.slots.iter_mut() {
                        if matches!(slot, SlotOccupant::Empty) {
                            *slot = SlotOccupant::Bot;
                            // Extend order vec so bot slots are accounted for.
                        }
                    }
                    // Ensure order has 4 entries (bots use Uuid::nil()).
                    while room.order.len() < NUM_PLAYERS {
                        room.order.push(Uuid::nil());
                    }

                    // Broadcast the updated room state.
                    room.broadcast_room_state();

                    // If all 4 slots are now filled, start the countdown.
                    let all_filled = room.slots.iter().all(|s| !matches!(s, SlotOccupant::Empty));
                    if all_filled && room.status == RoomStatus::Waiting {
                        room.status = RoomStatus::Starting;
                        room.broadcast(WsMessage::RoomStarting(RoomStartingPayload {
                            room_id,
                            countdown_seconds: 3,
                        }));
                    }
                    // Drop the lock before sleeping.
                    drop(rooms_guard);

                    // 3-second countdown then start the game.
                    tokio::time::sleep(std::time::Duration::from_secs(3)).await;
                    let bot_play_needed = {
                        let mut rooms_guard2 = rooms.write().await;
                        if let Some(room) = rooms_guard2.get_mut(&room_id) {
                            if room.status == RoomStatus::Starting {
                                let _ = room.start_game();
                            }
                            room.bot_play_needed().is_some()
                        } else {
                            false
                        }
                    };
                    if bot_play_needed {
                        Room::schedule_ai_plays(room_id, rooms.clone());
                    }
                }
            }
        });
    }

    /// Add a human player to the next available slot.
    /// Returns their slot index, or `Err` if room is full.
    pub fn add_player(
        &mut self,
        user_id: Uuid,
        username: String,
        sender: mpsc::UnboundedSender<WsMessage>,
    ) -> Result<usize, &'static str> {
        // Find first empty slot.
        let slot = self.slots.iter().position(|s| matches!(s, SlotOccupant::Empty))
            .ok_or("Room is full")?;

        self.slots[slot] = SlotOccupant::Human { user_id, username: username.clone() };
        // Grow order to cover this slot index.
        while self.order.len() <= slot {
            self.order.push(Uuid::nil());
        }
        self.order[slot] = user_id;
        self.players.insert(user_id, PlayerSession { user_id, username, sender, connected: true });

        // Cancel the bot-fill timer if the room is now full with humans.
        if self.human_count() >= NUM_PLAYERS {
            if let Some(token) = self.bot_fill_cancel.take() {
                token.cancel();
            }
        }

        Ok(slot)
    }

    /// Mark a player disconnected (they remain in the room for reconnect).
    pub fn remove_player(&mut self, user_id: Uuid) {
        if let Some(session) = self.players.get_mut(&user_id) {
            session.connected = false;
        }
        // If game is in progress, replace the slot with a Bot; otherwise clear.
        if let Some(slot) = self.slot_of(user_id) {
            if self.status == RoomStatus::InProgress {
                self.slots[slot] = SlotOccupant::Bot;
            }
        }
    }

    /// Reconnect a previously disconnected player with a fresh sender.
    ///
    /// Also handles the case where the player was pre-registered via the REST
    /// API (slot + order set) but has never connected over WebSocket yet — in
    /// that case they are not in `players`, so we insert a fresh session.
    pub fn reconnect_player(
        &mut self,
        user_id: Uuid,
        sender: mpsc::UnboundedSender<WsMessage>,
    ) {
        if let Some(session) = self.players.get_mut(&user_id) {
            session.sender = sender;
            session.connected = true;
        } else {
            // Player joined via REST API (in order/slots) but first WS connect.
            let username = self.slot_of(user_id)
                .and_then(|i| match &self.slots[i] {
                    SlotOccupant::Human { username, .. } => Some(username.clone()),
                    _ => None,
                })
                .unwrap_or_else(|| user_id.to_string());
            self.players.insert(user_id, PlayerSession {
                user_id,
                username,
                sender,
                connected: true,
            });
        }
        // Restore slot to Human if it was turned into Bot.
        if let Some(slot) = self.slot_of(user_id) {
            if let Some(session) = self.players.get(&user_id) {
                self.slots[slot] = SlotOccupant::Human {
                    user_id,
                    username: session.username.clone(),
                };
            }
        }
    }

    /// Returns the slot index occupied by `user_id`, or `None`.
    pub fn slot_of(&self, user_id: Uuid) -> Option<usize> {
        self.order.iter().position(|&u| u == user_id)
    }

    /// Send a message to all connected players.
    pub fn broadcast(&self, msg: WsMessage) {
        for session in self.players.values() {
            if session.connected {
                let _ = session.sender.send(msg.clone());
            }
        }
    }

    /// Returns the number of human players currently in the room.
    pub fn human_count(&self) -> usize {
        self.slots.iter().filter(|s| matches!(s, SlotOccupant::Human { .. })).count()
    }

    /// Returns whether the room has exactly 4 players (humans or bots).
    #[allow(dead_code)]
    pub fn is_full(&self) -> bool {
        self.players.len() == NUM_PLAYERS
    }

    /// Start the game. Requires exactly 4 players.
    #[allow(dead_code)]
    pub fn start_game(&mut self) -> Result<(), &'static str> {
        let filled = self.slots.iter().filter(|s| !matches!(s, SlotOccupant::Empty)).count();
        if filled != NUM_PLAYERS {
            return Err("Need exactly 4 players to start");
        }
        if self.status != RoomStatus::Waiting && self.status != RoomStatus::Starting {
            return Err("Game already started");
        }
        let ids: Vec<String> = self.order.iter().map(|u| u.to_string()).collect();
        let ai_count = self.slots.iter().filter(|s| matches!(s, SlotOccupant::Bot)).count();
        let mut gs = GameState::new(ids, ai_count);
        gs.start_round();
        self.game_state = Some(gs);
        self.status = RoomStatus::InProgress;
        self.broadcast_game_state();
        Ok(())
    }

    /// Broadcast RoomState to all connected players.
    pub fn broadcast_room_state(&self) {
        let msg = WsMessage::RoomState(RoomStatePayload {
            room_id: self.id,
            slots: self.slots.to_vec(),
            status: self.status.as_str().to_string(),
            invite_code: self.invite_code.clone(),
        });
        self.broadcast(msg);
    }

    /// Route an incoming client message to game logic, then broadcast.
    /// Returns `Some(xp_awards)` when the game ends — caller should persist XP to DB.
    pub fn handle_message(&mut self, user_id: Uuid, msg: WsMessage) -> Option<Vec<(Uuid, i32)>> {
        let position = match self.order.iter().position(|u| *u == user_id) {
            Some(p) => p,
            None => return None,
        };

        match msg {
            WsMessage::PlaceBid { bid } => {
                let result = self.game_state.as_mut().map(|gs| gs.place_bid_server(position, bid));
                match result {
                    Some(Ok(())) => self.broadcast_game_state(),
                    Some(Err(e)) => self.send_error(user_id, "INVALID_BID", &e.to_string()),
                    None => {}
                }
            }
            WsMessage::ReadyForNextRound => {
                if let Some(gs) = self.game_state.as_mut() {
                    if gs.phase == GamePhase::RoundEnd {
                        gs.start_round();
                        self.broadcast_game_state();
                    }
                }
            }
            WsMessage::PlayCard { card } => {
                let result = self.game_state.as_mut().map(|gs| gs.play_card_server(position, card));
                match result {
                    Some(Ok(())) => {
                        self.broadcast_game_state();
                        let game_over = self
                            .game_state
                            .as_ref()
                            .map(|gs| gs.is_game_over())
                            .unwrap_or(false);
                        if game_over {
                            if let Some(gs) = &self.game_state {
                                let winner = gs
                                    .scores
                                    .iter()
                                    .enumerate()
                                    .max_by_key(|(_, &s)| s)
                                    .and_then(|(i, _)| self.order.get(i).copied())
                                    .unwrap_or(Uuid::nil());
                                let final_scores: Vec<(Uuid, i32)> = self
                                    .order
                                    .iter()
                                    .zip(gs.scores.iter())
                                    .map(|(&u, &s)| (u, s))
                                    .collect();
                                self.broadcast(WsMessage::GameEnd(GameEndPayload {
                                    winner_id: winner,
                                    final_scores: final_scores.clone(),
                                }));
                                self.status = RoomStatus::Finished;
                                // Build XP awards: 50 + score/10 per player, min 10.
                                let xp_awards = final_scores
                                    .iter()
                                    .map(|&(uid, score)| {
                                        let xp = (50 + score / 10).max(10);
                                        (uid, xp)
                                    })
                                    .collect();
                                return Some(xp_awards);
                            }
                            self.status = RoomStatus::Finished;
                        }
                    }
                    Some(Err(e)) => self.send_error(user_id, "INVALID_PLAY", &e.to_string()),
                    None => {}
                }
            }
            WsMessage::LeaveRoom => {
                if let Some(slot) = self.slot_of(user_id) {
                    self.remove_player(user_id);
                    self.broadcast(WsMessage::PlayerLeftRoom(PlayerLeftRoomPayload {
                        room_id: self.id,
                        slot,
                    }));
                    self.broadcast_room_state();
                }
            }
            WsMessage::SendChatMessage { text } => {
                if !self.chat_enabled {
                    self.send_error(user_id, "CHAT_DISABLED", "Chat is disabled in this room");
                    return None;
                }
                let username = self.players.get(&user_id)
                    .map(|s| s.username.clone())
                    .unwrap_or_else(|| user_id.to_string());
                let payload = ChatMessagePayload {
                    id: Uuid::new_v4().to_string(),
                    sender_id: user_id,
                    username,
                    text,
                    sent_at: Utc::now(),
                };
                // Store in history, trimming oldest when over 200.
                self.chat_history.push(payload.clone());
                if self.chat_history.len() > 200 {
                    self.chat_history.remove(0);
                }
                self.broadcast(WsMessage::ChatMessage(payload));
            }
            WsMessage::Ping => {
                // No-op; keep-alive handled at the WebSocket layer.
            }
            _ => {} // Server-to-client messages; ignore if received.
        }
        None
    }

    /// Sends the full chat history to a single player (called on join / reconnect).
    pub fn send_chat_history_to(&self, user_id: Uuid) {
        if self.chat_history.is_empty() { return; }
        if let Some(session) = self.players.get(&user_id) {
            if session.connected {
                let _ = session.sender.send(WsMessage::ChatHistory(ChatHistoryPayload {
                    messages: self.chat_history.clone(),
                }));
            }
        }
    }

    /// Broadcasts the current game state to all connected players.
    fn broadcast_game_state(&self) {
        if let Some(gs) = &self.game_state {
            let msg = WsMessage::GameState(crate::ws::messages::GameStatePayload {
                room_id: self.id,
                game_state: serde_json::to_value(gs).unwrap_or_default(),
            });
            self.broadcast(msg);
        }
    }

    fn send_error(&self, user_id: Uuid, code: &str, message: &str) {
        if let Some(session) = self.players.get(&user_id) {
            let _ = session.sender.send(WsMessage::Error(ErrorPayload {
                code: code.to_string(),
                message: message.to_string(),
            }));
        }
    }

    /// Returns the bot position that needs to play next, or `None` if it's a
    /// human's turn (or the game is not in the Playing phase).
    pub fn bot_play_needed(&self) -> Option<usize> {
        let gs = self.game_state.as_ref()?;
        if gs.phase != GamePhase::Playing { return None; }
        let pos = gs.current_player;
        if pos < self.slots.len() && matches!(self.slots[pos], SlotOccupant::Bot) {
            Some(pos)
        } else {
            None
        }
    }

    /// Spawns a background task that plays one AI card per iteration (with a
    /// delay between cards) and broadcasts the updated state after each play.
    /// A 2-second pause is inserted whenever a trick just completed so players
    /// can see all 4 cards before the next trick begins.
    pub fn schedule_ai_plays(room_id: Uuid, rooms: Arc<RwLock<HashMap<Uuid, Room>>>) {
        tokio::spawn(async move {
            loop {
                // Check whether we're at a trick boundary (last_completed_trick populated,
                // current_trick empty). If so, pause 2s so players see the 4 cards.
                let at_trick_boundary = {
                    let guard = rooms.read().await;
                    guard.get(&room_id)
                        .and_then(|r| r.game_state.as_ref())
                        .map(|gs| {
                            !gs.last_completed_trick.is_empty()
                                && gs.current_trick.cards_played.is_empty()
                        })
                        .unwrap_or(false)
                };

                let delay = if at_trick_boundary { 2_000 } else { 900 };
                tokio::time::sleep(std::time::Duration::from_millis(delay)).await;

                let more = {
                    let mut guard = rooms.write().await;
                    let room = match guard.get_mut(&room_id) {
                        Some(r) => r,
                        None => return,
                    };
                    // Stop if game ended or it's no longer a bot's turn.
                    let more = room
                        .game_state
                        .as_mut()
                        .map(|gs| gs.advance_one_ai_play())
                        .unwrap_or(false);
                    room.broadcast_game_state();
                    more
                };
                if !more { return; }
            }
        });
    }
}

#[cfg(test)]
mod tests {
    use super::*;
    use game_core::bid::Bid;
    use tokio::sync::mpsc;

    fn make_room() -> Room {
        Room::new(Uuid::new_v4(), "Test Room".into(), false, Uuid::new_v4(), 10, true)
    }

    fn add(room: &mut Room) -> (Uuid, mpsc::UnboundedReceiver<WsMessage>) {
        let id = Uuid::new_v4();
        let (tx, rx) = mpsc::unbounded_channel();
        room.add_player(id, format!("Player{}", room.players.len() + 1), tx).unwrap();
        (id, rx)
    }

    // ── add_player ────────────────────────────────────────────────────────────

    #[test]
    fn add_player_adds_to_order_and_map() {
        let mut room = make_room();
        let (id, _rx) = add(&mut room);
        assert_eq!(room.order.len(), 1);
        assert!(room.players.contains_key(&id));
        assert!(room.players[&id].connected);
    }

    #[test]
    fn add_player_rejects_fifth_player() {
        let mut room = make_room();
        for _ in 0..4 { add(&mut room); }
        let (tx, _rx) = mpsc::unbounded_channel();
        let err = room.add_player(Uuid::new_v4(), "Extra".into(), tx);
        assert!(err.is_err(), "Should reject a 5th player");
    }

    #[test]
    fn is_full_true_at_four() {
        let mut room = make_room();
        for _ in 0..4 { add(&mut room); }
        assert!(room.is_full());
    }

    #[test]
    fn is_full_false_below_four() {
        let mut room = make_room();
        for _ in 0..3 { add(&mut room); }
        assert!(!room.is_full());
    }

    // ── remove / reconnect ────────────────────────────────────────────────────

    #[test]
    fn remove_player_marks_disconnected() {
        let mut room = make_room();
        let (id, _rx) = add(&mut room);
        room.remove_player(id);
        assert!(!room.players[&id].connected);
    }

    #[test]
    fn reconnect_player_marks_connected_and_swaps_sender() {
        let mut room = make_room();
        let (id, _rx) = add(&mut room);
        room.remove_player(id);
        let (new_tx, mut new_rx) = mpsc::unbounded_channel();
        room.reconnect_player(id, new_tx);
        assert!(room.players[&id].connected);
        // New sender works.
        room.broadcast(WsMessage::Ping);
        assert!(new_rx.try_recv().is_ok());
    }

    // ── broadcast ─────────────────────────────────────────────────────────────

    #[test]
    fn broadcast_reaches_connected_players() {
        let mut room = make_room();
        let (_id1, mut rx1) = add(&mut room);
        let (_id2, mut rx2) = add(&mut room);
        room.broadcast(WsMessage::Ping);
        assert!(rx1.try_recv().is_ok());
        assert!(rx2.try_recv().is_ok());
    }

    #[test]
    fn broadcast_skips_disconnected_players() {
        let mut room = make_room();
        let (id1, mut rx1) = add(&mut room);
        let (_id2, mut rx2) = add(&mut room);
        room.remove_player(id1);
        room.broadcast(WsMessage::Ping);
        assert!(rx1.try_recv().is_err(), "Disconnected player should not receive");
        assert!(rx2.try_recv().is_ok());
    }

    // ── start_game ────────────────────────────────────────────────────────────

    #[test]
    fn start_game_fails_with_fewer_than_four() {
        let mut room = make_room();
        add(&mut room);
        add(&mut room);
        assert!(room.start_game().is_err());
    }

    #[test]
    fn start_game_succeeds_with_four_players() {
        let mut room = make_room();
        for _ in 0..4 { add(&mut room); }
        assert!(room.start_game().is_ok());
        assert!(room.game_state.is_some());
        assert_eq!(room.status, RoomStatus::InProgress);
    }

    #[test]
    fn start_game_is_idempotent() {
        let mut room = make_room();
        for _ in 0..4 { add(&mut room); }
        assert!(room.start_game().is_ok());
        assert!(room.start_game().is_err(), "Cannot start an already-started game");
    }

    #[test]
    fn start_game_broadcasts_game_state_to_all_players() {
        let mut room = make_room();
        let (_id1, mut rx1) = add(&mut room);
        let (_id2, mut rx2) = add(&mut room);
        let (_id3, mut rx3) = add(&mut room);
        let (_id4, mut rx4) = add(&mut room);
        room.start_game().unwrap();
        // Each player should have received a GameState message.
        let check = |rx: &mut mpsc::UnboundedReceiver<WsMessage>| {
            matches!(rx.try_recv(), Ok(WsMessage::GameState(_)))
        };
        assert!(check(&mut rx1), "Player 1 did not receive GameState");
        assert!(check(&mut rx2), "Player 2 did not receive GameState");
        assert!(check(&mut rx3), "Player 3 did not receive GameState");
        assert!(check(&mut rx4), "Player 4 did not receive GameState");
    }

    // ── handle_message ────────────────────────────────────────────────────────

    #[test]
    fn ping_is_a_noop() {
        let mut room = make_room();
        let (id, mut rx) = add(&mut room);
        room.handle_message(id, WsMessage::Ping);
        assert!(rx.try_recv().is_err(), "Ping should not produce a message");
    }

    #[test]
    fn leave_room_disconnects_player() {
        let mut room = make_room();
        let (id, _rx) = add(&mut room);
        room.handle_message(id, WsMessage::LeaveRoom);
        assert!(!room.players[&id].connected);
    }

    #[test]
    fn place_bid_before_game_start_is_ignored() {
        let mut room = make_room();
        let (id, mut rx) = add(&mut room);
        room.handle_message(id, WsMessage::PlaceBid { bid: Bid::Pass });
        // No game state → no broadcast.
        assert!(rx.try_recv().is_err());
    }

    #[tokio::test]
    async fn place_bid_during_game_broadcasts_game_state() {
        let mut room = make_room();
        let (_id0, mut rx0) = add(&mut room);
        let (_id1, mut rx1) = add(&mut room);
        let (_id2, _rx2) = add(&mut room);
        let (_id3, _rx3) = add(&mut room);
        room.start_game().unwrap();

        // Drain the start_game GameState broadcasts.
        let _ = rx0.try_recv();
        let _ = rx1.try_recv();

        // The bidding phase starts at player after dealer (dealer=0 → bidding starts at 1).
        // Player at position 0 is NOT the first bidder, but we test that a valid bid
        // from the correct player broadcasts a new GameState.
        let gs = room.game_state.as_ref().unwrap();
        let first_bidder_pos = gs.current_player;
        let first_bidder_id = room.order[first_bidder_pos];

        room.handle_message(first_bidder_id, WsMessage::PlaceBid { bid: Bid::Pass });

        // At least one player receives GameState.
        let received = [rx0.try_recv(), rx1.try_recv()]
            .iter()
            .any(|r| matches!(r, Ok(WsMessage::GameState(_))));
        assert!(received, "PlaceBid should broadcast GameState to connected players");
    }

    #[tokio::test]
    async fn invalid_bid_sends_error_to_bidder_only() {
        let mut room = make_room();
        let (id0, mut rx0) = add(&mut room);
        let (_id1, mut rx1) = add(&mut room);
        let (_id2, _rx2) = add(&mut room);
        let (_id3, _rx3) = add(&mut room);
        room.start_game().unwrap();

        // Drain start_game broadcasts.
        let _ = rx0.try_recv();
        let _ = rx1.try_recv();

        // If id0 is NOT the current bidder, a bid from them is invalid (NotPlayerTurn).
        let gs = room.game_state.as_ref().unwrap();
        let first_bidder_pos = gs.current_player;

        if room.order[first_bidder_pos] != id0 {
            // id0 is not the current bidder — error goes to id0.
            room.handle_message(id0, WsMessage::PlaceBid { bid: Bid::Pass });
            assert!(
                matches!(rx0.try_recv(), Ok(WsMessage::Error(_))),
                "Wrong bidder should receive an error"
            );
            assert!(
                rx1.try_recv().is_err(),
                "Other players should not receive anything"
            );
        }
    }

    #[test]
    fn unknown_player_handle_message_is_noop() {
        let mut room = make_room();
        add(&mut room);
        // A player not in the room sends a message — should not panic.
        room.handle_message(Uuid::new_v4(), WsMessage::Ping);
    }

    // ── room summary ──────────────────────────────────────────────────────────

    #[test]
    fn room_summary_reflects_player_count() {
        let mut room = make_room();
        add(&mut room);
        add(&mut room);
        let summary = RoomSummary::from(&room);
        assert_eq!(summary.player_count, 2);
        assert_eq!(summary.status, "Waiting");
    }

    #[test]
    fn room_summary_status_updates_after_start() {
        let mut room = make_room();
        for _ in 0..4 { add(&mut room); }
        room.start_game().unwrap();
        let summary = RoomSummary::from(&room);
        assert_eq!(summary.status, "InProgress");
    }

    // ── slot occupancy ────────────────────────────────────────────────────────

    #[test]
    fn add_player_fills_slots_in_order() {
        let mut room = make_room();
        let (id, _rx) = add(&mut room);
        assert!(matches!(room.slots[0], SlotOccupant::Human { user_id, .. } if user_id == id));
        assert!(matches!(room.slots[1], SlotOccupant::Empty));
    }

    #[test]
    fn remove_player_sets_bot_when_in_progress() {
        let mut room = make_room();
        let (id, _rx) = add(&mut room);
        for _ in 0..3 { add(&mut room); }
        room.start_game().unwrap();
        room.remove_player(id);
        assert!(matches!(room.slots[0], SlotOccupant::Bot));
    }

    #[test]
    fn human_count_returns_connected_humans() {
        let mut room = make_room();
        add(&mut room);
        add(&mut room);
        assert_eq!(room.human_count(), 2);
    }

    // ── game-start integration ────────────────────────────────────────────────
    //
    // These tests mirror the logic inside `handle_socket`:
    //   1. Each player joins via `add_player` (WebSocket connection).
    //   2. After the 4th player the handler checks `is_full()` and sets
    //      status → Starting, then broadcasts `RoomStarting`.
    //   3. After the 3-second countdown it calls `start_game()`.
    //
    // We collapse the countdown to zero here so tests run instantly.

    /// Simulates `handle_socket`'s game-start check: after the 4th player
    /// joins the room transitions to Starting, RoomStarting is broadcast, and
    /// `start_game()` completes successfully.
    #[test]
    fn game_auto_starts_after_fourth_player_joins() {
        let mut room = make_room();
        let (_, mut rx0) = add(&mut room);
        let (_, mut rx1) = add(&mut room);
        let (_, mut rx2) = add(&mut room);

        // 3 players: not full yet.
        assert!(!room.is_full());
        assert_eq!(room.status, RoomStatus::Waiting);

        let (_, mut rx3) = add(&mut room);

        // Replicate the `should_start` check from handle_socket.
        let should_start = room.is_full() && room.status == RoomStatus::Waiting;
        assert!(should_start, "Room must be detected as ready to start");

        // Replicate what handle_socket does: set Starting and broadcast RoomStarting.
        room.status = RoomStatus::Starting;
        room.broadcast(WsMessage::RoomStarting(
            crate::ws::messages::RoomStartingPayload {
                room_id: room.id,
                countdown_seconds: 3,
            },
        ));

        // Every player must receive RoomStarting.
        let is_starting = |rx: &mut mpsc::UnboundedReceiver<WsMessage>| {
            matches!(rx.try_recv(), Ok(WsMessage::RoomStarting(_)))
        };
        assert!(is_starting(&mut rx0), "Player 0 did not receive RoomStarting");
        assert!(is_starting(&mut rx1), "Player 1 did not receive RoomStarting");
        assert!(is_starting(&mut rx2), "Player 2 did not receive RoomStarting");
        assert!(is_starting(&mut rx3), "Player 3 did not receive RoomStarting");

        // Simulate the countdown expiring: start the game.
        assert!(room.start_game().is_ok());
        assert_eq!(room.status, RoomStatus::InProgress);
        assert!(room.game_state.is_some(), "game_state must be set after start_game");

        // Every player must receive the initial GameState broadcast.
        let got_game_state = |rx: &mut mpsc::UnboundedReceiver<WsMessage>| {
            matches!(rx.try_recv(), Ok(WsMessage::GameState(_)))
        };
        assert!(got_game_state(&mut rx0), "Player 0 did not receive initial GameState");
        assert!(got_game_state(&mut rx1), "Player 1 did not receive initial GameState");
        assert!(got_game_state(&mut rx2), "Player 2 did not receive initial GameState");
        assert!(got_game_state(&mut rx3), "Player 3 did not receive initial GameState");
    }

    /// The countdown fires only once: if a room has already transitioned away
    /// from Starting (e.g. a player left and it was reset), `start_game` must
    /// NOT be called — i.e., calling it when already InProgress returns Err.
    #[test]
    fn game_start_is_not_called_twice() {
        let mut room = make_room();
        for _ in 0..4 { add(&mut room); }
        room.start_game().unwrap();
        assert_eq!(room.status, RoomStatus::InProgress);

        // A second call (simulating a delayed countdown task waking up) must fail.
        let result = room.start_game();
        assert!(result.is_err(), "start_game must be idempotent — second call must fail");
    }

    /// Only 3 players present: `is_full()` is false and the start check must
    /// NOT fire, keeping the room in Waiting state.
    #[test]
    fn game_does_not_start_with_fewer_than_four_players() {
        let mut room = make_room();
        add(&mut room);
        add(&mut room);
        add(&mut room);

        let should_start = room.is_full() && room.status == RoomStatus::Waiting;
        assert!(!should_start, "should_start must be false with only 3 players");
        assert_eq!(room.status, RoomStatus::Waiting);
    }
}

/// Public summary of a room (returned by GET /rooms and GET /rooms/:id).
#[derive(serde::Serialize, Clone)]
pub struct RoomSummary {
    pub id: Uuid,
    pub name: String,
    pub player_count: usize,
    pub private: bool,
    pub status: String,
    pub invite_code: Option<String>,
    pub turn_seconds: u16,
}

impl From<&Room> for RoomSummary {
    fn from(r: &Room) -> Self {
        RoomSummary {
            id: r.id,
            name: r.name.clone(),
            player_count: r.human_count(),
            private: r.private,
            status: r.status.as_str().to_string(),
            invite_code: r.invite_code.clone(),
            turn_seconds: r.turn_seconds,
        }
    }
}
