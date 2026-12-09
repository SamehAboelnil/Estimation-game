//! The room actor task (AD3, AD21). T2 covers the lobby lifecycle; the game loop is T3.
use super::{
    Conn, JoinError, RoomCmd, RoomConfig, RoomDeps, RoomSummary, SeatUser, Seeds,
};
use crate::ws::protocol::{
    ClientMsg, ErrorMsg, RoomStateMsg, RoomStatus, SeatOccupant, ServerMsg, ViewMsg,
};
use chrono::{DateTime, Utc};
use game_core::{Game, GameConfig, Seat};
use rand::SeedableRng;
use rand_chacha::ChaCha20Rng;
use std::collections::HashMap;
use tokio::sync::{mpsc, watch};
use tokio::time::{sleep_until, Instant};
use uuid::Uuid;

/// What the single pending timer will do when it fires.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Wake {
    BotFill,
    Start,
    // TODO(M3-T3): scheduled by the game loop.
    #[allow(dead_code)]
    BotMove,
    #[allow(dead_code)]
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
    // TODO(M3-T3): used by the game loop.
    #[allow(dead_code)]
    controllers: [Controller; 4],
    #[allow(dead_code)]
    bot_rngs: Vec<ChaCha20Rng>,
    seeds: Seeds,
    timer: Option<(Instant, Wake)>,
    #[allow(dead_code)]
    started_at: Option<DateTime<Utc>>,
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
                self.controllers[i] = Controller::Bot;
                self.announce();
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
    }

    fn client(&mut self, user_id: Uuid, msg: ClientMsg) {
        match msg {
            ClientMsg::Ping => {}
            ClientMsg::Leave => {
                let _ = self.leave(user_id);
            }
            // TODO(M3-T3): Act and Phrase handling.
            ClientMsg::Act { .. } | ClientMsg::Phrase { .. } => {
                if self.seat_of(user_id).is_none() {
                    self.send_to(user_id, protocol_error("NOT_IN_ROOM", "not seated in this room"));
                } else {
                    self.send_to(user_id, protocol_error("NOT_STARTED", "game actions are not available yet"));
                }
            }
        }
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
            // TODO(M3-T3)
            Wake::BotMove | Wake::NextRound => {}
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
                Occupant::Human(_) => Controller::Human,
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
    use super::super::*;
    use crate::ws::protocol::{RoomStatus, SeatOccupant, ServerMsg};
    use std::time::Duration;
    use tokio::sync::mpsc::UnboundedReceiver;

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
        let registry: Registry = Default::default();
        let (rec, _rx) = mpsc::unbounded_channel();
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
            seeds: SeedSource::Fixed([7; 32]),
            recorder: rec,
        };
        let handle = spawn_room(cfg, deps).await;
        Fixture { registry, handle, id }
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
        let f = room(&users[0], timings()).await;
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
}
