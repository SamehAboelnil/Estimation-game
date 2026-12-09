//! Connection liveness (AD30): a pure state machine counting silent heartbeat intervals.
use std::time::Duration;

/// Consecutive silent intervals after which a connection is dropped.
pub const HEARTBEAT_MAX_MISSED: u8 = 2;

/// Default interval between server pings.
pub const DEFAULT_HEARTBEAT: Duration = Duration::from_secs(15);

/// Heartbeat interval for the WebSocket handler; inject it as an axum `Extension`.
/// Without one the handler uses [`DEFAULT_HEARTBEAT`].
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub struct HeartbeatConfig {
    /// Time between ticks. Must be non-zero (tokio intervals panic on zero).
    pub interval: Duration,
}

impl Default for HeartbeatConfig {
    fn default() -> Self {
        HeartbeatConfig { interval: DEFAULT_HEARTBEAT }
    }
}

/// What the handler should do on a heartbeat tick.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Tick {
    /// Send a ping and keep waiting.
    Ping,
    /// The peer is silent: close the connection.
    Drop,
}

/// Tracks whether any frame arrived between heartbeat ticks.
#[derive(Debug, Default)]
pub struct Liveness {
    seen_since_tick: bool,
    missed: u8,
}

impl Liveness {
    /// A fresh tracker (nothing missed yet).
    pub fn new() -> Self {
        Self::default()
    }

    /// Records any inbound frame (Pong, Text, Binary, ...).
    pub fn on_frame(&mut self) {
        self.seen_since_tick = true;
    }

    /// Advances one interval: a silent interval counts as missed, a lively one resets the count.
    pub fn on_tick(&mut self) -> Tick {
        if self.seen_since_tick {
            self.missed = 0;
        } else {
            self.missed = self.missed.saturating_add(1);
        }
        self.seen_since_tick = false;
        if self.missed >= HEARTBEAT_MAX_MISSED {
            Tick::Drop
        } else {
            Tick::Ping
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn silent_twice_drops() {
        let mut l = Liveness::new();
        assert_eq!(l.on_tick(), Tick::Ping);
        assert_eq!(l.on_tick(), Tick::Drop);
    }

    #[test]
    fn frame_between_ticks_resets() {
        let mut l = Liveness::new();
        assert_eq!(l.on_tick(), Tick::Ping);
        l.on_frame();
        assert_eq!(l.on_tick(), Tick::Ping);
        assert_eq!(l.on_tick(), Tick::Ping);
        assert_eq!(l.on_tick(), Tick::Drop);
    }

    #[test]
    fn steady_frames_never_drop() {
        let mut l = Liveness::new();
        for _ in 0..10 {
            l.on_frame();
            assert_eq!(l.on_tick(), Tick::Ping);
        }
    }

    #[test]
    fn default_interval_is_fifteen_seconds() {
        assert_eq!(HeartbeatConfig::default().interval, Duration::from_secs(15));
    }
}
