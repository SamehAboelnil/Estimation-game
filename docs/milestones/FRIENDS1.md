# FRIENDS1: friends and game invites (D59, D60; spec `docs/product/friends.md`)

Design (AD59): one table; one small poll that is both the heartbeat and the mailbox; presence and
invites in server memory, like rooms. No lobby socket, no push, no change to the game WebSocket protocol.

## 1. Data (S1)
Migration `0015_friends.sql` (0014 is left for PLAY2).
```sql
CREATE TABLE friend_links (             -- what `owner` did about `other`
  owner UUID NOT NULL REFERENCES users(id),
  other UUID NOT NULL REFERENCES users(id),
  kind  TEXT NOT NULL CHECK (kind IN ('friend','request','declined','block')),
  since TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner, other), CHECK (owner <> other)
);
CREATE INDEX friend_links_other ON friend_links (other);
CREATE INDEX users_username_lower ON users (lower(username));
ALTER TABLE users ADD COLUMN friend_code TEXT UNIQUE,            -- made on first GET
  ADD COLUMN appear_offline BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN allow_invites  BOOLEAN NOT NULL DEFAULT true;
```
- Friendship = a `friend` row in **both** directions, written and deleted in one transaction. `request` and
  `declined` sit on the sender's row and stop counting after 14 days.
- Every change locks both live `users` rows in id order, `FOR NO KEY UPDATE` (the clubs pattern).
- **Block:** my row becomes `block`; their `friend` row goes; their `request` row stays but I never see it.
  Unblock deletes my row and their leftover `request`/`declined`.
- Purge job: delete rows where either side is purged, null `friend_code`; delete expired requests. Every read
  joins live users (`deleted_at` and `purged_at` null), so a deleted account vanishes at once (D29).
- `users.online_status` is an unused old column: leave it alone.

## 2. Endpoints (all under `/api/friends`, all need login; ts-rs types in `api/friends.rs`)

| Call | Does |
|---|---|
| `GET /` -> `FriendsPage` | friends, requests to me, blocked, my code, two switches |
| `POST /requests` `FriendRequest` -> `{sent:true}` | body `{username}`, `{user_id}` (after a game) or `{code}` (link) |
| `POST /:user_id` `{action}` -> `FriendsPage` | `Accept`, `Decline`, `Remove`, `Block`, `Unblock` |
| `PATCH /settings` -> `FriendsPage` | `appear_offline?`, `allow_invites?`, `reset_code?` |
| `POST /pulse` -> `FriendsPulse` | marks me present; returns my request count and live invites |
| `POST /invites` `{room_id, user_id}` -> `{sent:true}` | invite a friend to my waiting room |
| `DELETE /invites/:room_id` | "Not now" |

```rust
pub enum FriendStatus { Online, Playing, Offline }
pub struct FriendPerson { pub user_id: Uuid, pub username: String }           // + avatar after PLAY2
pub struct Friend { pub person: FriendPerson, pub status: FriendStatus, pub can_invite: bool }
pub struct FriendsPage { pub friends: Vec<Friend>, pub requests: Vec<FriendPerson>,
  pub blocked: Vec<FriendPerson>, pub code: String, pub appear_offline: bool, pub allow_invites: bool }
pub struct GameInvite { pub room_id: Uuid, pub from: FriendPerson, pub expires_in_ms: u32 }
pub struct FriendsPulse { pub requests: u32, pub invites: Vec<GameInvite> }
```
Rules for `POST /requests`:
- Unknown, deleted, blocked-me, already declined, already friends, "never played together" (no shared game
  in `game_players`): all answer `{sent:true}`. Only these are errors: `SELF`, `UNBLOCK_FIRST` (I blocked
  them), `FRIENDS_FULL` (mine), `RATE_LIMITED`, and 404 `LINK_NOT_FOUND`.
- Username: exact case first; else case-insensitive only if exactly one account matches.
- They already asked me (live request): both become friends. Otherwise write my `request` row, **also when
  they blocked me**, so nothing differs. An unexpired `declined` row is left as is.
- Limits: `ratelimit::check`, 10 an hour and 20 a day, counted before any lookup, so unknown names count too.
  Accept at 100 friends on either side: `FRIENDS_FULL`.
- `Block` works only on a friend or someone with a live request to me. Never log names or codes.

## 3. Presence and invites (S2), `server/src/social.rs`
`Social` in `AppState` (add to main.rs, state.rs, tests/helpers.rs): two maps behind a std `Mutex`, never held
across `.await`, pruned on insert. A restart empties it; the next pulse refills it.
- **Present** = last pulse under 2 min ago. One entry per account, so any number of tabs works and closing
  one changes nothing. Game sockets are not used. **Playing** = present and in `summary.members` of a room
  that is `Starting` or `InProgress` (leavers are already excluded). Appear offline = `Offline`, always.
- Status is computed **only** for my `friend` rows, only in `GET /`. No other endpoint may carry it.
- `can_invite` = Online, allows invites, and not seated in any live room (waiting rooms too).
- **Send:** the caller is in the room's `members`, room `Waiting`, a seat open, `GameTag::None`; else 409
  `CANNOT_INVITE`. Limit 10 per 10 min. If the target is not `can_invite` or not a friend, still
  `{sent:true}` and store nothing. Key `(room_id, to)`: a second invite within 5 min, or after Not now,
  changes nothing.
- **Pulse** returns an invite only if all still hold: under 5 min, not dismissed, room `Waiting` with a
  seat, sender still seated, still friends, I allow invites. So block, remove, full or started all clear it.
- **Join** uses the existing `POST /api/rooms/:id/join`, which already accepts a private room by id.

## 4. Screens
- **Friends** (`/friends`, Home tile with a request dot): Add by username; Requests; list (Online, Playing, Offline,
  then name); row menu Remove / Block with confirm; my link (Share, Reset); two switches; Blocked.
- **`/friend/:code`**: sends the request once, shows "Request sent" or "Link not found". Signed-out visitors log
  in first (existing `returnUrl`).
- **Banner** (app-wide, top, one at a time): "Layla invites you", Join / Not now. Hidden on `/game`. Join fails
  (full, started, gone): "This table is no longer open".
- **Waiting room:** friends with `can_invite` and an Invite button (then "Invited"); not for club or weekly.
- **Final standings:** "Add friend" beside other humans, online games only.
- Pulse every 15 s while signed in, also in background tabs (react-query `refetchInterval`,
  `refetchIntervalInBackground`). Friends page and waiting-room list refetch every 15 s while open.

## 5. Packages (Sonnet)

| # | Size | Files | Start |
|---|---|---|---|
| S1 friends server | M | migration, `db/friends.rs`, `api/friends.rs`, api/mod.rs, purge.rs, `tests/friends_tests.rs`, ts_drift, `.sqlx` | now |
| S2 presence, invites | M | `social.rs`, state/main/helpers, api/friends.rs, `tests/friends_presence_tests.rs` | after S1 |
| F1 Friends screen, link page | M | `lib/friendsApi.ts`, `config/friendsText.ts`, `components/friends/{FriendsScreen,FriendsTile,FriendLinkScreen,friendKeys}`, App.tsx, HomeScreen (tile only) | after S1 types |
| F2 pulse, banner | S | `hooks/useFriendsPulse.ts`, `components/friends/InviteBanner.tsx`, App.tsx | after S2 |
| F3 waiting room, standings, avatars, share | M | `components/friends/InviteFriends.tsx`, WaitingTable, GameEndView, server `avatar` field | **after PLAY2** |

S1, S2, F1, F2 need nothing from PLAY2: rows show name only; the link uses `useCopy`, and MOBILE1 P1's
`publicUrl` if it has landed. Whoever commits second re-runs `cargo sqlx prepare` and ts_drift.

## 6. Tests that must exist
1. Same status and body for: unknown name, blocked-me, declined, purged, real new person, never-played id.
2. Non-friend, requester, removed and blocked people never get a status: walk each state, check `GET /`.
3. Block: gone from both lists, invite dropped from the next pulse, their request hidden, unblock brings
   nothing back. Remove does both sides. Crossed requests (both at once, 20 runs) end as friends.
4. Purge and soft delete: gone from list, requests, blocked; code dead. Reset: old code 404.
5. Presence (clock passed in): two tabs, one stops, still Online; both stop, Offline at 2 min; seated and
   started, Playing; explicit leaver, Online; appear offline beats all.
6. Invite: stranger, non-member, full, started, club and weekly rooms; not twice; Not now; 5 min expiry.
7. Response JSON has no email, invite code or room details beyond `room_id`. Limits: 11th request, 101st friend.
8. e2e, two browsers: add by name, accept, invite, banner, Join, both seated.

## 7. Cut to stay simple
- "Sent requests" list: it would show which names are real. Sender just sees "Request sent".
- The 20-pending cap: an error on the 21st would show the same. Now 20 a day.
- Instant (socket) delivery: an invite shows within 15 s. Enough for a 60 s waiting room.
- Blocking from the standings, Friends inside a running game, recent players: later.

PM-QUESTION (defaults above, none blocks): 20 a day instead of 20 pending; no "Sent" list; switches on the
Friends page (there is no Settings page); Not now silences that room for 5 min.
