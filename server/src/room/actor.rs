//! The room actor task (AD3, AD21): lobby lifecycle and the game loop.
use super::bot::{bot_action, sameh_action};
use super::log::{ActBy, LogEntry, LogRecord, LOG_VERSION};
use super::{
    turn_duration, Conn, FinishedGame, JoinError, RoomCmd, RoomConfig, RoomDeps, RoomSummary,
    SeatRecord,
    SeatUser, Seeds,
};
use crate::ws::protocol::{
    ClientMsg, ErrorMsg, PhraseId, PhraseMsg, RoomStateMsg, RoomStatus, SeatOccupant, ServerMsg,
    ViewMsg,
};
use chrono::{DateTime, Utc};
use game_core::ai::sameh_record::{GameRecord, Source};
use game_core::{Action, Event, Game, GameConfig, GameError, Phase, Seat};
use rand::SeedableRng;
use rand_chacha::ChaCha20Rng;
use std::collections::HashMap;
use tokio::sync::{mpsc, watch};
use tokio::time::{sleep_until, Instant};
use uuid::Uuid;

/// D22: at most one phrase per seat in this window; extras are dropped silently.
const PHRASE_COOLDOWN: std::time::Duration = std::time::Duration::from_secs(3);

/// What the single pending timer will do when it fires.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Wake {
    BotFill,
    Start,
    Turn(TurnKind),
    NextRound,
    Takeover(usize),
}

/// What a pending turn applies when it fires; fixed when the turn is scheduled (AD27).
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum TurnKind {
    /// A connected human ran out of time: safe action.
    Deadline,
    /// An Away seat: safe action at bot pace.
    Safe,
    /// A bot seat: Expert bot action.
    Bot,
}

/// Who controls an in-game seat.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Controller {
    Human,
    Away { since: Instant },
    Bot,
}

impl Controller {
    #[cfg(test)]
    fn name(self) -> &'static str {
        match self {
            Controller::Human => "Human",
            Controller::Away { .. } => "Away",
            Controller::Bot => "Bot",
        }
    }
}

#[derive(Clone, Debug)]
enum Occupant {
    Empty,
    Human(SeatUser),
    Bot,
    /// SamehTheBot (D45): at most one per room.
    Sameh,
}

pub(super) struct Actor {
    cfg: RoomConfig,
    deps: RoomDeps,
    rx: mpsc::Receiver<RoomCmd>,
    summary_tx: watch::Sender<RoomSummary>,
    seats: [Occupant; 4],
    conns: HashMap<Uuid, Conn>,
    status: RoomStatus,
    game: Option<Game>,
    controllers: [Controller; 4],
    bot_rngs: Vec<ChaCha20Rng>,
    seeds: Seeds,
    timer: Option<(Instant, Wake)>,
    /// When the room was opened; the Quick Join host wait counts from here (D56).
    created: Instant,
    /// When empty seats fill with bots: set once at creation, never moved by joins or leaves (D62).
    fill_at: Instant,
    /// End of the UI pause (deal preview / trick sweep) before the pending turn (D28, AD33).
    turn_ready: Instant,
    started_at: Option<DateTime<Utc>>,
    last_phrase: [Option<Instant>; 4],
    left_early: [bool; 4],
    /// Seats the Expert took over after 60 s away; never cleared (D53).
    taken_over: [bool; 4],
    /// Seats whose human explicitly left mid-game; they cannot return (D27, AD32).
    left: [bool; 4],
    /// Autopilot seats already added to `game_autopilot_seats` by this actor.
    autopilot_reported: i64,
    /// True once `run` counted this room in `game_rooms_active`.
    counted: bool,
    /// SamehTheBot's record of this game and his seat (G3); `None` when history is off.
    sameh_rec: Option<(Seat, GameRecord)>,
}

/// Zeroes this room's share of the gauges and counts an abandoned game when the actor ends.
impl Drop for Actor {
    fn drop(&mut self) {
        if self.autopilot_reported != 0 {
            crate::metrics::autopilot_delta(-self.autopilot_reported);
        }
        if self.counted {
            crate::metrics::room_delta(-1);
            if self.status == RoomStatus::InProgress {
                crate::metrics::game_abandoned();
            }
        }
    }
}

fn millis(d: std::time::Duration) -> u32 {
    u32::try_from(d.as_millis()).unwrap_or(u32::MAX)
}

fn protocol_error(code: &str, message: &str) -> ServerMsg {
    ServerMsg::Error(ErrorMsg { code: code.to_string(), message: message.to_string() })
}

impl Actor {
    pub(super) fn new(
        cfg: RoomConfig,
        deps: RoomDeps,
        rx: mpsc::Receiver<RoomCmd>,
    ) -> (Actor, watch::Receiver<RoomSummary>) {
        let seats = [
            Occupant::Human(cfg.creator.clone()),
            Occupant::Empty,
            Occupant::Empty,
            Occupant::Empty,
        ];
        let seeds = Seeds::new(deps.seeds);
        let created = Instant::now();
        let wait = if cfg.private { deps.timings.private_cap } else { deps.timings.bot_fill };
        let fill_at = created + wait;
        let timer = Some((fill_at, Wake::BotFill));
        let initial = summarize(&cfg, &seats, RoomStatus::Waiting, &[false; 4]);
        let (summary_tx, summary_rx) = watch::channel(initial);
        let actor = Actor {
            cfg,
            deps,
            rx,
            summary_tx,
            seats,
            conns: HashMap::new(),
            status: RoomStatus::Waiting,
            game: None,
            controllers: [Controller::Human; 4],
            bot_rngs: Vec::new(),
            seeds,
            timer,
            created,
            fill_at,
            turn_ready: Instant::now(),
            started_at: None,
            last_phrase: [None; 4],
            left_early: [false; 4],
            taken_over: [false; 4],
            left: [false; 4],
            autopilot_reported: 0,
            counted: false,
            sameh_rec: None,
        };
        (actor, summary_rx)
    }

    pub(super) fn id(&self) -> Uuid {
        self.cfg.id
    }

    pub(super) async fn run(mut self) {
        self.counted = true;
        crate::metrics::room_delta(1);
        loop {
            let next = self.next_wake();
            tokio::select! {
                cmd = self.rx.recv() => match cmd {
                    Some(c) => self.handle(c),
                    None => break,
                },
                wake = wait_timer(next) => {
                    // A fired Takeover must not clear the turn timer.
                    if !matches!(wake, Wake::Takeover(_)) {
                        self.timer = None;
                    }
                    self.on_wake(wake);
                }
            }
            self.sync_autopilot();
            if self.should_exit() {
                break;
            }
        }
        self.deps.registry.write().await.remove(&self.cfg.id);
    }

    /// Reports the change in human seats not under their player's control (AD39).
    fn sync_autopilot(&mut self) {
        let now = if self.status == RoomStatus::InProgress {
            self.seats
                .iter()
                .zip(self.controllers.iter())
                .filter(|(o, c)| matches!(o, Occupant::Human(_)) && **c != Controller::Human)
                .count() as i64
        } else {
            0
        };
        if now != self.autopilot_reported {
            crate::metrics::autopilot_delta(now - self.autopilot_reported);
            self.autopilot_reported = now;
        }
    }

    /// The earliest of the single turn/lobby timer and the derived Takeover deadlines.
    fn next_wake(&self) -> Option<(Instant, Wake)> {
        let mut best = self.timer;
        if self.status == RoomStatus::InProgress {
            for (i, c) in self.controllers.iter().enumerate() {
                if let Controller::Away { since } = c {
                    let at = *since + self.deps.timings.takeover;
                    if best.is_none_or(|(b, _)| at < b) {
                        best = Some((at, Wake::Takeover(i)));
                    }
                }
            }
        }
        best
    }

    fn should_exit(&self) -> bool {
        match self.status {
            RoomStatus::Waiting | RoomStatus::Starting => self.humans().next().is_none(),
            RoomStatus::Finished => self.conns.is_empty(),
            RoomStatus::InProgress => false,
        }
    }

    fn humans(&self) -> impl Iterator<Item = &SeatUser> {
        self.seats.iter().filter_map(|o| match o {
            Occupant::Human(u) => Some(u),
            _ => None,
        })
    }

    fn seat_of(&self, user_id: Uuid) -> Option<usize> {
        self.seats
            .iter()
            .position(|o| matches!(o, Occupant::Human(u) if u.user_id == user_id))
    }

    fn handle(&mut self, cmd: RoomCmd) {
        match cmd {
            RoomCmd::Join { user, reply } => {
                let _ = reply.send(self.join(user));
            }
            RoomCmd::Leave { user_id, reply } => {
                let _ = reply.send(self.leave(user_id));
            }
            RoomCmd::StartNow { user_id, reply } => {
                let _ = reply.send(self.start_now(user_id));
            }
            RoomCmd::Connect { user_id, conn, reply } => {
                let _ = reply.send(self.connect(user_id, conn));
            }
            RoomCmd::Disconnect { user_id, conn_id } => self.disconnect(user_id, conn_id),
            RoomCmd::Kick { user_id } => self.kick(user_id),
            RoomCmd::Client { user_id, msg } => self.client(user_id, msg),
            #[cfg(test)]
            RoomCmd::Inspect { reply } => {
                let _ = reply.send(super::Inspect {
                    game: self.game.clone(),
                    controllers: [
                        self.controllers[0].name(),
                        self.controllers[1].name(),
                        self.controllers[2].name(),
                        self.controllers[3].name(),
                    ],
                    left_early: self.left_early,
                });
            }
        }
    }

    /// Fills every empty seat with a bot, the first of them SamehTheBot unless he already sits (D45).
    fn fill_with_bots(&mut self) {
        let mut has_sameh = self.seats.iter().any(|o| matches!(o, Occupant::Sameh));
        for s in self.seats.iter_mut() {
            if matches!(s, Occupant::Empty) {
                *s = if has_sameh { Occupant::Bot } else { Occupant::Sameh };
                has_sameh = true;
            }
        }
        self.lobby_changed();
    }

    /// The host is the lowest connected human seat, else the lowest human seat; computed, never stored
    /// (D57, AD60d). A host whose phone locked must not block everyone.
    fn host(&self) -> Option<usize> {
        let human = |o: &Occupant| matches!(o, Occupant::Human(_));
        self.seats
            .iter()
            .position(|o| matches!(o, Occupant::Human(u) if self.conns.contains_key(&u.user_id)))
            .or_else(|| self.seats.iter().position(human))
    }

    /// Time until a Quick Join host may start with bots; `None` = now (D56, D63).
    fn host_wait_left(&self) -> Option<std::time::Duration> {
        if !self.cfg.quick {
            return None;
        }
        let left = (self.created + self.deps.timings.host_wait).saturating_duration_since(Instant::now());
        (!left.is_zero()).then_some(left)
    }

    /// "Start now": only the host, while the room is `Waiting`; a Quick Join room makes the host wait 20 s first.
    fn start_now(&mut self, user_id: Uuid) -> Result<(), JoinError> {
        if self.seat_of(user_id).is_none() || self.seat_of(user_id) != self.host() {
            return Err(JoinError::NotInRoom);
        }
        if self.status != RoomStatus::Waiting {
            return Err(JoinError::Started);
        }
        if self.host_wait_left().is_some() {
            return Err(JoinError::TooEarly);
        }
        self.fill_with_bots();
        Ok(())
    }

    fn join(&mut self, user: SeatUser) -> Result<Seat, JoinError> {
        if let Some(i) = self.seat_of(user.user_id) {
            if self.left[i] {
                return Err(JoinError::Left);
            }
            return seat(i);
        }
        if matches!(self.status, RoomStatus::InProgress | RoomStatus::Finished) {
            return Err(JoinError::Started);
        }
        let i = self
            .seats
            .iter()
            .position(|o| matches!(o, Occupant::Empty))
            .ok_or(JoinError::Full)?;
        self.seats[i] = Occupant::Human(user);
        self.lobby_changed();
        seat(i)
    }

    fn leave(&mut self, user_id: Uuid) -> Result<(), JoinError> {
        let i = self.seat_of(user_id).ok_or(JoinError::NotInRoom)?;
        self.conns.remove(&user_id);
        match self.status {
            RoomStatus::Waiting | RoomStatus::Starting => {
                self.seats[i] = Occupant::Empty;
                self.lobby_changed();
            }
            RoomStatus::InProgress => {
                self.left[i] = true;
                if self.game.as_ref().is_some_and(|g| g.round() < 18) {
                    self.left_early[i] = true; // D27
                }
                self.controllers[i] = Controller::Bot;
                self.announce();
                self.hand_pending_turn_to_bot(i);
            }
            RoomStatus::Finished => self.announce(),
        }
        Ok(())
    }

    /// D27: a leaver's seat is the bot's at once. If the leaver holds the pending turn, it
    /// becomes a bot turn: a human deadline is cut to bot pace (never before the UI pause
    /// ends) and views are re-sent so clients drop the stale countdown (AD33).
    fn hand_pending_turn_to_bot(&mut self, i: usize) {
        let to_act = self.game.as_ref().and_then(Game::to_act).map(Seat::index);
        if to_act != Some(i) {
            return;
        }
        match self.timer {
            Some((_, Wake::Turn(TurnKind::Deadline))) => {
                let at = (Instant::now() + self.deps.timings.bot_move).max(self.turn_ready);
                self.timer = Some((at, Wake::Turn(TurnKind::Bot)));
                self.send_views(&[]);
            }
            Some((at, Wake::Turn(TurnKind::Safe))) => {
                self.timer = Some((at, Wake::Turn(TurnKind::Bot)));
            }
            _ => {}
        }
    }

    fn connect(&mut self, user_id: Uuid, conn: Conn) -> Result<Seat, JoinError> {
        let i = self.seat_of(user_id).ok_or(JoinError::NotInRoom)?;
        if self.left[i] {
            return Err(JoinError::NotInRoom);
        }
        // Replaces (and thereby closes) any earlier connection of this user.
        if let Some(old) = self.conns.insert(user_id, conn) {
            old.replaced.store(crate::ws::handler::CLOSE_REPLACED, std::sync::atomic::Ordering::SeqCst);
        }
        if self.status == RoomStatus::InProgress {
            self.controllers[i] = Controller::Human;
        }
        self.announce();
        if let (Some(s), Some(c)) = (Seat::new(i as u8), self.conns.get(&user_id)) {
            if let Some(msg) = self.view_msg(s, vec![]) {
                let _ = c.tx.send(ServerMsg::View(msg));
            }
        }
        seat(i)
    }

    /// Ends a suspended or deleted account's part in this room. Waiting or starting: the seat is freed
    /// (`leave`). Started: the connection closes with 4003 and the seat goes Away (D13); it is not a
    /// leave, so `left_early` stays false. Not seated here: nothing.
    fn kick(&mut self, user_id: Uuid) {
        let Some(i) = self.seat_of(user_id) else { return };
        if let Some(c) = self.conns.get(&user_id) {
            c.replaced.store(crate::ws::handler::CLOSE_SUSPENDED, std::sync::atomic::Ordering::SeqCst);
        }
        if self.status != RoomStatus::InProgress {
            let _ = self.leave(user_id);
            return;
        }
        self.conns.remove(&user_id);
        self.controllers[i] = Controller::Away { since: Instant::now() };
        self.announce();
    }

    fn disconnect(&mut self, user_id: Uuid, conn_id: u64) {
        let current = self.conns.get(&user_id).is_some_and(|c| c.id == conn_id);
        if !current {
            return;
        }
        self.conns.remove(&user_id);
        if let (Some(i), RoomStatus::InProgress) = (self.seat_of(user_id), self.status) {
            self.controllers[i] = Controller::Away { since: Instant::now() };
        }
        self.announce();
    }

    fn client(&mut self, user_id: Uuid, msg: ClientMsg) {
        match msg {
            ClientMsg::Ping => {}
            ClientMsg::Leave => {
                let _ = self.leave(user_id);
            }
            ClientMsg::Act { action } => self.act(user_id, action),
            ClientMsg::Phrase { phrase } => self.phrase(user_id, phrase),
        }
    }

    fn act(&mut self, user_id: Uuid, action: Action) {
        let Some(i) = self.seat_of(user_id) else {
            self.send_to(user_id, protocol_error("NOT_IN_ROOM", "not seated in this room"));
            return;
        };
        let Some(seat) = Seat::new(i as u8) else { return };
        if self.status != RoomStatus::InProgress || self.game.is_none() {
            self.send_to(user_id, protocol_error("NOT_STARTED", "the game has not started"));
            return;
        }
        if self.controllers[i] != Controller::Human {
            self.send_to(user_id, protocol_error("NOT_YOUR_SEAT", "your seat is not under your control"));
            return;
        }
        if let Err(e) = self.apply_and_broadcast(seat, action, ActBy::Human) {
            self.send_to(user_id, protocol_error(&format!("{e:?}"), &e.to_string()));
        }
    }

    /// The one path every applied action takes (human, safe or bot): apply, broadcast, schedule.
    fn apply_and_broadcast(&mut self, seat: Seat, action: Action, by: ActBy) -> Result<(), GameError> {
        let Some(game) = self.game.as_mut() else { return Ok(()) };
        let events = game.apply(seat, action)?;
        crate::metrics::decision(
            by,
            Instant::now().saturating_duration_since(self.turn_ready).as_secs_f64(),
        );
        // Logged before the broadcast (AD29); only successful actions get here.
        self.log(LogEntry::Act { seat, action, by });
        self.after_change(events);
        Ok(())
    }

    /// Hands an entry to the log writer; a closed writer never stops the game.
    fn log(&self, entry: LogEntry) {
        let _ = self.deps.log.send(LogRecord { room_id: self.cfg.id, entry });
    }

    /// Builds one seat's `ViewMsg`, including the human deadline (AD28).
    fn view_msg(&self, seat: Seat, events: Vec<Event>) -> Option<ViewMsg> {
        let game = self.game.as_ref()?;
        let deadline_ms = match self.timer {
            Some((at, Wake::Turn(TurnKind::Deadline))) if self.status == RoomStatus::InProgress => Some(
                u32::try_from(at.saturating_duration_since(Instant::now()).as_millis())
                    .unwrap_or(u32::MAX),
            ),
            _ => None,
        };
        Some(ViewMsg { view: game.view(seat), events, deadline_ms })
    }

    fn phrase(&mut self, user_id: Uuid, phrase: PhraseId) {
        let Some(i) = self.seat_of(user_id) else {
            self.send_to(user_id, protocol_error("NOT_IN_ROOM", "not seated in this room"));
            return;
        };
        let Some(seat) = Seat::new(i as u8) else { return };
        let now = Instant::now();
        if self.last_phrase[i].is_some_and(|t| now.saturating_duration_since(t) < PHRASE_COOLDOWN) {
            return;
        }
        self.last_phrase[i] = Some(now);
        let msg = ServerMsg::Phrase(PhraseMsg { seat, phrase });
        for c in self.conns.values() {
            let _ = c.tx.send(msg.clone());
        }
    }

    /// Sends every connected seat its own view plus the public `events`, then finishes
    /// the game or schedules the next timed step.
    fn after_change(&mut self, events: Vec<Event>) {
        self.record_sameh_round();
        if self.game.as_ref().is_some_and(|g| g.phase() == Phase::GameOver) {
            self.send_views(&events);
            self.finish();
        } else {
            // Schedule first so `deadline_ms` in the views reflects the new turn.
            self.schedule_turn(&events);
            self.send_views(&events);
        }
    }

    /// Arms the single timer for the next decision or round start (AD27, D28).
    fn schedule_turn(&mut self, batch: &[Event]) {
        let first = batch.iter().any(|e| matches!(e, Event::RoundStarted { .. }));
        let tricked = batch.iter().any(|e| matches!(e, Event::TrickWon { .. }));
        self.schedule_at(first, tricked);
    }

    fn schedule_at(&mut self, first_decision: bool, after_trick: bool) {
        if self.status != RoomStatus::InProgress {
            return;
        }
        let Some(game) = &self.game else { return };
        let t = self.deps.timings;
        match game.phase() {
            Phase::RoundOver => {
                self.timer = Some((Instant::now() + t.next_round, Wake::NextRound));
            }
            Phase::GameOver => {}
            _ => {
                let Some(s) = game.to_act() else { return };
                // UI pause before anyone decides: deal preview and/or trick sweep (D28).
                let mut pause = std::time::Duration::ZERO;
                if after_trick {
                    pause += t.after_trick;
                }
                if first_decision {
                    pause += t.deal_preview;
                }
                // Humans get the full turn after the pause (D28); bot-paced seats move when the
                // pause is over, never faster than bot pace (AD33).
                let (kind, d) = match self.controllers[s.index()] {
                    Controller::Human => {
                        (TurnKind::Deadline, pause + turn_duration(self.cfg.turn_seconds))
                    }
                    Controller::Away { .. } => (TurnKind::Safe, pause.max(t.bot_move)),
                    Controller::Bot => (TurnKind::Bot, pause.max(t.bot_move)),
                };
                let now = Instant::now();
                self.turn_ready = now + pause;
                self.timer = Some((now + d, Wake::Turn(kind)));
            }
        }
    }

    /// A pending turn fired: apply the safe action or the bot's action for the seat to act.
    fn on_turn(&mut self, kind: TurnKind) {
        let Some(game) = self.game.as_ref() else { return };
        let Some(seat) = game.to_act() else { return };
        let i = seat.index();
        match kind {
            TurnKind::Deadline => crate::metrics::timeout(crate::metrics::TimeoutReason::Deadline),
            TurnKind::Safe => crate::metrics::timeout(crate::metrics::TimeoutReason::Away),
            TurnKind::Bot => {}
        }
        let by = if kind == TurnKind::Bot { ActBy::Bot } else { ActBy::Safe };
        let chosen = match kind {
            TurnKind::Deadline | TurnKind::Safe => game.safe_action(seat),
            TurnKind::Bot if matches!(self.seats[i], Occupant::Sameh) => sameh_action(game, seat),
            TurnKind::Bot => match self.bot_rngs.get_mut(i) {
                Some(rng) => bot_action(game, seat, rng),
                None => None,
            },
        };
        if let Some(action) = chosen {
            match self.apply_and_broadcast(seat, action, by) {
                Ok(()) => return,
                Err(e) => tracing::error!(error = %e, seat = i, "timed action rejected; using safe action"),
            }
        } else {
            tracing::error!(seat = i, "no timed action; using safe action");
        }
        let Some(game) = self.game.as_ref() else { return };
        match game.safe_action(seat) {
            Some(a) => {
                if let Err(e) = self.apply_and_broadcast(seat, a, ActBy::Safe) {
                    tracing::error!(error = %e, seat = i, "safe action failed; game is stuck");
                    crate::metrics::game_stuck();
                }
            }
            None => {
                tracing::error!(seat = i, "safe action failed; game is stuck");
                crate::metrics::game_stuck();
            }
        }
    }

    /// A fresh record when history is on and a seat is SamehTheBot (id is random, never the room id).
    fn new_sameh_record(&self) -> Option<(Seat, GameRecord)> {
        self.deps.sameh_history.as_ref()?;
        let i = self.seats.iter().position(|o| matches!(o, Occupant::Sameh))?;
        let seat = Seat::new(i as u8)?;
        let rec = GameRecord::new(
            Uuid::new_v4().to_string(),
            Utc::now().to_rfc3339(),
            Source::Online,
            game_core::ai::sameh::POLICY,
            false,
            seat,
        );
        Some((seat, rec))
    }

    /// Adds the round that just ended to his record (a no-op in any other phase).
    fn record_sameh_round(&mut self) {
        let (Some(game), Some((seat, rec))) = (self.game.as_ref(), self.sameh_rec.as_mut()) else { return };
        rec.add_round(&game.view(*seat), game.round_actions());
    }

    /// Hands the finished record to the history writer; a closed writer never stops the game.
    fn send_sameh_record(&mut self) {
        if let (Some((_, rec)), Some(tx)) = (self.sameh_rec.take(), self.deps.sameh_history.as_ref()) {
            let _ = tx.send(rec);
        }
    }

    fn next_round(&mut self) {
        let seed = self.seeds.next();
        let Some(game) = self.game.as_mut() else { return };
        match game.start_round(seed) {
            Ok(events) => {
                let round = game.round();
                self.log(LogEntry::Round { round, seed });
                self.after_change(events);
            }
            Err(e) => tracing::error!(error = %e, "could not start the next round"),
        }
    }

    fn finish(&mut self) {
        let Some(result) = self.game.as_ref().and_then(|g| g.final_result().cloned()) else {
            return;
        };
        if self.status != RoomStatus::InProgress {
            return;
        }
        self.status = RoomStatus::Finished;
        crate::metrics::game_finished();
        self.timer = None;
        self.send_sameh_record();
        let seats = self
            .seats
            .iter()
            .enumerate()
            .filter_map(|(i, o)| {
                let seat = Seat::new(i as u8)?;
                Some(match o {
                    Occupant::Human(u) => {
                        SeatRecord {
                            seat,
                            user_id: Some(u.user_id),
                            username: u.username.clone(),
                            left_early: self.left_early[i],
                            taken_over: self.taken_over[i],
                        }
                    }
                    Occupant::Sameh => SeatRecord {
                        seat,
                        user_id: None,
                        username: game_core::ai::sameh::NAME.to_string(),
                        left_early: false,
                        taken_over: false,
                    },
                    _ => SeatRecord {
                        seat,
                        user_id: None,
                        username: "Bot".to_string(),
                        left_early: false,
                        taken_over: false,
                    },
                })
            })
            .collect();
        let now = Utc::now();
        let _ = self.deps.recorder.send(FinishedGame {
            room_id: self.cfg.id,
            seats,
            result,
            started_at: self.started_at.unwrap_or(now),
            finished_at: now,
            tag: self.cfg.tag,
        });
        self.announce();
    }

    fn on_wake(&mut self, wake: Wake) {
        match wake {
            Wake::BotFill => {
                if self.status != RoomStatus::Waiting {
                    return;
                }
                // D62: a private or club table nobody is connected to any more closes instead of filling.
                if self.cfg.private && self.conns.is_empty() {
                    for s in self.seats.iter_mut() {
                        *s = Occupant::Empty;
                    }
                    self.announce();
                    return;
                }
                self.fill_with_bots();
            }
            Wake::Start => {
                if self.status == RoomStatus::Starting {
                    self.start_game();
                }
            }
            Wake::Turn(kind) => self.on_turn(kind),
            Wake::Takeover(i) => {
                if matches!(self.controllers.get(i), Some(Controller::Away { .. })) {
                    self.controllers[i] = Controller::Bot;
                    self.taken_over[i] = true;
                }
            }
            Wake::NextRound => self.next_round(),
        }
    }

    /// Applies Waiting/Starting transitions after a seat change, then announces.
    fn lobby_changed(&mut self) {
        let full = self.seats.iter().all(|o| !matches!(o, Occupant::Empty));
        match (self.status, full) {
            (RoomStatus::Waiting, true) => {
                self.status = RoomStatus::Starting;
                self.timer = Some((Instant::now() + self.deps.timings.start_countdown, Wake::Start));
            }
            (RoomStatus::Starting, false) => {
                self.status = RoomStatus::Waiting;
                self.timer = None;
            }
            _ => {}
        }
        if self.status == RoomStatus::Waiting && self.timer.is_none() {
            // Back from Starting: the original fill time, or now if it already passed (D62).
            self.timer = Some((self.fill_at.max(Instant::now()), Wake::BotFill));
        }
        self.announce();
    }

    fn start_game(&mut self) {
        let seed = self.seeds.next();
        let game = Game::new(GameConfig::default(), seed);
        self.log(LogEntry::Start { v: LOG_VERSION, cfg: GameConfig::default(), seed, turn_seconds: self.cfg.turn_seconds });
        self.bot_rngs = (0..4).map(|_| ChaCha20Rng::from_seed(self.seeds.next())).collect();
        let now = Instant::now();
        for (i, o) in self.seats.iter().enumerate() {
            self.controllers[i] = match o {
                Occupant::Human(u) if self.conns.contains_key(&u.user_id) => Controller::Human,
                // A seated human who is not connected is Away (D13): safe actions, bot at 60 s.
                Occupant::Human(_) => Controller::Away { since: now },
                _ => Controller::Bot,
            };
        }
        self.sameh_rec = self.new_sameh_record();
        self.game = Some(game);
        crate::metrics::game_started();
        self.status = RoomStatus::InProgress;
        self.started_at = Some(Utc::now());
        self.timer = None;
        self.announce();
        // Round 1 RoundStarted is discarded by Game::new (N4): the state is the view.
        self.schedule_at(true, false);
        self.send_views(&[]);
    }

    /// Broadcasts `RoomState` and publishes the summary.
    fn announce(&mut self) {
        let msg = ServerMsg::RoomState(self.room_state());
        for c in self.conns.values() {
            let _ = c.tx.send(msg.clone());
        }
        self.summary_tx.send_replace(summarize(&self.cfg, &self.seats, self.status, &self.left));
    }

    fn send_views(&self, events: &[Event]) {
        for (i, o) in self.seats.iter().enumerate() {
            let (Occupant::Human(u), Some(s)) = (o, Seat::new(i as u8)) else { continue };
            let (Some(c), Some(msg)) = (self.conns.get(&u.user_id), self.view_msg(s, events.to_vec())) else {
                continue;
            };
            let _ = c.tx.send(ServerMsg::View(msg));
        }
    }

    fn room_state(&self) -> RoomStateMsg {
        let starts_in_ms = match (self.status, self.timer) {
            (RoomStatus::Starting, Some((at, Wake::Start))) => Some(
                u32::try_from(at.saturating_duration_since(Instant::now()).as_millis())
                    .unwrap_or(u32::MAX),
            ),
            _ => None,
        };
        RoomStateMsg {
            room_id: self.cfg.id,
            status: self.status,
            seats: self
                .seats
                .iter()
                .map(|o| match o {
                    Occupant::Empty => SeatOccupant::Empty,
                    Occupant::Bot => SeatOccupant::Bot,
                    Occupant::Sameh => SeatOccupant::SamehTheBot,
                    Occupant::Human(u) => SeatOccupant::Human {
                        user_id: u.user_id,
                        username: u.username.clone(),
                        connected: self.conns.contains_key(&u.user_id),
                        avatar: u.avatar,
                    },
                })
                .collect(),
            private: self.cfg.private,
            invite_code: self.cfg.invite_code.clone(),
            turn_seconds: self.cfg.turn_seconds,
            starts_in_ms,
            host: match self.status {
                RoomStatus::Waiting | RoomStatus::Starting => self.host().and_then(|i| u8::try_from(i).ok()),
                _ => None,
            },
            bots_in_ms: (self.status == RoomStatus::Waiting).then(|| millis(self.fill_at.saturating_duration_since(Instant::now()))),
            start_in_ms: if self.status == RoomStatus::Waiting { self.host_wait_left().map(millis) } else { None },
        }
    }

    fn send_to(&self, user_id: Uuid, msg: ServerMsg) {
        if let Some(c) = self.conns.get(&user_id) {
            let _ = c.tx.send(msg);
        }
    }
}

fn seat(i: usize) -> Result<Seat, JoinError> {
    u8::try_from(i).ok().and_then(Seat::new).ok_or(JoinError::NotInRoom)
}

async fn wait_timer(timer: Option<(Instant, Wake)>) -> Wake {
    match timer {
        Some((at, wake)) => {
            sleep_until(at).await;
            wake
        }
        None => std::future::pending().await,
    }
}

/// Lobby summary; seats whose human explicitly left a running game (`left`) are not members.
fn summarize(cfg: &RoomConfig, seats: &[Occupant; 4], status: RoomStatus, left: &[bool; 4]) -> RoomSummary {
    let humans: Vec<&SeatUser> = seats
        .iter()
        .enumerate()
        .filter_map(|(i, o)| match o {
            Occupant::Human(u) if !left[i] => Some(u),
            _ => None,
        })
        .collect();
    RoomSummary {
        id: cfg.id,
        name: cfg.name.clone(),
        player_count: humans.len(),
        private: cfg.private,
        status,
        invite_code: cfg.invite_code.clone(),
        turn_seconds: cfg.turn_seconds,
        open_seats: seats.iter().filter(|o| matches!(o, Occupant::Empty)).count(),
        all_beta: humans.iter().all(|u| u.beta),
        members: humans.iter().map(|u| u.user_id).collect(),
        tag: cfg.tag,
        creator: cfg.creator.user_id,
    }
}

#[cfg(test)]
mod tests {
    /// A master seed whose round 1 is void when the human passes (found by scanning; Expert bots all pass too).
    const VOID_SEED: u8 = 1;
    use super::super::*;
    use super::super::log::{apply_entry, replay, ActBy, LogEntry, LogRecord};
    use game_core::Phase;
    use game_core::ai::sameh_record::{GameRecord, Source};
    use crate::avatar::Avatar;
    use crate::ws::protocol::{RoomStatus, SeatOccupant, ServerMsg};
    use std::time::Duration;
    use tokio::sync::mpsc::UnboundedReceiver;
    use game_core::{Action, Event};
    use crate::ws::protocol::{PhraseId, ViewMsg};
    use tokio::time::Instant;

    fn user(name: &str) -> SeatUser {
        SeatUser { user_id: Uuid::new_v4(), username: name.to_string(), beta: true, avatar: Avatar { face: 0, color: 0 } }
    }

    fn timings() -> RoomTimings {
        RoomTimings {
            bot_fill: Duration::from_secs(60),
            host_wait: Duration::from_secs(20),
            start_countdown: Duration::from_secs(3),
            ..RoomTimings::instant()
        }
    }

    struct Fixture {
        registry: Registry,
        handle: RoomHandle,
        id: Uuid,
        log: std::sync::Mutex<(UnboundedReceiver<LogRecord>, Vec<LogEntry>)>,
    }

    async fn room(creator: &SeatUser, t: RoomTimings) -> Fixture {
        room_rec(creator, t).await.0
    }

    async fn room_rec(
        creator: &SeatUser,
        t: RoomTimings,
    ) -> (Fixture, UnboundedReceiver<FinishedGame>) {
        room_rec_seeded(creator, t, [7; 32]).await
    }

    async fn room_rec_seeded(
        creator: &SeatUser,
        t: RoomTimings,
        seed: [u8; 32],
    ) -> (Fixture, UnboundedReceiver<FinishedGame>) {
        room_full(creator, t, seed, None).await
    }

    async fn room_full(
        creator: &SeatUser,
        t: RoomTimings,
        seed: [u8; 32],
        sameh_history: Option<mpsc::UnboundedSender<GameRecord>>,
    ) -> (Fixture, UnboundedReceiver<FinishedGame>) {
        room_kind(creator, t, seed, sameh_history, false, false).await
    }

    /// A room of a given kind: `private` (D62 cap) and `quick` (D63 host wait).
    async fn room_kind(
        creator: &SeatUser,
        t: RoomTimings,
        seed: [u8; 32],
        sameh_history: Option<mpsc::UnboundedSender<GameRecord>>,
        private: bool,
        quick: bool,
    ) -> (Fixture, UnboundedReceiver<FinishedGame>) {
        let registry: Registry = Default::default();
        let (rec, rec_rx) = mpsc::unbounded_channel();
        let (log_tx, log_rx) = mpsc::unbounded_channel();
        let id = Uuid::new_v4();
        let cfg = RoomConfig {
            id,
            name: "t".into(),
            private,
            invite_code: None,
            turn_seconds: 10,
            creator: creator.clone(),
            tag: crate::results::GameTag::None,
            quick,
        };
        let deps = RoomDeps {
            registry: registry.clone(),
            timings: t,
            seeds: SeedSource::Fixed(seed),
            recorder: rec,
            sameh_history,
            log: log_tx,
        };
        let handle = spawn_room(cfg, deps).await;
        (Fixture { registry, handle, id, log: std::sync::Mutex::new((log_rx, Vec::new())) }, rec_rx)
    }

    async fn join(f: &Fixture, u: &SeatUser) -> Result<Seat, JoinError> {
        let (tx, rx) = oneshot::channel();
        f.handle.tx.send(RoomCmd::Join { user: u.clone(), reply: tx }).await.expect("send");
        rx.await.expect("reply")
    }

    async fn leave(f: &Fixture, u: &SeatUser) -> Result<(), JoinError> {
        let (tx, rx) = oneshot::channel();
        f.handle.tx.send(RoomCmd::Leave { user_id: u.user_id, reply: tx }).await.expect("send");
        rx.await.expect("reply")
    }

    async fn connect(
        f: &Fixture,
        u: &SeatUser,
        id: u64,
    ) -> (Result<Seat, JoinError>, UnboundedReceiver<ServerMsg>) {
        let (ctx, crx) = mpsc::unbounded_channel();
        let (tx, rx) = oneshot::channel();
        let conn = Conn { id, tx: ctx, replaced: Default::default() };
        f.handle
            .tx
            .send(RoomCmd::Connect { user_id: u.user_id, conn, reply: tx })
            .await
            .expect("send");
        (rx.await.expect("reply"), crx)
    }

    async fn settle() {
        tokio::time::sleep(Duration::from_millis(1)).await;
    }

    fn drain(rx: &mut UnboundedReceiver<ServerMsg>) -> Vec<ServerMsg> {
        let mut v = Vec::new();
        while let Ok(m) = rx.try_recv() {
            v.push(m);
        }
        v
    }

    fn last_room_state(msgs: &[ServerMsg]) -> Option<&crate::ws::protocol::RoomStateMsg> {
        msgs.iter().rev().find_map(|m| match m {
            ServerMsg::RoomState(r) => Some(r),
            _ => None,
        })
    }

    #[tokio::test(start_paused = true)]
    async fn joined_player_broadcast_with_real_seat() {
        let a = user("a");
        let b = user("b");
        let f = room(&a, timings()).await;
        let (_, mut rx_a) = connect(&f, &a, 1).await;
        settle().await;
        drain(&mut rx_a);
        assert_eq!(join(&f, &b).await, Ok(Seat::new(1).expect("seat")));
        settle().await;
        let msgs = drain(&mut rx_a);
        let rs = last_room_state(&msgs).expect("room state");
        assert!(matches!(&rs.seats[1], SeatOccupant::Human { user_id, .. } if *user_id == b.user_id));
        assert!(matches!(&rs.seats[0], SeatOccupant::Human { user_id, .. } if *user_id == a.user_id));
        assert_eq!(rs.status, RoomStatus::Waiting);
    }

    #[tokio::test(start_paused = true)]
    async fn start_broadcast_when_fourth_seat_fills() {
        let users: Vec<SeatUser> = (0..4).map(|i| user(&format!("u{i}"))).collect();
        let f = room(&users[0], timings()).await;
        let mut rxs = Vec::new();
        for (i, u) in users.iter().enumerate() {
            if i > 0 {
                join(&f, u).await.expect("join");
            }
            let (r, rx) = connect(&f, u, i as u64).await;
            assert!(r.is_ok());
            rxs.push(rx);
        }
        settle().await;
        for rx in rxs.iter_mut() {
            let msgs = drain(rx);
            let rs = last_room_state(&msgs).expect("room state");
            assert_eq!(rs.status, RoomStatus::Starting);
            assert!(rs.starts_in_ms.is_some());
            assert!(!msgs.iter().any(|m| matches!(m, ServerMsg::View(_))));
        }
        tokio::time::sleep(Duration::from_secs(4)).await;
        for (i, rx) in rxs.iter_mut().enumerate() {
            let msgs = drain(rx);
            let rs = last_room_state(&msgs).expect("room state");
            assert_eq!(rs.status, RoomStatus::InProgress);
            let views: Vec<_> = msgs
                .iter()
                .filter_map(|m| match m {
                    ServerMsg::View(v) => Some(v),
                    _ => None,
                })
                .collect();
            assert_eq!(views.len(), 1);
            assert_eq!(views[0].view.seat.index(), i);
            assert!(views[0].events.is_empty());
        }
    }

    #[tokio::test(start_paused = true)]
    async fn join_is_idempotent() {
        let a = user("a");
        let b = user("b");
        let f = room(&a, timings()).await;
        assert_eq!(join(&f, &a).await, Ok(Seat::new(0).expect("seat")));
        let s1 = join(&f, &b).await;
        assert_eq!(s1, join(&f, &b).await);
        assert_eq!(f.handle.summary.borrow().player_count, 2);
    }

    #[tokio::test(start_paused = true)]
    async fn full_started_and_not_in_room() {
        let users: Vec<SeatUser> = (0..4).map(|i| user(&format!("u{i}"))).collect();
        let f = room(&users[0], RoomTimings { bot_move: Duration::from_secs(60), ..timings() }).await;
        for u in &users[1..] {
            join(&f, u).await.expect("join");
        }
        let extra = user("x");
        assert_eq!(join(&f, &extra).await, Err(JoinError::Full));
        assert_eq!(leave(&f, &extra).await, Err(JoinError::NotInRoom));
        assert_eq!(connect(&f, &extra, 9).await.0, Err(JoinError::NotInRoom));
        tokio::time::sleep(Duration::from_secs(4)).await;
        assert_eq!(f.handle.summary.borrow().status, RoomStatus::InProgress);
        assert_eq!(join(&f, &extra).await, Err(JoinError::Started));
    }

    #[tokio::test(start_paused = true)]
    async fn leave_in_waiting_frees_seat() {
        let a = user("a");
        let b = user("b");
        let c = user("c");
        let f = room(&a, timings()).await;
        join(&f, &b).await.expect("join");
        leave(&f, &b).await.expect("leave");
        assert_eq!(f.handle.summary.borrow().player_count, 1);
        assert_eq!(f.handle.summary.borrow().open_seats, 3);
        assert_eq!(join(&f, &c).await, Ok(Seat::new(1).expect("seat")));
    }

    #[tokio::test(start_paused = true)]
    async fn leave_during_starting_returns_to_waiting() {
        let users: Vec<SeatUser> = (0..4).map(|i| user(&format!("u{i}"))).collect();
        let f = room(&users[0], timings()).await;
        let (_, mut rx0) = connect(&f, &users[0], 1).await;
        for u in &users[1..] {
            join(&f, u).await.expect("join");
        }
        settle().await;
        assert_eq!(last_room_state(&drain(&mut rx0)).expect("rs").status, RoomStatus::Starting);
        leave(&f, &users[3]).await.expect("leave");
        settle().await;
        let msgs = drain(&mut rx0);
        let rs = last_room_state(&msgs).expect("rs");
        assert_eq!(rs.status, RoomStatus::Waiting);
        assert_eq!(rs.seats[3], SeatOccupant::Empty);
        assert_eq!(rs.starts_in_ms, None);
        // The countdown was cancelled: no game starts.
        tokio::time::sleep(Duration::from_secs(10)).await;
        assert_eq!(f.handle.summary.borrow().status, RoomStatus::Waiting);
    }

    #[tokio::test(start_paused = true)]
    async fn bot_fill_after_timeout() {
        let a = user("a");
        let f = room(&a, timings()).await;
        let (_, mut rx) = connect(&f, &a, 1).await;
        settle().await;
        drain(&mut rx);
        tokio::time::sleep(Duration::from_secs(59)).await;
        assert!(drain(&mut rx).is_empty());
        tokio::time::sleep(Duration::from_secs(2)).await;
        let msgs = drain(&mut rx);
        let rs = last_room_state(&msgs).expect("rs");
        assert_eq!(rs.status, RoomStatus::Starting);
        assert!(matches!(rs.seats[0], SeatOccupant::Human { .. }));
        assert_eq!(rs.seats[1..], [SeatOccupant::SamehTheBot, SeatOccupant::Bot, SeatOccupant::Bot]);
    }

    #[tokio::test(start_paused = true)]
    async fn second_connect_replaces_first() {
        let a = user("a");
        let f = room(&a, timings()).await;
        let (_, mut old) = connect(&f, &a, 1).await;
        let (r, mut new) = connect(&f, &a, 2).await;
        assert!(r.is_ok());
        settle().await;
        assert!(!drain(&mut new).is_empty());
        drain(&mut old);
        assert!(matches!(old.try_recv(), Err(mpsc::error::TryRecvError::Disconnected)));
        // A stale disconnect of the old connection is ignored.
        f.handle.tx.send(RoomCmd::Disconnect { user_id: a.user_id, conn_id: 1 }).await.expect("send");
        settle().await;
        assert!(last_room_state(&drain(&mut new)).is_none());
    }

    #[tokio::test(start_paused = true)]
    async fn room_exits_when_last_human_leaves() {
        let a = user("a");
        let f = room(&a, timings()).await;
        assert!(f.registry.read().await.contains_key(&f.id));
        leave(&f, &a).await.expect("leave");
        settle().await;
        assert!(!f.registry.read().await.contains_key(&f.id));
    }

    // ---- game loop (T3) ----

    fn views(msgs: &[ServerMsg]) -> Vec<&ViewMsg> {
        msgs.iter()
            .filter_map(|m| match m {
                ServerMsg::View(v) => Some(v),
                _ => None,
            })
            .collect()
    }

    async fn act(f: &Fixture, u: &SeatUser, action: Action) {
        f.handle
            .tx
            .send(RoomCmd::Client { user_id: u.user_id, msg: ClientMsg::Act { action } })
            .await
            .expect("send");
    }

    fn pick(view: &game_core::PlayerView, prefer_pass: bool) -> Option<Action> {
        if prefer_pass && view.legal_actions.contains(&Action::Pass) {
            return Some(Action::Pass);
        }
        view.legal_actions.first().copied()
    }

    /// The seat whose action produced this batch, if the batch starts with an action.
    fn actor_seat(events: &[Event]) -> Option<usize> {
        events.iter().find_map(|e| match e {
            Event::DashDecided { seat, .. }
            | Event::Called { seat, .. }
            | Event::Passed { seat }
            | Event::Estimated { seat, .. }
            | Event::Confirmed { seat, .. }
            | Event::Raised { seat, .. }
            | Event::CardPlayed { seat, .. } => Some(seat.index()),
            _ => None,
        })
    }

    fn pacing_timings() -> RoomTimings {
        RoomTimings {
            bot_fill: Duration::from_secs(1),
            start_countdown: Duration::ZERO,
            bot_move: Duration::from_millis(1000),
            after_trick: Duration::from_millis(2000),
            next_round: Duration::from_millis(5000),
            deal_preview: Duration::from_millis(3000),
            ..RoomTimings::instant()
        }
    }

    const TOL: Duration = Duration::from_millis(40);

    fn near(gap: Duration, expected: Duration) -> bool {
        gap + TOL >= expected && gap <= expected + TOL
    }

    /// Drives a lone human at seat 0 (3 bots) in 10 ms steps and checks every gap.
    async fn run_pacing(
        prefer_pass: bool,
        seed: [u8; 32],
        mut stop: impl FnMut(&[Event]) -> bool,
    ) -> (u32, u32, u32, u32) {
        let a = user("a");
        let f = room_rec_seeded(&a, pacing_timings(), seed).await.0;
        let (_, mut rx) = connect(&f, &a, 1).await;
        let mut prev: Option<(Instant, Vec<Event>)> = None;
        let (mut bot_checked, mut after_trick_checked, mut round_checked, mut deal_checked) = (0, 0, 0, 0);
        for _ in 0..40_000 {
            tokio::time::sleep(Duration::from_millis(10)).await;
            let msgs = drain(&mut rx);
            let now = Instant::now();
            for v in views(&msgs) {
                if let Some((t0, pe)) = &prev {
                    let gap = now - *t0;
                    let started = v.events.iter().any(|e| matches!(e, Event::RoundStarted { .. }));
                    if started {
                        assert!(
                            pe.iter().any(|e| matches!(e, Event::RoundScored { .. } | Event::RoundVoid { .. })),
                            "round started without a finished round"
                        );
                        assert!(near(gap, Duration::from_millis(5000)), "next round gap {gap:?}");
                        round_checked += 1;
                    } else if actor_seat(&v.events).is_some_and(|s| s != 0) {
                        // AD33: bots move after the UI pause or at bot pace, whichever is longer.
                        let tricked = pe.iter().any(|e| matches!(e, Event::TrickWon { .. }));
                        let dealt = pe.is_empty() || pe.iter().any(|e| matches!(e, Event::RoundStarted { .. }));
                        if dealt {
                            deal_checked += 1;
                        }
                        let want = Duration::from_millis(if dealt {
                            3000
                        } else if tricked {
                            2000
                        } else {
                            1000
                        });
                        assert!(near(gap, want), "bot gap {gap:?}, expected {want:?}");
                        bot_checked += 1;
                        if tricked {
                            after_trick_checked += 1;
                        }
                    }
                }
                prev = Some((now, v.events.clone()));
                if stop(&v.events) {
                    return (bot_checked, after_trick_checked, round_checked, deal_checked);
                }
                if let Some(action) = pick(&v.view, prefer_pass) {
                    act(&f, &a, action).await;
                }
            }
        }
        panic!("stop condition never reached");
    }

    #[tokio::test(start_paused = true)]
    async fn bot_pacing_and_next_round_after_scored_round() {
        let mut rounds_started = 0;
        let (bots, tricks, rounds, deals) = run_pacing(false, [7; 32], |ev| {
            if ev.iter().any(|e| matches!(e, Event::RoundStarted { .. })) {
                rounds_started += 1;
            }
            rounds_started >= 1
        })
        .await;
        assert!(bots > 10, "bot moves checked: {bots}");
        assert!(tricks > 0, "after-trick gaps checked: {tricks}");
        assert!(deals > 0, "deal-preview gaps checked: {deals}");
        assert_eq!(rounds, 1);
    }

    #[tokio::test(start_paused = true)]
    async fn next_round_after_void_round() {
        let mut saw_void = false;
        let (_, _, rounds, _) = run_pacing(true, [VOID_SEED; 32], |ev| {
            if ev.iter().any(|e| matches!(e, Event::RoundVoid { .. })) {
                saw_void = true;
            }
            saw_void && ev.iter().any(|e| matches!(e, Event::RoundStarted { .. }))
        })
        .await;
        assert!(saw_void);
        assert_eq!(rounds, 1);
    }

    #[tokio::test(start_paused = true)]
    async fn wrong_seat_act_errors_only_the_sender() {
        let a = user("a");
        let b = user("b");
        let f = room(&a, pacing_timings()).await;
        join(&f, &b).await.expect("join");
        let (_, mut rx_a) = connect(&f, &a, 1).await;
        let (_, mut rx_b) = connect(&f, &b, 2).await;
        tokio::time::sleep(Duration::from_millis(1100)).await;
        let msgs_a = drain(&mut rx_a);
        drain(&mut rx_b);
        let view = views(&msgs_a).last().map(|v| v.view.clone()).expect("a view");
        let turn = match view.phase {
            game_core::Phase::Dash { turn } => turn.index(),
            other => panic!("unexpected first phase {other:?}"),
        };
        let (sender, mut rx_s, mut rx_o) =
            if turn == 0 { (&b, rx_b, rx_a) } else { (&a, rx_a, rx_b) };
        act(&f, sender, Action::Pass).await;
        tokio::time::sleep(Duration::from_millis(5)).await;
        let got = drain(&mut rx_s);
        assert_eq!(got.len(), 1, "{got:?}");
        assert!(matches!(&got[0], ServerMsg::Error(e) if e.code == "NotYourTurn"));
        assert!(drain(&mut rx_o).is_empty());
    }

    #[tokio::test(start_paused = true)]
    async fn act_before_start_and_from_stranger() {
        let a = user("a");
        let f = room(&a, timings()).await;
        let (_, mut rx) = connect(&f, &a, 1).await;
        settle().await;
        drain(&mut rx);
        act(&f, &a, Action::Pass).await;
        settle().await;
        assert!(matches!(&drain(&mut rx)[..], [ServerMsg::Error(e)] if e.code == "NOT_STARTED"));
    }

    fn collect_cards(v: &serde_json::Value, out: &mut Vec<(String, String)>) {
        match v {
            serde_json::Value::Object(m) => {
                if let (Some(serde_json::Value::String(s)), Some(serde_json::Value::String(r))) =
                    (m.get("suit"), m.get("rank"))
                {
                    out.push((s.clone(), r.clone()));
                }
                m.values().for_each(|x| collect_cards(x, out));
            }
            serde_json::Value::Array(a) => a.iter().for_each(|x| collect_cards(x, out)),
            _ => {}
        }
    }

    #[tokio::test(start_paused = true)]
    async fn seat2_never_sees_other_cards() {
        let users: Vec<SeatUser> = (0..3).map(|i| user(&format!("u{i}"))).collect();
        let t = RoomTimings { bot_fill: Duration::from_secs(1), ..RoomTimings::instant() };
        let f = room(&users[0], t).await;
        join(&f, &users[1]).await.expect("join");
        assert_eq!(join(&f, &users[2]).await, Ok(Seat::new(2).expect("seat")));
        let (_, mut rx) = connect(&f, &users[2], 1).await;
        let mut public: Vec<(String, String)> = Vec::new();
        let mut finished = false;
        let mut messages = 0;
        for _ in 0..20_000 {
            tokio::time::sleep(Duration::from_millis(10)).await;
            for m in drain(&mut rx) {
                messages += 1;
                if let ServerMsg::View(v) = &m {
                    assert_eq!(v.view.seat.index(), 2);
                    for e in &v.events {
                        if let Event::CardPlayed { card, .. } = e {
                            let mut c = Vec::new();
                            collect_cards(&serde_json::to_value(card).expect("json"), &mut c);
                            public.extend(c);
                        }
                    }
                    let mut own = Vec::new();
                    collect_cards(&serde_json::to_value(&v.view.hand).expect("json"), &mut own);
                    let mut found = Vec::new();
                    collect_cards(&serde_json::to_value(&m).expect("json"), &mut found);
                    for c in found {
                        assert!(
                            own.contains(&c) || public.contains(&c),
                            "seat 2 was sent a hidden card {c:?}"
                        );
                    }
                    if v.view.phase == game_core::Phase::GameOver {
                        finished = true;
                    }
                    if let Some(action) = pick(&v.view, false) {
                        act(&f, &users[2], action).await;
                    }
                }
            }
            if finished {
                break;
            }
        }
        assert!(finished, "game did not finish after {messages} messages");
        assert!(messages > 100);
    }

    /// AD2/AD38: no round's seed reaches a client before that round is scored or void, including
    /// the resync view of a mid-round reconnect; every seed is then revealed right after the end.
    #[tokio::test(start_paused = true)]
    async fn seeds_stay_secret_until_round_end_across_reconnects() {
        let a = user("a");
        let t = RoomTimings { bot_fill: Duration::from_secs(1), ..RoomTimings::instant() };
        let f = room(&a, t).await;
        let (_, mut rx) = connect(&f, &a, 1).await;
        let mut conn_id = 1;
        let mut reconnected_in: Vec<u8> = Vec::new();
        let mut msgs: Vec<String> = Vec::new();
        let mut finished = false;
        for _ in 0..20_000 {
            tokio::time::sleep(Duration::from_millis(10)).await;
            let mut reconnect = false;
            for m in drain(&mut rx) {
                msgs.push(serde_json::to_string(&m).expect("json"));
                if let ServerMsg::View(v) = &m {
                    let round = v.view.round;
                    if v.events.iter().any(|e| matches!(e, Event::TrickWon { .. })) && !reconnected_in.contains(&round) {
                        reconnected_in.push(round);
                        reconnect = true;
                    }
                    if v.view.phase == Phase::GameOver {
                        finished = true;
                    }
                    if let Some(action) = pick(&v.view, false) {
                        act(&f, &a, action).await;
                    }
                }
            }
            if reconnect && !finished {
                conn_id += 1;
                let (seat, new_rx) = connect(&f, &a, conn_id).await;
                assert!(seat.is_ok());
                msgs.extend(drain(&mut rx).iter().map(|m| serde_json::to_string(m).expect("json")));
                rx = new_rx;
            }
            if finished {
                break;
            }
        }
        assert!(finished, "game did not finish");
        assert_eq!(reconnected_in.len(), 18, "a mid-round reconnect in every round");
        let seeds: Vec<(u8, String)> = log_entries(&f)
            .iter()
            .filter_map(|e| match e {
                LogEntry::Start { seed, .. } => Some((1, game_core::fairness::to_hex(seed))),
                LogEntry::Round { round, seed } => Some((*round, game_core::fairness::to_hex(seed))),
                LogEntry::Act { .. } => None,
            })
            .collect();
        assert_eq!(seeds.len(), 18);
        for (round, hex) in &seeds {
            let first = msgs.iter().position(|m| m.contains(hex.as_str()));
            let first = first.unwrap_or_else(|| panic!("round {round} seed never revealed"));
            let ServerMsg::View(v) = serde_json::from_str::<ServerMsg>(&msgs[first]).expect("parse") else {
                panic!("round {round} seed first sent outside a view");
            };
            let reveal = v
                .events
                .iter()
                .position(|e| matches!(e, Event::DealRevealed { round: r, seed, .. } if r == round && seed == hex))
                .unwrap_or_else(|| panic!("round {round} seed sent outside DealRevealed"));
            let ended = v.events.iter().position(|e| match e {
                Event::RoundScored { result } => result.round == *round,
                Event::RoundVoid { round: r, .. } => r == round,
                _ => false,
            });
            assert!(ended.is_some_and(|i| i < reveal), "round {round} seed revealed before the round ended");
        }
    }

    #[tokio::test(start_paused = true)]
    async fn all_bot_game_finishes_and_records_once() {
        let a = user("a");
        let t = RoomTimings { bot_fill: Duration::from_secs(1), ..RoomTimings::instant() };
        let (f, mut rec) = room_rec(&a, t).await;
        let (_, _rx) = connect(&f, &a, 1).await;
        f.handle.tx.send(RoomCmd::Disconnect { user_id: a.user_id, conn_id: 1 }).await.expect("send");
        tokio::time::sleep(Duration::from_secs(600)).await;
        let g = rec.try_recv().expect("one finished game");
        assert_eq!(g.room_id, f.id);
        assert_eq!(g.seats.len(), 4);
        assert_eq!(g.seats[0].user_id, Some(a.user_id));
        assert!(g.seats[1..].iter().all(|s| s.user_id.is_none()));
        assert_eq!(g.seats[1].username, "SamehTheBot");
        assert!(g.seats[2..].iter().all(|s| s.username == "Bot"));
        assert!(!g.seats[0].left_early, "a dropped human is not an early leaver");
        assert_eq!(g.result.scores.len(), 4);
        assert!(rec.try_recv().is_err());
        // Finished with nobody connected: the room leaves the registry.
        assert!(!f.registry.read().await.contains_key(&f.id));
    }

    #[tokio::test(start_paused = true)]
    async fn explicit_leave_in_game_marks_left_early_d27() {
        let a = user("a");
        let t = RoomTimings { bot_fill: Duration::from_secs(1), ..RoomTimings::instant() };
        let (f, mut rec) = room_rec(&a, t).await;
        let (_, _rx) = connect(&f, &a, 1).await;
        tokio::time::sleep(Duration::from_millis(1500)).await;
        leave(&f, &a).await.expect("leave");
        tokio::time::sleep(Duration::from_secs(600)).await;
        let g = rec.try_recv().expect("one finished game");
        assert!(g.seats[0].left_early);
        assert!(g.seats[1..].iter().all(|s| !s.left_early));
    }

    #[tokio::test(start_paused = true)]
    async fn phrases_broadcast_with_rate_limit() {
        let a = user("a");
        let b = user("b");
        let f = room(&a, timings()).await;
        join(&f, &b).await.expect("join");
        let (_, mut rx_a) = connect(&f, &a, 1).await;
        let (_, mut rx_b) = connect(&f, &b, 2).await;
        settle().await;
        drain(&mut rx_a);
        drain(&mut rx_b);
        let say = |u: &SeatUser, p: PhraseId| {
            f.handle.tx.send(RoomCmd::Client { user_id: u.user_id, msg: ClientMsg::Phrase { phrase: p } })
        };
        let phrases = |msgs: Vec<ServerMsg>| -> Vec<(usize, PhraseId)> {
            msgs.into_iter()
                .filter_map(|m| match m {
                    ServerMsg::Phrase(p) => Some((p.seat.index(), p.phrase)),
                    _ => None,
                })
                .collect()
        };
        say(&a, PhraseId::Hello).await.expect("send");
        tokio::time::sleep(Duration::from_secs(1)).await;
        say(&a, PhraseId::GoodGame).await.expect("send"); // dropped (D22)
        say(&b, PhraseId::Thanks).await.expect("send"); // other seat: allowed
        settle().await;
        let want = vec![(0, PhraseId::Hello), (1, PhraseId::Thanks)];
        assert_eq!(phrases(drain(&mut rx_a)), want);
        assert_eq!(phrases(drain(&mut rx_b)), want);
        tokio::time::sleep(Duration::from_millis(2100)).await;
        say(&a, PhraseId::Oops).await.expect("send");
        settle().await;
        assert_eq!(phrases(drain(&mut rx_b)), vec![(0, PhraseId::Oops)]);
    }

    // ---- SamehTheBot seating (D45, AD51) ----

    fn sameh_count(rs: &crate::ws::protocol::RoomStateMsg) -> usize {
        rs.seats.iter().filter(|s| **s == SeatOccupant::SamehTheBot).count()
    }

    #[tokio::test(start_paused = true)]
    async fn solo_creator_gets_one_sameh_then_bots() {
        let a = user("a");
        let f = room(&a, timings()).await;
        let (_, mut rx) = connect(&f, &a, 1).await;
        tokio::time::sleep(Duration::from_secs(61)).await;
        let msgs = drain(&mut rx);
        let rs = last_room_state(&msgs).expect("rs");
        assert!(matches!(rs.seats[0], SeatOccupant::Human { .. }));
        assert_eq!(rs.seats[1..], [SeatOccupant::SamehTheBot, SeatOccupant::Bot, SeatOccupant::Bot]);
    }

    #[tokio::test(start_paused = true)]
    async fn three_humans_get_exactly_one_sameh() {
        let (a, b, c) = (user("a"), user("b"), user("c"));
        let f = room(&a, timings()).await;
        let (_, mut rx) = connect(&f, &a, 1).await;
        join(&f, &b).await.expect("join");
        join(&f, &c).await.expect("join");
        tokio::time::sleep(Duration::from_secs(61)).await;
        let msgs = drain(&mut rx);
        let rs = last_room_state(&msgs).expect("rs");
        assert_eq!(sameh_count(rs), 1);
        assert_eq!(rs.seats[3], SeatOccupant::SamehTheBot);
    }

    #[tokio::test(start_paused = true)]
    async fn four_humans_get_no_sameh() {
        let users: Vec<SeatUser> = (0..4).map(|i| user(&format!("u{i}"))).collect();
        let f = room(&users[0], timings()).await;
        let (_, mut rx) = connect(&f, &users[0], 1).await;
        for u in &users[1..] {
            join(&f, u).await.expect("join");
        }
        tokio::time::sleep(Duration::from_secs(70)).await;
        let msgs = drain(&mut rx);
        let rs = last_room_state(&msgs).expect("rs");
        assert_eq!(rs.status, RoomStatus::InProgress);
        assert_eq!(sameh_count(rs), 0);
    }

    #[tokio::test(start_paused = true)]
    async fn leave_after_fill_and_refill_still_one_sameh() {
        let (a, b) = (user("a"), user("b"));
        let f = room(&a, timings()).await;
        let (_, mut rx) = connect(&f, &a, 1).await;
        join(&f, &b).await.expect("join");
        tokio::time::sleep(Duration::from_secs(61)).await;
        let msgs = drain(&mut rx);
        let rs = last_room_state(&msgs).expect("rs");
        assert_eq!(rs.status, RoomStatus::Starting);
        assert_eq!(sameh_count(rs), 1);
        leave(&f, &b).await.expect("leave");
        settle().await;
        let msgs = drain(&mut rx);
        let rs = last_room_state(&msgs).expect("rs");
        // The fill time has long passed (D62): the seat is refilled at once, not after another wait.
        assert_eq!(rs.status, RoomStatus::Starting);
        assert_eq!(sameh_count(rs), 1, "the refill must not add a second one");
        assert_eq!(rs.seats[1], SeatOccupant::Bot);
    }

    #[tokio::test(start_paused = true)]
    async fn dropped_human_and_leaver_stay_human_on_the_wire() {
        let mut t = table().await;
        at(t.t0, 1000).await;
        t.f.handle.tx.send(RoomCmd::Disconnect { user_id: t.users[1].user_id, conn_id: 1 }).await.expect("send");
        t.f.handle
            .tx
            .send(RoomCmd::Client { user_id: t.users[2].user_id, msg: ClientMsg::Leave })
            .await
            .expect("send");
        settle().await;
        tokio::time::sleep(Duration::from_secs(62)).await;
        assert_eq!(controllers(&t.f).await[1], "Bot");
        assert_eq!(controllers(&t.f).await[2], "Bot");
        let msgs = drain(&mut t.rxs[0]);
        let rs = last_room_state(&msgs).expect("rs");
        assert!(matches!(rs.seats[1], SeatOccupant::Human { .. }));
        assert!(matches!(rs.seats[2], SeatOccupant::Human { .. }));
        assert_eq!(sameh_count(rs), 0);
    }

    #[test]
    fn sameh_action_is_legal_and_deterministic() {
        let g = game_core::Game::new(game_core::GameConfig::default(), [3; 32]);
        let s = g.to_act().expect("seat");
        let a = super::super::bot::sameh_action(&g, s).expect("action");
        assert!(g.legal_actions(s).contains(&a));
        assert_eq!(super::super::bot::sameh_action(&g, s), Some(a));
    }

    // ---- G3: SamehTheBot's online history ----

    async fn played_history(on: bool) -> (Vec<GameRecord>, SeatUser, Uuid) {
        let a = user("alice_secret_name");
        let t = RoomTimings { bot_fill: Duration::from_secs(1), ..RoomTimings::instant() };
        let (htx, mut hrx) = mpsc::unbounded_channel();
        let (f, mut rec) = room_full(&a, t, [9; 32], on.then_some(htx)).await;
        let (_, _rx) = connect(&f, &a, 1).await;
        f.handle.tx.send(RoomCmd::Disconnect { user_id: a.user_id, conn_id: 1 }).await.expect("send");
        tokio::time::sleep(Duration::from_secs(600)).await;
        assert!(rec.try_recv().is_ok(), "game finished");
        let mut out = Vec::new();
        while let Ok(r) = hrx.try_recv() {
            out.push(r);
        }
        (out, a, f.id)
    }

    #[tokio::test(start_paused = true)]
    async fn history_yields_one_clean_18_round_online_record() {
        let (recs, a, room_id) = played_history(true).await;
        assert_eq!(recs.len(), 1);
        let r = &recs[0];
        assert_eq!(r.rounds.len(), 18);
        assert_eq!(r.source, Source::Online);
        assert_eq!(r.seat, Seat::new(1).expect("seat"));
        assert_eq!(r.policy, game_core::ai::sameh::POLICY);
        assert_ne!(r.outcome, game_core::ai::sameh_record::Outcome::Unfinished);
        assert_ne!(r.id, room_id.to_string());
        let json = serde_json::to_string(r).expect("json");
        for secret in [a.username.as_str(), &a.user_id.to_string(), &room_id.to_string(), "seed"] {
            assert!(!json.contains(secret), "record leaks {secret}");
        }
        for round in &r.rounds {
            assert_eq!(round.hand.len(), 13);
            for act in &round.actions {
                if let Action::Play { card } = act {
                    assert!(round.hand.contains(card), "played a card outside his hand");
                }
            }
        }
    }

    #[tokio::test(start_paused = true)]
    async fn history_off_yields_nothing() {
        let (recs, _, _) = played_history(false).await;
        assert!(recs.is_empty());
    }

    #[tokio::test]
    async fn history_writer_appends_one_line_per_game() {
        let dir = std::env::temp_dir().join(format!("sameh-hist-{}", Uuid::new_v4()));
        let path = dir.join("nested").join("g.jsonl");
        let tx = super::super::sameh_history::spawn_history_writer(path.clone());
        let me = Seat::new(1).expect("seat");
        for i in 0..2 {
            let r = GameRecord::new(format!("id{i}"), "d".into(), Source::Online, "p", false, me);
            tx.send(r).expect("send");
        }
        for _ in 0..100 {
            if std::fs::read_to_string(&path).map(|s| s.lines().count() == 2).unwrap_or(false) {
                break;
            }
            tokio::time::sleep(Duration::from_millis(20)).await;
        }
        let text = std::fs::read_to_string(&path).expect("file");
        assert_eq!(text.lines().count(), 2);
        assert!(serde_json::from_str::<GameRecord>(text.lines().next().expect("line")).is_ok());
        let _ = std::fs::remove_dir_all(&dir);
    }

    // ---- M4-T1: controllers, deadlines, takeover ----

    use game_core::{Phase as Ph, PlayerView};

    fn t_default() -> RoomTimings {
        RoomTimings { start_countdown: Duration::from_secs(3), ..RoomTimings::default() }
    }

    struct Table {
        f: Fixture,
        users: Vec<SeatUser>,
        rxs: Vec<UnboundedReceiver<ServerMsg>>,
        /// The instant the game started (round 1 dealt).
        t0: Instant,
    }

    /// Four connected humans (seat i = users[i], conn id i); returns at game start + 1 ms.
    async fn table() -> Table {
        let users: Vec<SeatUser> = (0..4).map(|i| user(&format!("u{i}"))).collect();
        let f = room(&users[0], t_default()).await;
        let t0 = Instant::now() + Duration::from_secs(3);
        let mut rxs = Vec::new();
        for (i, u) in users.iter().enumerate() {
            if i > 0 {
                join(&f, u).await.expect("join");
            }
            let (r, rx) = connect(&f, u, i as u64).await;
            assert!(r.is_ok());
            rxs.push(rx);
        }
        tokio::time::sleep(Duration::from_millis(3001)).await;
        Table { f, users, rxs, t0 }
    }

    async fn inspect(f: &Fixture) -> Inspect {
        let (tx, rx) = oneshot::channel();
        f.handle.tx.send(RoomCmd::Inspect { reply: tx }).await.expect("send");
        rx.await.expect("reply")
    }

    async fn controllers(f: &Fixture) -> [&'static str; 4] {
        inspect(f).await.controllers
    }

    async fn at(t0: Instant, ms: u64) {
        tokio::time::sleep_until(t0 + Duration::from_millis(ms)).await;
    }

    fn turn_of(v: &PlayerView) -> Option<usize> {
        match v.phase {
            Ph::Dash { turn } | Ph::Auction { turn } | Ph::Estimation { turn } | Ph::Playing { turn } => {
                Some(turn.index())
            }
            Ph::Confirm { leader } => Some(leader.index()),
            _ => None,
        }
    }

    /// A reasonable scripted choice: never Dash; the first caller calls, everyone else passes.
    fn choose(v: &PlayerView) -> Option<Action> {
        let legal = &v.legal_actions;
        if legal.contains(&Action::DashDecision { dash: false }) {
            return Some(Action::DashDecision { dash: false });
        }
        if v.high_call.is_none() {
            if let Some(c) = legal.iter().find(|a| matches!(a, Action::Call { .. })) {
                return Some(*c);
            }
        }
        if legal.contains(&Action::Pass) {
            return Some(Action::Pass);
        }
        legal.first().copied()
    }

    /// Drives the `acting` seats in 1 ms steps until `until` or until `on_view` (fed every view
    /// of `obs`, with its arrival time) returns true. Returns whether it stopped early.
    async fn drive(
        t: &mut Table,
        acting: &[usize],
        obs: usize,
        until: Instant,
        mut on_view: impl FnMut(Instant, &ViewMsg) -> bool,
    ) -> bool {
        while Instant::now() < until {
            tokio::time::sleep(Duration::from_millis(1)).await;
            let now = Instant::now();
            for i in 0..4 {
                let msgs = drain(&mut t.rxs[i]);
                let vs = views(&msgs);
                if i == obs && vs.iter().any(|v| on_view(now, v)) {
                    return true;
                }
                if acting.contains(&i) {
                    if let Some(v) = vs.last() {
                        if turn_of(&v.view) == Some(i) {
                            if let Some(a) = choose(&v.view) {
                                act(&t.f, &t.users[i], a).await;
                            }
                        }
                    }
                }
            }
        }
        false
    }

    fn all_events(msgs: &[ServerMsg]) -> Vec<Event> {
        views(msgs).iter().flat_map(|v| v.events.clone()).collect()
    }

    fn drain_all(t: &mut Table) {
        for rx in t.rxs.iter_mut() {
            drain(rx);
        }
    }

    #[tokio::test(start_paused = true)]
    async fn deadline_ms_on_first_view() {
        let mut t = table().await;
        for rx in t.rxs.iter_mut() {
            let msgs = drain(rx);
            let v = views(&msgs).into_iter().last().expect("start view");
            assert_eq!(v.deadline_ms, Some(20_000));
        }
        // Reconnect 4 s in: 16 s remain.
        at(t.t0, 4000).await;
        let (_, mut rx) = connect(&t.f, &t.users[0], 10).await;
        let msgs = drain(&mut rx);
        assert_eq!(views(&msgs).last().expect("view").deadline_ms, Some(16_000));
        // Seats 0 and 2 go Away, seat 3 leaves (Bot): after seat 1 acts the clock is off.
        let f = &t.f;
        for (u, id) in [(&t.users[0], 10u64), (&t.users[2], 2)] {
            f.handle.tx.send(RoomCmd::Disconnect { user_id: u.user_id, conn_id: id }).await.expect("send");
        }
        leave(f, &t.users[3]).await.expect("leave");
        drain_all(&mut t);
        act(&t.f, &t.users[1], Action::DashDecision { dash: false }).await;
        settle().await;
        let msgs = drain(&mut t.rxs[1]);
        let vs = views(&msgs);
        assert!(!vs.is_empty());
        assert!(vs.iter().all(|v| v.deadline_ms.is_none()), "{:?}", vs.iter().map(|v| v.deadline_ms).collect::<Vec<_>>());
        tokio::time::sleep(Duration::from_millis(1000)).await;
        let msgs = drain(&mut t.rxs[1]);
        let vs = views(&msgs);
        assert!(!vs.is_empty());
        assert!(vs.iter().all(|v| v.deadline_ms.is_none()));
    }

    #[tokio::test(start_paused = true)]
    async fn idle_human_gets_safe_action_at_deadline() {
        let mut t = table().await;
        drain_all(&mut t);
        at(t.t0, 19_999).await;
        assert!(all_events(&drain(&mut t.rxs[0])).is_empty());
        at(t.t0, 20_001).await;
        let ev = all_events(&drain(&mut t.rxs[0]));
        assert!(
            ev.iter().any(|e| matches!(e, Event::DashDecided { seat, dash: false } if seat.index() == 1)),
            "{ev:?}"
        );
        assert_eq!(controllers(&t.f).await, ["Human"; 4]);
    }

    #[tokio::test(start_paused = true)]
    async fn human_act_reschedules() {
        let mut t = table().await;
        at(t.t0, 3000).await;
        drain_all(&mut t);
        act(&t.f, &t.users[1], Action::DashDecision { dash: false }).await;
        settle().await;
        let msgs = drain(&mut t.rxs[0]);
        let v = views(&msgs).into_iter().last().expect("view");
        assert_eq!(v.deadline_ms, Some(10_000));
    }

    #[tokio::test(start_paused = true)]
    async fn trick_adds_sweep_pause() {
        let mut t = table().await;
        let until = t.t0 + Duration::from_secs(600);
        let mut got = None;
        let stopped = drive(&mut t, &[0, 1, 2, 3], 0, until, |_, v| {
            if v.events.iter().any(|e| matches!(e, Event::TrickWon { .. })) {
                got = Some((v.deadline_ms, v.view.phase));
                return true;
            }
            false
        })
        .await;
        assert!(stopped);
        let (d, phase) = got.expect("trick");
        assert!(matches!(phase, Ph::Playing { .. }));
        assert_eq!(d, Some(12_000));
    }

    #[tokio::test(start_paused = true)]
    async fn confirm_timeout_confirms() {
        let mut t = table().await;
        let until = t.t0 + Duration::from_secs(600);
        let mut leader = None;
        let stopped = drive(&mut t, &[0, 1, 2, 3], 0, until, |_, v| {
            if let Ph::Confirm { leader: l } = v.view.phase {
                leader = Some((l.index(), v.deadline_ms));
                return true;
            }
            false
        })
        .await;
        assert!(stopped, "never reached Confirm");
        let (l, d) = leader.expect("leader");
        assert_eq!(d, Some(10_000));
        let now = Instant::now();
        drain_all(&mut t);
        tokio::time::sleep(Duration::from_millis(9_999)).await;
        assert!(all_events(&drain(&mut t.rxs[0])).is_empty());
        tokio::time::sleep(Duration::from_millis(2)).await;
        let ev = all_events(&drain(&mut t.rxs[0]));
        assert!(
            ev.iter().any(|e| matches!(e, Event::Confirmed { seat, .. } if seat.index() == l)),
            "{ev:?}"
        );
        assert!(Instant::now() >= now + Duration::from_millis(10_000));
    }

    #[tokio::test(start_paused = true)]
    async fn disconnect_goes_away_then_bot() {
        let mut t = table().await;
        at(t.t0, 1000).await;
        t.f.handle.tx.send(RoomCmd::Disconnect { user_id: t.users[1].user_id, conn_id: 1 }).await.expect("send");
        settle().await;
        assert_eq!(controllers(&t.f).await[1], "Away");
        // Seat 1's first decision is the pending 20 s deadline; later ones come at bot pace.
        let mut prev: Option<(Instant, Vec<Event>)> = None;
        let mut checked = 0;
        let until = t.t0 + Duration::from_millis(61_000 - 2);
        drive(&mut t, &[0, 2, 3], 0, until, |now, v| {
            if actor_seat(&v.events) == Some(1) {
                if let Some((t_prev, pe)) = &prev {
                    if !pe.iter().any(|e| matches!(e, Event::TrickWon { .. })) && now - *t_prev < Duration::from_secs(5) {
                        assert!(near(now - *t_prev, Duration::from_millis(900)), "gap {:?}", now - *t_prev);
                        checked += 1;
                    }
                }
            }
            if !v.events.is_empty() {
                prev = Some((now, v.events.clone()));
            }
            false
        })
        .await;
        assert!(checked > 0, "no Away safe move at bot pace was observed");
        assert_eq!(controllers(&t.f).await[1], "Away");
        tokio::time::sleep(Duration::from_millis(5)).await;
        assert_eq!(controllers(&t.f).await[1], "Bot");
        // The takeover did not stall the game.
        drain_all(&mut t);
        let until = Instant::now() + Duration::from_secs(30);
        let moved = drive(&mut t, &[0, 2, 3], 0, until, |_, v| !v.events.is_empty()).await;
        assert!(moved);
    }

    async fn kick(f: &Fixture, u: &SeatUser) {
        f.handle.tx.send(RoomCmd::Kick { user_id: u.user_id }).await.expect("send");
        settle().await;
    }

    #[tokio::test(start_paused = true)]
    async fn kick_in_waiting_frees_the_seat_and_closes_with_4003() {
        let (a, b) = (user("a"), user("b"));
        let f = room(&a, timings()).await;
        join(&f, &b).await.expect("join");
        let (_, mut rx) = connect(&f, &b, 1).await;
        kick(&f, &b).await;
        assert_eq!(f.handle.summary.borrow().player_count, 1);
        drain(&mut rx);
        assert!(matches!(rx.try_recv(), Err(mpsc::error::TryRecvError::Disconnected)));
        // Not seated: nothing happens.
        kick(&f, &b).await;
        assert_eq!(f.handle.summary.borrow().player_count, 1);
    }

    #[tokio::test(start_paused = true)]
    async fn kick_sets_the_4003_close_code_on_the_connection() {
        let (a, b) = (user("a"), user("b"));
        let f = room(&a, timings()).await;
        join(&f, &b).await.expect("join");
        let (ctx, _crx) = mpsc::unbounded_channel();
        let conn = Conn { id: 1, tx: ctx, replaced: Default::default() };
        let code = conn.replaced.clone();
        let (tx, rx) = oneshot::channel();
        f.handle.tx.send(RoomCmd::Connect { user_id: b.user_id, conn, reply: tx }).await.expect("send");
        rx.await.expect("reply").expect("seat");
        kick(&f, &b).await;
        assert_eq!(code.load(std::sync::atomic::Ordering::SeqCst), 4003);
    }

    #[tokio::test(start_paused = true)]
    async fn kick_during_starting_returns_to_waiting() {
        let users: Vec<SeatUser> = (0..4).map(|i| user(&format!("u{i}"))).collect();
        let f = room(&users[0], timings()).await;
        let (_, mut rx0) = connect(&f, &users[0], 1).await;
        for u in &users[1..] {
            join(&f, u).await.expect("join");
        }
        settle().await;
        assert_eq!(last_room_state(&drain(&mut rx0)).expect("rs").status, RoomStatus::Starting);
        kick(&f, &users[2]).await;
        let msgs = drain(&mut rx0);
        let rs = last_room_state(&msgs).expect("rs");
        assert_eq!((rs.status, rs.seats[2].clone()), (RoomStatus::Waiting, SeatOccupant::Empty));
    }

    #[tokio::test(start_paused = true)]
    async fn kick_in_a_started_game_goes_away_then_bot_without_a_leave() {
        let mut t = table().await;
        at(t.t0, 1000).await;
        let u = t.users[1].clone();
        kick(&t.f, &u).await;
        assert_eq!(controllers(&t.f).await[1], "Away");
        tokio::time::sleep(Duration::from_secs(61)).await;
        assert_eq!(controllers(&t.f).await[1], "Bot");
        assert_eq!(inspect(&t.f).await.left_early, [false; 4]);
    }

    #[tokio::test(start_paused = true)]
    async fn reconnect_restores_human() {
        let mut t = table().await;
        at(t.t0, 1000).await;
        t.f.handle.tx.send(RoomCmd::Disconnect { user_id: t.users[1].user_id, conn_id: 1 }).await.expect("send");
        let until = t.t0 + Duration::from_secs(120);
        let stopped = drive(&mut t, &[0, 2, 3], 0, until, |_, v| {
            turn_of(&v.view) == Some(1) && v.deadline_ms.is_none()
        })
        .await;
        assert!(stopped, "seat 1 never had a pending safe turn");
        assert_eq!(controllers(&t.f).await[1], "Away");
        let (_, mut rx1) = connect(&t.f, &t.users[1], 11).await;
        assert_eq!(controllers(&t.f).await[1], "Human");
        // The pending Safe turn still fires (it does not act).
        tokio::time::sleep(Duration::from_millis(901)).await;
        let ev = all_events(&drain(&mut rx1));
        assert!(ev.iter().any(|e| actor_seat(std::slice::from_ref(e)) == Some(1)), "{ev:?}");
        assert_eq!(controllers(&t.f).await[1], "Human");
        // Its next decision waits a full deadline.
        let until = Instant::now() + Duration::from_secs(120);
        let mut got = None;
        t.rxs[1] = rx1;
        let stopped = drive(&mut t, &[0, 2, 3], 1, until, |_, v| {
            if turn_of(&v.view) == Some(1) && !v.events.is_empty() {
                got = v.deadline_ms;
                return true;
            }
            false
        })
        .await;
        assert!(stopped);
        assert!(got.is_some_and(|d| d >= 10_000), "{got:?}");
    }

    #[tokio::test(start_paused = true)]
    async fn leave_in_game_is_bot_now() {
        let mut t = table().await;
        at(t.t0, 1000).await;
        t.f.handle
            .tx
            .send(RoomCmd::Client { user_id: t.users[2].user_id, msg: ClientMsg::Leave })
            .await
            .expect("send");
        assert_eq!(controllers(&t.f).await, ["Human", "Human", "Bot", "Human"]);
        drain_all(&mut t);
    }

    fn seat_acted(ev: &[Event], seat: usize) -> bool {
        ev.iter().any(|e| actor_seat(std::slice::from_ref(e)) == Some(seat))
    }

    /// D27/AD33: a leaver's pending deadline becomes a bot turn, never before the deal preview ends.
    #[tokio::test(start_paused = true)]
    async fn leave_cuts_pending_deadline_after_preview() {
        let mut t = table().await;
        at(t.t0, 1000).await;
        drain_all(&mut t);
        leave(&t.f, &t.users[1]).await.expect("leave");
        settle().await;
        let msgs = drain(&mut t.rxs[0]);
        let vs = views(&msgs);
        assert!(!vs.is_empty() && vs.iter().all(|v| v.deadline_ms.is_none()), "stale countdown");
        at(t.t0, 9_999).await;
        assert!(!seat_acted(&all_events(&drain(&mut t.rxs[0])), 1));
        at(t.t0, 10_001).await;
        assert!(seat_acted(&all_events(&drain(&mut t.rxs[0])), 1));
    }

    /// D27/AD33: leaving during one's own running turn hands it to the bot at bot pace.
    #[tokio::test(start_paused = true)]
    async fn leave_cuts_pending_deadline_to_bot_pace() {
        let mut t = table().await;
        at(t.t0, 12_000).await;
        drain_all(&mut t);
        leave(&t.f, &t.users[1]).await.expect("leave");
        at(t.t0, 12_899).await;
        assert!(!seat_acted(&all_events(&drain(&mut t.rxs[0])), 1));
        at(t.t0, 12_901).await;
        assert!(seat_acted(&all_events(&drain(&mut t.rxs[0])), 1));
    }

    /// D13: a seated human who is not connected when the game starts is Away, then Bot at 60 s.
    #[tokio::test(start_paused = true)]
    async fn unconnected_human_at_start_is_away() {
        let a = user("a");
        let t = RoomTimings { bot_fill: Duration::from_secs(1), bot_move: Duration::from_secs(1), ..RoomTimings::instant() };
        let f = room(&a, t).await;
        tokio::time::sleep(Duration::from_millis(1500)).await;
        assert_eq!(f.handle.summary.borrow().status, RoomStatus::InProgress);
        assert_eq!(controllers(&f).await, ["Away", "Bot", "Bot", "Bot"]);
        tokio::time::sleep(Duration::from_secs(60)).await;
        assert_eq!(controllers(&f).await[0], "Bot");
    }

    #[tokio::test(start_paused = true)]
    async fn left_player_cannot_reconnect() {
        let t = table().await;
        leave(&t.f, &t.users[2]).await.expect("leave");
        assert_eq!(connect(&t.f, &t.users[2], 50).await.0, Err(JoinError::NotInRoom));
        assert_eq!(join(&t.f, &t.users[2]).await, Err(JoinError::Left));
        assert_eq!(controllers(&t.f).await[2], "Bot");
        // A merely disconnected player may come back.
        t.f.handle.tx.send(RoomCmd::Disconnect { user_id: t.users[3].user_id, conn_id: 3 }).await.expect("send");
        assert!(connect(&t.f, &t.users[3], 51).await.0.is_ok());
        assert_eq!(controllers(&t.f).await[3], "Human");
    }

    #[tokio::test(start_paused = true)]
    async fn dropped_client_reaches_round_18() {
        let a = user("a");
        let (f, mut rec) = room_rec(&a, RoomTimings::default()).await;
        let (_, _rx) = connect(&f, &a, 1).await;
        tokio::time::sleep(Duration::from_secs(64)).await;
        assert_eq!(f.handle.summary.borrow().status, RoomStatus::InProgress);
        f.handle.tx.send(RoomCmd::Disconnect { user_id: a.user_id, conn_id: 1 }).await.expect("send");
        let mut last_round = 0;
        for _ in 0..4000 {
            tokio::time::sleep(Duration::from_secs(1)).await;
            let snapshot = async {
                let (tx, rx) = oneshot::channel();
                f.handle.tx.send(RoomCmd::Inspect { reply: tx }).await.ok()?;
                rx.await.ok()
            }
            .await;
            if let Some(g) = snapshot.and_then(|i| i.game) {
                last_round = g.round();
            }
            if rec.try_recv().is_ok() {
                assert_eq!(last_round, 18);
                assert!(rec.try_recv().is_err());
                assert_eq!(f.handle.summary.borrow().status, RoomStatus::Finished);
                return;
            }
        }
        panic!("game never finished (reached round {last_round})");
    }

    fn log_entries(f: &Fixture) -> Vec<LogEntry> {
        let mut g = f.log.lock().expect("log lock");
        while let Ok(r) = g.0.try_recv() {
            assert_eq!(r.room_id, f.id);
            g.1.push(r.entry);
        }
        g.1.clone()
    }

    #[tokio::test(start_paused = true)]
    async fn replay_reproduces_live_state() {
        let a = user("a");
        let t = RoomTimings { bot_fill: Duration::from_secs(1), ..RoomTimings::default() };
        let (f, mut rec) = room_rec(&a, t).await;
        let (_, _rx) = connect(&f, &a, 1).await;
        f.handle.tx.send(RoomCmd::Disconnect { user_id: a.user_id, conn_id: 1 }).await.expect("send");
        let (mut auction, mut trick, mut reconnected) = (false, false, false);
        let mut _keep = None;
        for _ in 0..20_000 {
            tokio::time::sleep(Duration::from_millis(500)).await;
            let Some(game) = inspect(&f).await.game else { continue };
            let live_check = |game: &game_core::Game| {
                let entries = log_entries(&f);
                assert_eq!(&replay(&entries).expect("replay"), game);
            };
            if !auction && game.round() == 1 && matches!(game.phase(), Phase::Auction { .. }) {
                live_check(&game);
                auction = true;
            }
            if auction && !trick && game.round() == 7 && matches!(game.phase(), Phase::Playing { .. }) {
                live_check(&game);
                trick = true;
            }
            // Keep a connection so the finished room stays inspectable (the seat is already a bot
            // by now, so this only matters for the last round).
            if trick && !reconnected && game.round() == 18 {
                _keep = Some(connect(&f, &a, 2).await);
                reconnected = true;
            }
            if rec.try_recv().is_ok() {
                let g = inspect(&f).await.game.expect("game");
                assert_eq!(g.phase(), Phase::GameOver);
                let entries = log_entries(&f);
                assert_eq!(replay(&entries).expect("replay"), g);
                assert!(auction && trick);
                let starts = entries.iter().filter(|e| matches!(e, LogEntry::Start { .. })).count();
                let rounds = entries.iter().filter(|e| matches!(e, LogEntry::Round { .. })).count();
                assert_eq!((starts, rounds), (1, 17));
                return;
            }
        }
        panic!("game never finished");
    }

    #[tokio::test(start_paused = true)]
    async fn idle_connected_player_only_gets_safe_actions() {
        let a = user("a");
        let b = user("b");
        let t = RoomTimings { bot_fill: Duration::from_secs(1), ..RoomTimings::instant() };
        let (f, mut rec) = room_rec(&a, t).await;
        join(&f, &b).await.expect("join");
        let (_, _rxa) = connect(&f, &a, 1).await;
        let (_, _rxb) = connect(&f, &b, 2).await;
        let mut done = false;
        for _ in 0..20_000 {
            tokio::time::sleep(Duration::from_secs(5)).await;
            if rec.try_recv().is_ok() {
                done = true;
                break;
            }
        }
        assert!(done, "game never finished");
        let entries = log_entries(&f);
        let mut game: Option<game_core::Game> = None;
        let (mut human_acts, mut bot_acts) = (0, 0);
        for e in &entries {
            if let LogEntry::Act { seat, action, by } = e {
                let g = game.as_ref().expect("started");
                if seat.index() <= 1 {
                    // Both humans are connected and silent: only ever D13 safe actions.
                    assert_eq!(*by, ActBy::Safe, "{e:?}");
                    assert_eq!(Some(*action), g.safe_action(*seat), "{e:?}");
                    human_acts += 1;
                } else {
                    assert_eq!(*by, ActBy::Bot);
                    bot_acts += 1;
                }
            }
            apply_entry(&mut game, e).expect("replay");
        }
        assert!(human_acts > 100 && bot_acts > 100, "{human_acts} {bot_acts}");
    }

    #[test]
    fn invalid_turn_seconds_falls_back() {
        assert_eq!(turn_duration(7), Duration::from_secs(10));
        assert_eq!(turn_duration(0), Duration::from_secs(10));
        for s in [5u16, 10, 15, 30] {
            assert_eq!(turn_duration(s), Duration::from_secs(u64::from(s)));
        }
    }

    // ---- F2: start now, summary, D53 takeover flag ----

    async fn start_now(f: &Fixture, u: &SeatUser) -> Result<(), JoinError> {
        let (tx, rx) = oneshot::channel();
        f.handle.tx.send(RoomCmd::StartNow { user_id: u.user_id, reply: tx }).await.expect("send");
        rx.await.expect("reply")
    }

    #[tokio::test(start_paused = true)]
    async fn start_now_seats_exactly_one_sameh_and_starts() {
        let a = user("a");
        let f = room(&a, timings()).await;
        let (_, mut rx) = connect(&f, &a, 1).await;
        // Well before the 60 s bot-fill timer.
        tokio::time::sleep(Duration::from_secs(1)).await;
        start_now(&f, &a).await.expect("start");
        tokio::time::sleep(Duration::from_secs(4)).await;
        let msgs = drain(&mut rx);
        let rs = last_room_state(&msgs).expect("rs");
        assert_eq!(rs.status, RoomStatus::InProgress);
        assert_eq!(sameh_count(rs), 1);
        assert_eq!(rs.seats[1..], [SeatOccupant::SamehTheBot, SeatOccupant::Bot, SeatOccupant::Bot]);
        // A second call finds the game started.
        assert_eq!(start_now(&f, &a).await, Err(JoinError::Started));
    }

    #[tokio::test(start_paused = true)]
    async fn start_now_keeps_an_existing_sameh_unique() {
        let (a, b, c) = (user("a"), user("b"), user("c"));
        let f = room(&a, timings()).await;
        let (_, mut rx) = connect(&f, &a, 1).await;
        join(&f, &b).await.expect("join");
        join(&f, &c).await.expect("join");
        start_now(&f, &a).await.expect("start");
        tokio::time::sleep(Duration::from_secs(4)).await;
        let msgs = drain(&mut rx);
        let rs = last_room_state(&msgs).expect("rs");
        assert_eq!(sameh_count(rs), 1);
        assert_eq!(rs.seats[3], SeatOccupant::SamehTheBot);
    }

    #[tokio::test(start_paused = true)]
    async fn only_the_host_may_start_now_and_the_host_passes_on_leave() {
        let (a, b) = (user("a"), user("b"));
        let f = room(&a, timings()).await;
        join(&f, &b).await.expect("join");
        let (_, _rxa) = connect(&f, &a, 1).await;
        let (_, mut rx) = connect(&f, &b, 2).await;
        settle().await;
        let msgs = drain(&mut rx);
        assert_eq!(last_room_state(&msgs).expect("rs").host, Some(0));
        assert_eq!(start_now(&f, &b).await, Err(JoinError::NotInRoom), "seat 1 is not the host");
        assert_eq!(start_now(&f, &user("stranger")).await, Err(JoinError::NotInRoom));
        // The host gives up the seat: the next human is host, the ex-host is nobody.
        leave(&f, &a).await.expect("leave");
        settle().await;
        let msgs = drain(&mut rx);
        assert_eq!(last_room_state(&msgs).expect("rs").host, Some(1));
        assert_eq!(start_now(&f, &a).await, Err(JoinError::NotInRoom));
        start_now(&f, &b).await.expect("the new host starts");
        tokio::time::sleep(Duration::from_secs(4)).await;
        let msgs = drain(&mut rx);
        assert_eq!(last_room_state(&msgs).expect("rs").status, RoomStatus::InProgress);
    }

    #[tokio::test(start_paused = true)]
    async fn the_host_is_the_lowest_connected_human_and_follows_connects() {
        let (a, b) = (user("a"), user("b"));
        let f = room(&a, timings()).await;
        join(&f, &b).await.expect("join");
        let (_, mut rxb) = connect(&f, &b, 2).await;
        settle().await;
        // Seat 0 is not connected, so seat 1 hosts, and only seat 1 may start.
        assert_eq!(last_room_state(&drain(&mut rxb)).expect("rs").host, Some(1));
        assert_eq!(start_now(&f, &a).await, Err(JoinError::NotInRoom));
        // The first player comes back: seat 0 hosts again, announced at once.
        let (_, _rxa) = connect(&f, &a, 1).await;
        settle().await;
        assert_eq!(last_room_state(&drain(&mut rxb)).expect("rs").host, Some(0));
        // And drops again: back to seat 1.
        f.handle.tx.send(RoomCmd::Disconnect { user_id: a.user_id, conn_id: 1 }).await.expect("send");
        settle().await;
        assert_eq!(last_room_state(&drain(&mut rxb)).expect("rs").host, Some(1));
        start_now(&f, &b).await.expect("the connected host starts");
    }

    #[tokio::test(start_paused = true)]
    async fn quick_join_host_waits_twenty_seconds_others_do_not() {
        let a = user("a");
        let (f, _rec) = room_kind(&a, timings(), [7; 32], None, false, true).await;
        let (_, mut rx) = connect(&f, &a, 1).await;
        settle().await;
        let msgs = drain(&mut rx);
        let in_ms = last_room_state(&msgs).expect("rs").start_in_ms.expect("a wait is shown");
        assert!(in_ms > 19_000 && in_ms <= 20_000, "{in_ms}");
        tokio::time::sleep(Duration::from_secs(19)).await;
        assert_eq!(start_now(&f, &a).await, Err(JoinError::TooEarly));
        tokio::time::sleep(Duration::from_secs(1)).await;
        start_now(&f, &a).await.expect("20 s is enough");
        // A room that did not come from Quick Join starts at once, private or public.
        for private in [false, true] {
            let c = user("c");
            let (g, _rec) = room_kind(&c, timings(), [7; 32], None, private, false).await;
            start_now(&g, &c).await.expect("at once");
        }
    }

    #[tokio::test(start_paused = true)]
    async fn a_private_room_never_fills_early_and_fills_at_the_cap() {
        let a = user("a");
        let t = RoomTimings { private_cap: Duration::from_secs(600), ..timings() };
        let (f, _rec) = room_kind(&a, t, [7; 32], None, true, false).await;
        let (_, mut rx) = connect(&f, &a, 1).await;
        settle().await;
        let msgs = drain(&mut rx);
        let ms = last_room_state(&msgs).expect("rs").bots_in_ms.expect("bots_in_ms");
        assert!(ms > 599_000 && ms <= 600_000, "{ms}");
        tokio::time::sleep(Duration::from_secs(120)).await;
        assert_eq!(drain(&mut rx).iter().filter_map(|m| matches!(m, ServerMsg::RoomState(r) if r.status != RoomStatus::Waiting).then_some(())).count(), 0, "not filled at 60 s");
        tokio::time::sleep(Duration::from_secs(481)).await;
        let msgs = drain(&mut rx);
        let rs = last_room_state(&msgs).expect("rs");
        assert_eq!(rs.status, RoomStatus::Starting);
        assert_eq!(rs.seats[1..], [SeatOccupant::SamehTheBot, SeatOccupant::Bot, SeatOccupant::Bot]);
    }

    #[tokio::test(start_paused = true)]
    async fn a_private_room_with_nobody_connected_closes_at_the_cap() {
        let a = user("a");
        let t = RoomTimings { private_cap: Duration::from_secs(600), ..timings() };
        let (f, _rec) = room_kind(&a, t, [7; 32], None, true, false).await;
        tokio::time::sleep(Duration::from_secs(599)).await;
        assert_eq!(join(&f, &user("b")).await.map(|s| s.index()), Ok(1), "still open");
        tokio::time::sleep(Duration::from_secs(2)).await;
        let (tx, _rx) = oneshot::channel();
        assert!(f.handle.tx.send(RoomCmd::Join { user: user("c"), reply: tx }).await.is_err(), "the room closed");
    }

    #[tokio::test(start_paused = true)]
    async fn bots_in_ms_falls_across_joins_and_is_kept_after_a_starting_leave() {
        let a = user("a");
        let f = room(&a, timings()).await;
        let (_, mut rx) = connect(&f, &a, 1).await;
        tokio::time::sleep(Duration::from_secs(10)).await;
        let others: Vec<SeatUser> = (1..4).map(|i| user(&format!("u{i}"))).collect();
        join(&f, &others[0]).await.expect("join");
        settle().await;
        let msgs = drain(&mut rx);
        let ms = last_room_state(&msgs).expect("rs").bots_in_ms.expect("ms");
        assert!(ms > 49_000 && ms <= 50_000, "a join does not move the fill time: {ms}");
        join(&f, &others[1]).await.expect("join");
        join(&f, &others[2]).await.expect("join");
        settle().await;
        assert_eq!(last_room_state(&drain(&mut rx)).expect("rs").status, RoomStatus::Starting);
        // Back to Waiting after 1 s of the 3 s countdown: still the original fill time.
        tokio::time::sleep(Duration::from_secs(1)).await;
        leave(&f, &others[2]).await.expect("leave");
        settle().await;
        let msgs = drain(&mut rx);
        let rs = last_room_state(&msgs).expect("rs");
        assert_eq!(rs.status, RoomStatus::Waiting);
        let ms = rs.bots_in_ms.expect("ms");
        assert!(ms > 48_000 && ms <= 49_000, "{ms}");
    }

    #[tokio::test(start_paused = true)]
    async fn join_racing_start_now_gets_a_seat_or_room_full_never_a_fifth() {
        for i in 0..10 {
            let (a, b) = (user("a"), user("b"));
            let f = room(&a, timings()).await;
            let (started, joined) = if i % 2 == 0 {
                tokio::join!(start_now(&f, &a), join(&f, &b))
            } else {
                let (j, s) = tokio::join!(join(&f, &b), start_now(&f, &a));
                (s, j)
            };
            started.expect("start");
            let s = f.handle.summary.borrow().clone();
            match joined {
                Ok(_) => assert_eq!(s.members.len(), 2),
                Err(e) => {
                    assert_eq!(e, JoinError::Full);
                    assert_eq!(s.members.len(), 1);
                }
            }
            assert_eq!(s.open_seats, 0);
            assert_ne!(s.status, RoomStatus::Waiting);
        }
    }

    #[tokio::test(start_paused = true)]
    async fn summary_carries_tag_and_creator_and_drops_leavers() {
        let a = user("a");
        let t = RoomTimings { bot_fill: Duration::from_secs(1), ..RoomTimings::instant() };
        let (f, _rec) = room_rec(&a, t).await;
        let (_, _rx) = connect(&f, &a, 1).await;
        {
            let s = f.handle.summary.borrow();
            assert_eq!((s.tag, s.creator), (crate::results::GameTag::None, a.user_id));
            assert_eq!(s.members, vec![a.user_id]);
        }
        tokio::time::sleep(Duration::from_millis(1500)).await;
        assert_eq!(f.handle.summary.borrow().members, vec![a.user_id]);
        leave(&f, &a).await.expect("leave");
        tokio::time::sleep(Duration::from_millis(50)).await;
        // A player who gave up a running game is no longer a member of it.
        assert!(f.handle.summary.borrow().members.is_empty());
    }

    /// Plays a whole game for a lone human who drops for `away`, then returns and sits silent.
    async fn game_after_drop(away: Duration) -> FinishedGame {
        let a = user("a");
        let t = RoomTimings { bot_fill: Duration::from_secs(1), bot_move: Duration::from_millis(500), ..RoomTimings::instant() };
        let (f, mut rec) = room_rec(&a, t).await;
        let (_, _rx) = connect(&f, &a, 1).await;
        tokio::time::sleep(Duration::from_secs(2)).await;
        assert_eq!(f.handle.summary.borrow().status, RoomStatus::InProgress);
        f.handle.tx.send(RoomCmd::Disconnect { user_id: a.user_id, conn_id: 1 }).await.expect("send");
        tokio::time::sleep(away).await;
        let (_, _rx2) = connect(&f, &a, 2).await;
        for _ in 0..1000 {
            tokio::time::sleep(Duration::from_secs(100)).await;
            if let Ok(g) = rec.try_recv() {
                return g;
            }
        }
        panic!("game never finished");
    }

    #[tokio::test(start_paused = true)]
    async fn away_over_sixty_seconds_marks_the_seat_taken_over_for_good_d53() {
        let g = game_after_drop(Duration::from_secs(70)).await;
        assert!(g.seats[0].taken_over, "the Expert took over, and returning does not undo it");
        assert!(g.seats[1..].iter().all(|s| !s.taken_over));
    }

    #[tokio::test(start_paused = true)]
    async fn away_for_thirty_seconds_is_not_a_takeover_d53() {
        let g = game_after_drop(Duration::from_secs(30)).await;
        assert!(g.seats.iter().all(|s| !s.taken_over));
    }
}
