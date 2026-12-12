//! Presence and game invites (FRIENDS1 S2; D59, D60, AD59). Two small maps in server memory, behind a
//! std `Mutex` that is never held across an `.await`. A restart empties them; the next pulse refills them.
//! Time is always passed in, so tests control the clock. Nothing here logs a name or an id.
use crate::room::RoomSummary;
use crate::api::friends::FriendStatus;
use crate::results::GameTag;
use crate::ws::protocol::RoomStatus;
use std::collections::{HashMap, HashSet};
use std::sync::Mutex;
use std::time::{Duration, Instant};
use uuid::Uuid;

/// A person is present when their last pulse is younger than this.
pub const PRESENT_FOR: Duration = Duration::from_secs(120);
/// An invite lives this long.
pub const INVITE_FOR: Duration = Duration::from_secs(300);
/// Entries older than this are dropped when something is inserted.
const PRUNE_AFTER: Duration = Duration::from_secs(900);

struct Invite {
    from: Uuid,
    at: Instant,
    dismissed: bool,
}

#[derive(Default)]
struct Inner {
    present: HashMap<Uuid, Instant>,
    invites: HashMap<(Uuid, Uuid), Invite>,
}

/// Who is around and who has been invited where.
#[derive(Default)]
pub struct Social {
    inner: Mutex<Inner>,
}

/// An invite that is still open for its receiver (before the room checks).
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct OpenInvite {
    /// The waiting room.
    pub room_id: Uuid,
    /// Who sent it.
    pub from: Uuid,
    /// Milliseconds left.
    pub expires_in_ms: u32,
}

impl Social {
    fn lock(&self) -> std::sync::MutexGuard<'_, Inner> {
        // A poisoned lock only means another thread panicked; the maps stay usable.
        self.inner.lock().unwrap_or_else(|e| e.into_inner())
    }

    /// Drops `user`'s presence and every invite to or from them (suspension, deletion).
    pub fn forget(&self, user: Uuid) {
        let mut g = self.lock();
        g.present.remove(&user);
        g.invites.retain(|(_, to), i| *to != user && i.from != user);
    }

    /// Marks `user` present. One entry per account, so any number of tabs works.
    pub fn pulse(&self, user: Uuid, now: Instant) {
        let mut g = self.lock();
        g.present.retain(|_, t| now.saturating_duration_since(*t) < PRUNE_AFTER);
        g.invites.retain(|_, i| now.saturating_duration_since(i.at) < PRUNE_AFTER);
        g.present.insert(user, now);
    }

    /// Whether `user` pulsed under two minutes ago.
    pub fn is_present(&self, user: Uuid, now: Instant) -> bool {
        self.lock().present.get(&user).is_some_and(|t| now.saturating_duration_since(*t) < PRESENT_FOR)
    }

    /// Stores an invite from `from` to `to` for `room`. A second invite within five minutes, or after
    /// "Not now", changes nothing. Returns whether anything was stored.
    pub fn invite(&self, room: Uuid, to: Uuid, from: Uuid, now: Instant) -> bool {
        let mut g = self.lock();
        if g.invites.get(&(room, to)).is_some_and(|i| now.saturating_duration_since(i.at) < INVITE_FOR) {
            return false;
        }
        g.invites.insert((room, to), Invite { from, at: now, dismissed: false });
        true
    }

    /// "Not now": silences invites to `to` from `room` until the invite would have expired.
    pub fn dismiss(&self, room: Uuid, to: Uuid) {
        if let Some(i) = self.lock().invites.get_mut(&(room, to)) {
            i.dismissed = true;
        }
    }

    /// The invites `to` may still see: under five minutes old and not dismissed.
    pub fn open_invites(&self, to: Uuid, now: Instant) -> Vec<OpenInvite> {
        let g = self.lock();
        let mut out: Vec<OpenInvite> = g
            .invites
            .iter()
            .filter(|((_, t), i)| *t == to && !i.dismissed && now.saturating_duration_since(i.at) < INVITE_FOR)
            .map(|((room, _), i)| OpenInvite {
                room_id: *room,
                from: i.from,
                expires_in_ms: u32::try_from((INVITE_FOR - now.saturating_duration_since(i.at)).as_millis()).unwrap_or(0),
            })
            .collect();
        out.sort_by_key(|o| std::cmp::Reverse(o.expires_in_ms));
        out
    }
}

/// Where the humans of all live rooms sit.
#[derive(Default, Debug)]
pub struct Seating {
    /// Seated at a room that is `Starting` or `InProgress`.
    pub playing: HashSet<Uuid>,
    /// Seated at any live room, waiting rooms included.
    pub seated: HashSet<Uuid>,
}

/// Reads the seating off room summaries (leavers are already out of `members`).
pub fn seating<'a>(rooms: impl IntoIterator<Item = &'a RoomSummary>) -> Seating {
    let mut s = Seating::default();
    for r in rooms {
        match r.status {
            RoomStatus::Waiting => s.seated.extend(r.members.iter().copied()),
            RoomStatus::Starting | RoomStatus::InProgress => {
                s.seated.extend(r.members.iter().copied());
                s.playing.extend(r.members.iter().copied());
            }
            RoomStatus::Finished => {}
        }
    }
    s
}

/// What a friend's row says. Appearing offline beats everything.
pub fn status_of(present: bool, appear_offline: bool, playing: bool) -> FriendStatus {
    if appear_offline || !present {
        FriendStatus::Offline
    } else if playing {
        FriendStatus::Playing
    } else {
        FriendStatus::Online
    }
}

/// `to` may be invited right now: Online, allows invites, seated nowhere.
pub fn can_invite(status: FriendStatus, allow_invites: bool, seated: bool) -> bool {
    status == FriendStatus::Online && allow_invites && !seated
}

/// A waiting room of the plain kind with a seat free and `who` in it: the only place invites start.
pub fn may_invite_from(room: &RoomSummary, who: Uuid) -> bool {
    room.status == RoomStatus::Waiting && room.open_seats > 0 && room.tag == GameTag::None && room.members.contains(&who)
}

/// A waiting room a guest can still take a seat in.
pub fn still_open(room: &RoomSummary, sender: Uuid) -> bool {
    room.status == RoomStatus::Waiting && room.open_seats > 0 && room.members.contains(&sender)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn id() -> Uuid {
        Uuid::new_v4()
    }

    #[test]
    fn forget_drops_presence_and_invites_both_ways() {
        let s = Social::default();
        let (a, b, room, t0) = (id(), id(), id(), Instant::now());
        s.pulse(a, t0);
        s.pulse(b, t0);
        s.invite(room, b, a, t0);
        s.invite(id(), a, b, t0);
        s.forget(a);
        assert!(!s.is_present(a, t0) && s.is_present(b, t0));
        assert!(s.open_invites(b, t0).is_empty() && s.open_invites(a, t0).is_empty());
    }

    #[test]
    fn present_for_two_minutes_after_the_last_of_many_tabs() {
        let s = Social::default();
        let (u, t0) = (id(), Instant::now());
        s.pulse(u, t0); // tab one
        s.pulse(u, t0 + Duration::from_secs(60)); // tab two; tab one stops, tab two goes on
        assert!(s.is_present(u, t0 + Duration::from_secs(150)));
        assert!(s.is_present(u, t0 + Duration::from_secs(179)));
        assert!(!s.is_present(u, t0 + Duration::from_secs(180)), "both stopped: offline at 2 min");
        assert!(!s.is_present(id(), t0));
    }

    #[test]
    fn invite_lasts_five_minutes_and_not_now_silences_it() {
        let s = Social::default();
        let (room, to, from, t0) = (id(), id(), id(), Instant::now());
        assert!(s.invite(room, to, from, t0));
        assert!(!s.invite(room, to, from, t0 + Duration::from_secs(10)), "not twice");
        let open = s.open_invites(to, t0 + Duration::from_secs(60));
        assert_eq!(open.len(), 1);
        assert_eq!(open[0].expires_in_ms, 240_000);
        assert!(s.open_invites(to, t0 + Duration::from_secs(300)).is_empty(), "expired at 5 min");
        s.dismiss(room, to);
        assert!(s.open_invites(to, t0 + Duration::from_secs(1)).is_empty());
        assert!(!s.invite(room, to, from, t0 + Duration::from_secs(200)), "Not now: nothing for 5 min");
        assert!(s.invite(room, to, from, t0 + Duration::from_secs(301)), "after 5 min a new one works");
        assert_eq!(s.open_invites(to, t0 + Duration::from_secs(302)).len(), 1);
    }

    #[test]
    fn invites_go_to_their_receiver_only() {
        let s = Social::default();
        let (room, a, b, from, t0) = (id(), id(), id(), id(), Instant::now());
        s.invite(room, a, from, t0);
        assert!(s.open_invites(b, t0).is_empty());
    }

    #[test]
    fn status_rules() {
        use FriendStatus::*;
        assert_eq!(status_of(true, false, false), Online);
        assert_eq!(status_of(true, false, true), Playing);
        assert_eq!(status_of(false, false, true), Offline);
        assert_eq!(status_of(true, true, true), Offline, "appear offline beats all");
        assert!(can_invite(Online, true, false));
        assert!(!can_invite(Online, false, false));
        assert!(!can_invite(Online, true, true), "seated in a waiting room");
        assert!(!can_invite(Playing, true, false));
        assert!(!can_invite(Offline, true, false));
    }
}

#[cfg(test)]
mod seating_tests {
    use super::*;

    fn room(status: RoomStatus, members: Vec<Uuid>, open: usize, tag: GameTag) -> RoomSummary {
        RoomSummary {
            id: Uuid::new_v4(), name: String::new(), player_count: members.len(), private: false, status,
            invite_code: None, turn_seconds: 10, open_seats: open, all_beta: false, creator: members.first().copied().unwrap_or_default(),
            members, tag,
        }
    }

    #[test]
    fn playing_waiting_and_finished_rooms() {
        let (a, b, c, d) = (Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4(), Uuid::new_v4());
        let rooms = [
            room(RoomStatus::Waiting, vec![a], 3, GameTag::None),
            room(RoomStatus::InProgress, vec![b], 0, GameTag::None),
            room(RoomStatus::Starting, vec![c], 0, GameTag::None),
            room(RoomStatus::Finished, vec![d], 0, GameTag::None),
        ];
        let s = seating(rooms.iter());
        assert!(s.seated.contains(&a) && !s.playing.contains(&a), "waiting: seated, not playing");
        assert!(s.playing.contains(&b) && s.playing.contains(&c));
        assert!(!s.seated.contains(&d), "a finished room seats nobody");
    }

    #[test]
    fn invites_start_only_in_plain_waiting_rooms_with_a_seat() {
        let (a, b) = (Uuid::new_v4(), Uuid::new_v4());
        assert!(may_invite_from(&room(RoomStatus::Waiting, vec![a], 3, GameTag::None), a));
        assert!(!may_invite_from(&room(RoomStatus::Waiting, vec![a], 3, GameTag::None), b), "non-member");
        assert!(!may_invite_from(&room(RoomStatus::Waiting, vec![a], 0, GameTag::None), a), "full");
        assert!(!may_invite_from(&room(RoomStatus::InProgress, vec![a], 1, GameTag::None), a), "started");
        assert!(!may_invite_from(&room(RoomStatus::Waiting, vec![a], 3, GameTag::Club(Uuid::new_v4())), a), "club");
        assert!(!may_invite_from(&room(RoomStatus::Waiting, vec![a], 3, GameTag::Weekly), a), "weekly");
        assert!(still_open(&room(RoomStatus::Waiting, vec![a], 1, GameTag::None), a));
        assert!(!still_open(&room(RoomStatus::Waiting, vec![b], 1, GameTag::None), a), "sender left");
    }
}
