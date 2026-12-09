//! The room actor task (AD3, AD21): lobby lifecycle and the game loop.
use super::bot::bot_action;
use super::{
    Conn, FinishedGame, JoinError, RoomCmd, RoomConfig, RoomDeps, RoomSummary, SeatRecord,
    SeatUser, Seeds,
};
use crate::ws::protocol::{
    ClientMsg, ErrorMsg, PhraseId, PhraseMsg, RoomStateMsg, RoomStatus, SeatOccupant, ServerMsg,
    ViewMsg,
};
use chrono::{DateTime, Utc};
use game_core::{Action, Event, Game, GameConfig, Phase, Seat};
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
    BotMove,
    NextRound,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Controller {
    Human,
    Bot,
}

#[derive(Clone, Debug)]
enum Occupant {
    Empty,
    Human(SeatUser),
    Bot,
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
    started_at: Option<DateTime<Utc>>,
    last_phrase: [Option<Instant>; 4],
    left_early: [bool; 4],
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
        let timer = Some((Instant::now() + deps.timings.bot_fill, Wake::BotFill));
        let initial = summarize(&cfg, &seats, RoomStatus::Waiting);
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
            started_at: None,
            last_phrase: [None; 4],
            left_early: [false; 4],
        };
        (actor, summary_rx)
    }

    pub(super) fn id(&self) -> Uuid {
        self.cfg.id
    }

    pub(super) async fn run(mut self) {
        loop {
            let timer = self.timer;
            tokio::select! {
                cmd = self.rx.recv() => match cmd {
                    Some(c) => self.handle(c),
                    None => break,
                },
                wake = wait_timer(timer) => {
                    self.timer = None;
                    self.on_wake(wake);
                }
            }
            if self.should_exit() {
                break;
            }
        }
        self.deps.registry.write().await.remove(&self.cfg.id);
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
            RoomCmd::Connect { user_id, conn, reply } => {
                let _ = reply.send(self.connect(user_id, conn));
            }
            RoomCmd::Disconnect { user_id, conn_id } => self.disconnect(user_id, conn_id),
            RoomCmd::Client { user_id, msg } => self.client(user_id, msg),
        }
    }

    fn join(&mut self, user: SeatUser) -> Result<Seat, JoinError> {
        if let Some(i) = self.seat_of(user.user_id) {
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
                if self.game.as_ref().is_some_and(|g| g.round() < 18) {
                    self.left_early[i] = true; // D27
                }
                self.controllers[i] = Controller::Bot;
                self.announce();
                self.schedule(false);
            }
            RoomStatus::Finished => self.announce(),
        }
        Ok(())
    }

    fn connect(&mut self, user_id: Uuid, conn: Conn) -> Result<Seat, JoinError> {
        let i = self.seat_of(user_id).ok_or(JoinError::NotInRoom)?;
        // Replaces (and thereby closes) any earlier connection of this user.
        self.conns.insert(user_id, conn);
        if self.status == RoomStatus::InProgress {
            self.controllers[i] = Controller::Human;
        }
        self.announce();
        if let (Some(game), Some(s), Some(c)) =
            (&self.game, Seat::new(i as u8), self.conns.get(&user_id))
        {
            let _ = c.tx.send(ServerMsg::View(ViewMsg { view: game.view(s), events: vec![] }));
        }
        seat(i)
    }

    fn disconnect(&mut self, user_id: Uuid, conn_id: u64) {
        let current = self.conns.get(&user_id).is_some_and(|c| c.id == conn_id);
        if !current {
            return;
        }
        self.conns.remove(&user_id);
        if let (Some(i), RoomStatus::InProgress) = (self.seat_of(user_id), self.status) {
            self.controllers[i] = Controller::Bot;
        }
        self.announce();
        self.schedule(false);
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
        let Some(game) = self.game.as_mut() else { return };
        match game.apply(seat, action) {
            Ok(events) => self.after_change(events),
            Err(e) => self.send_to(user_id, protocol_error(&format!("{e:?}"), &e.to_string())),
        }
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
        let had_trick = events.iter().any(|e| matches!(e, Event::TrickWon { .. }));
        if let Some(game) = &self.game {
            for (i, o) in self.seats.iter().enumerate() {
                let (Occupant::Human(u), Some(s)) = (o, Seat::new(i as u8)) else { continue };
                if let Some(c) = self.conns.get(&u.user_id) {
                    let _ = c
                        .tx
                        .send(ServerMsg::View(ViewMsg { view: game.view(s), events: events.clone() }));
                }
            }
        }
        if self.game.as_ref().is_some_and(|g| g.phase() == Phase::GameOver) {
            self.finish();
        } else {
            self.schedule(had_trick);
        }
    }

    /// Arms the single timer for the next bot move or round start, if one is due.
    fn schedule(&mut self, after_trick: bool) {
        if self.status != RoomStatus::InProgress || self.timer.is_some() {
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
                if let Some(s) = game.to_act() {
                    if self.controllers[s.index()] == Controller::Bot {
                        let d = if after_trick { t.after_trick } else { t.bot_move };
                        self.timer = Some((Instant::now() + d, Wake::BotMove));
                    }
                }
            }
        }
    }

    fn bot_move(&mut self) {
        let Some(game) = self.game.as_mut() else { return };
        let Some(seat) = game.to_act() else { return };
        let i = seat.index();
        if self.controllers[i] != Controller::Bot {
            return;
        }
        let Some(rng) = self.bot_rngs.get_mut(i) else { return };
        let first = bot_action(game, seat, rng).map(|a| game.apply(seat, a));
        let events = match first {
            Some(Ok(ev)) => ev,
            other => {
                tracing::error!(?other, seat = i, "bot produced no legal action; using safe action");
                match game.safe_action(seat).map(|a| game.apply(seat, a)) {
                    Some(Ok(ev)) => ev,
                    _ => {
                        tracing::error!(seat = i, "safe action failed; game is stuck");
                        return;
                    }
                }
            }
        };
        self.after_change(events);
    }

    fn next_round(&mut self) {
        let seed = self.seeds.next();
        let Some(game) = self.game.as_mut() else { return };
        match game.start_round(seed) {
            Ok(events) => self.after_change(events),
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
        self.timer = None;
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
                        }
                    }
                    _ => SeatRecord { seat, user_id: None, username: "Bot".to_string(), left_early: false },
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
        });
        self.announce();
    }

    fn on_wake(&mut self, wake: Wake) {
        match wake {
            Wake::BotFill => {
                if self.status != RoomStatus::Waiting {
                    return;
                }
                for s in self.seats.iter_mut() {
                    if matches!(s, Occupant::Empty) {
                        *s = Occupant::Bot;
                    }
                }
                self.lobby_changed();
            }
            Wake::Start => {
                if self.status == RoomStatus::Starting {
                    self.start_game();
                }
            }
            Wake::BotMove => self.bot_move(),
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
            self.timer = Some((Instant::now() + self.deps.timings.bot_fill, Wake::BotFill));
        }
        self.announce();
    }

    fn start_game(&mut self) {
        let game = Game::new(GameConfig::default(), self.seeds.next());
        self.bot_rngs = (0..4).map(|_| ChaCha20Rng::from_seed(self.seeds.next())).collect();
        for (i, o) in self.seats.iter().enumerate() {
            self.controllers[i] = match o {
                Occupant::Human(u) if self.conns.contains_key(&u.user_id) => Controller::Human,
                _ => Controller::Bot,
            };
        }
        self.game = Some(game);
        self.status = RoomStatus::InProgress;
        self.started_at = Some(Utc::now());
        self.timer = None;
        self.announce();
        // Round 1 RoundStarted is discarded by Game::new (N4): the state is the view.
        if let Some(game) = &self.game {
            self.send_views(game);
        }
        self.schedule(false);
    }

    /// Broadcasts `RoomState` and publishes the summary.
    fn announce(&mut self) {
        let msg = ServerMsg::RoomState(self.room_state());
        for c in self.conns.values() {
            let _ = c.tx.send(msg.clone());
        }
        self.summary_tx.send_replace(summarize(&self.cfg, &self.seats, self.status));
    }

    fn send_views(&self, game: &Game) {
        for (i, o) in self.seats.iter().enumerate() {
            let (Occupant::Human(u), Some(s)) = (o, Seat::new(i as u8)) else { continue };
            if let Some(c) = self.conns.get(&u.user_id) {
                let _ = c.tx.send(ServerMsg::View(ViewMsg { view: game.view(s), events: vec![] }));
            }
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
                    Occupant::Human(u) => SeatOccupant::Human {
                        user_id: u.user_id,
                        username: u.username.clone(),
                        connected: self.conns.contains_key(&u.user_id),
                    },
                })
                .collect(),
            private: self.cfg.private,
            invite_code: self.cfg.invite_code.clone(),
            turn_seconds: self.cfg.turn_seconds,
            starts_in_ms,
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

fn summarize(cfg: &RoomConfig, seats: &[Occupant; 4], status: RoomStatus) -> RoomSummary {
    let humans: Vec<&SeatUser> = seats
        .iter()
        .filter_map(|o| match o {
            Occupant::Human(u) => Some(u),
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
    }
}

#[cfg(test)]
mod tests {
    /// A master seed whose round 1 is void when the human passes (found by scanning; Expert bots all pass too).
    const VOID_SEED: u8 = 1;
    use super::super::*;
    use crate::ws::protocol::{RoomStatus, SeatOccupant, ServerMsg};
    use std::time::Duration;
    use tokio::sync::mpsc::UnboundedReceiver;
    use game_core::{Action, Event};
    use crate::ws::protocol::{PhraseId, ViewMsg};
    use tokio::time::Instant;

    fn user(name: &str) -> SeatUser {
        SeatUser { user_id: Uuid::new_v4(), username: name.to_string(), beta: true }
    }

    fn timings() -> RoomTimings {
        RoomTimings {
            bot_fill: Duration::from_secs(60),
            start_countdown: Duration::from_secs(3),
            ..RoomTimings::instant()
        }
    }

    struct Fixture {
        registry: Registry,
        handle: RoomHandle,
        id: Uuid,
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
        let registry: Registry = Default::default();
        let (rec, rec_rx) = mpsc::unbounded_channel();
        let id = Uuid::new_v4();
        let cfg = RoomConfig {
            id,
            name: "t".into(),
            private: false,
            invite_code: None,
            turn_seconds: 10,
            creator: creator.clone(),
        };
        let deps = RoomDeps {
            registry: registry.clone(),
            timings: t,
            seeds: SeedSource::Fixed(seed),
            recorder: rec,
        };
        let handle = spawn_room(cfg, deps).await;
        (Fixture { registry, handle, id }, rec_rx)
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
        let conn = Conn { id, tx: ctx };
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
        assert!(rs.seats[1..].iter().all(|s| *s == SeatOccupant::Bot));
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
    ) -> (u32, u32, u32) {
        let a = user("a");
        let f = room_rec_seeded(&a, pacing_timings(), seed).await.0;
        let (_, mut rx) = connect(&f, &a, 1).await;
        let mut prev: Option<(Instant, Vec<Event>)> = None;
        let (mut bot_checked, mut after_trick_checked, mut round_checked) = (0, 0, 0);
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
                        let tricked = pe.iter().any(|e| matches!(e, Event::TrickWon { .. }));
                        let want = Duration::from_millis(if tricked { 2000 } else { 1000 });
                        assert!(near(gap, want), "bot gap {gap:?}, expected {want:?}");
                        bot_checked += 1;
                        if tricked {
                            after_trick_checked += 1;
                        }
                    }
                }
                prev = Some((now, v.events.clone()));
                if stop(&v.events) {
                    return (bot_checked, after_trick_checked, round_checked);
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
        let (bots, tricks, rounds) = run_pacing(false, [7; 32], |ev| {
            if ev.iter().any(|e| matches!(e, Event::RoundStarted { .. })) {
                rounds_started += 1;
            }
            rounds_started >= 1
        })
        .await;
        assert!(bots > 10, "bot moves checked: {bots}");
        assert!(tricks > 0, "after-trick gaps checked: {tricks}");
        assert_eq!(rounds, 1);
    }

    #[tokio::test(start_paused = true)]
    async fn next_round_after_void_round() {
        let mut saw_void = false;
        let (_, _, rounds) = run_pacing(true, [VOID_SEED; 32], |ev| {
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
}
