# CLUBS1 — Clubs, and the results foundation shared with TOURN1

Decisions: D47, D48, AD54, AD55. Product: `docs/product/clubs.md`. **Changed from D48:** all three join modes
(public, request, private) are in this release, because the user named them. Seasons, club tournaments, admins and
an unblock list stay for later; the schema below needs no rework for them.

## What the user gets

Home → **Clubs** → a list (my clubs, public clubs, Create, Enter code) → a club page: Tables, Rank, History.
Anyone can create a club alone. Public: join at once. Request: ask, the owner approves. Private: link or code only.

## Packages

| Pkg | What | Files it owns | Start |
|---|---|---|---|
| **F1** base (~3 h) | migrations, results and ranking, stubs | `server/migrations/0011,0012`, `server/src/{results,ratelimit}.rs`, `server/src/{lib,error}.rs`, `db/mod.rs`, `api/mod.rs`, stub `api/{clubs,weekly}.rs` + `db/clubs.rs`, `tests/results_tests.rs` | **now** |
| **C1** club API (~3 h) | create, join, ask, leave, owner actions, club page | `api/clubs.rs`, `db/clubs.rs`, `tests/{clubs_tests,ts_drift}.rs`, generated types | after F1 |
| **F2** rooms (~2 h) | room tag, "start now", recording | `room/{mod,actor}.rs`, `db/games.rs`, `api/{rooms,mod}.rs`, their tests | after F1 **and** SAMEH1 B + G3 are committed |
| **C2** club tables (~1.5 h) | start, join and list tables; eviction | `api/{clubs,rooms}.rs`, `db/clubs.rs`, `tests/club_tables_tests.rs` | after C1 + F2 |
| **S** app shell (~1.5 h) | routes, Home entries, start-now button | `App.tsx`, `HomeScreen.tsx`, `lib/api.ts`, `store/roomStore.ts`, `WaitingTable.tsx`, `InviteTable.tsx`, `GameRouter.tsx`, placeholder screens | after the scenario round, SAMEH1 C2 + G2, and F2 |
| **C3** club screens (~4 h, two sessions) | three screens | `components/clubs/*`, `lib/clubsApi.ts`, `config/clubText.ts`, tests | new files: after C1 and the UX pass; runnable after C2 + S |

Nothing here touches `ws/handler.rs`, `ws/protocol.rs`, `WsTransport.ts`, `db/users.rs` or `localHost.ts`.
`ts_drift.rs` is shared with SAMEH1 G2: one added line each; whoever is second rebases. Commit by explicit path.

**Migrations first.** The query macros are checked against the local database, and the tree is shared: apply a new
migration (`sqlx migrate run --source server/migrations` from `server/`, or any server test after touching
`tests/helpers.rs`) *before* writing queries that use it. Never edit an applied migration; add another.
Run `cargo sqlx prepare --workspace` and commit `.sqlx/` (CI is offline).

---

## F1 — Results and ranking (one model for both features)

A ranking is always: **finished games matching a filter (club, or event + time window), turned into points by place.**
Nothing is stored twice; totals are computed on read. A season is a window on a club's games (no new table); a club
tournament is a new `games.event` value.

`0011_game_results.sql`
```sql
ALTER TABLE games
  ADD COLUMN started_at  TIMESTAMPTZ,
  ADD COLUMN event       TEXT,          -- 'weekly'; NULL = ordinary game
  ADD COLUMN void_reason TEXT;          -- set by hand: the game stops counting everywhere
CREATE INDEX games_event_started ON games (event, started_at) WHERE event IS NOT NULL;

CREATE TABLE game_players (             -- one row per human in a finished game
  game_id    UUID     NOT NULL REFERENCES games(id) ON DELETE CASCADE,
  user_id    UUID     NOT NULL REFERENCES users(id),
  place      SMALLINT NOT NULL CHECK (place BETWEEN 1 AND 4),
  tied       SMALLINT NOT NULL CHECK (tied >= 1 AND place + tied <= 5), -- seats sharing it
  score      INTEGER  NOT NULL,
  left_early BOOLEAN  NOT NULL,
  PRIMARY KEY (game_id, user_id)
);
CREATE INDEX game_players_user ON game_players (user_id);

CREATE VIEW ranked_users AS             -- who may appear in any ranking (D29, D44)
  SELECT id, username FROM users
  WHERE deleted_at IS NULL AND purged_at IS NULL AND username NOT ILIKE 'sim\_%';
```
`0012_clubs.sql`
```sql
CREATE TABLE clubs (
  id         UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name_a     SMALLINT NOT NULL,         -- word ids; the client owns the text
  name_b     SMALLINT NOT NULL,
  number     SMALLINT NOT NULL DEFAULT 0 CHECK (number BETWEEN 0 AND 99), -- 0 = none
  emblem     SMALLINT NOT NULL,
  join_mode  TEXT NOT NULL CHECK (join_mode IN ('public','request','private')),
  code       TEXT NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE TABLE club_members (             -- one row per person and club, whatever their state
  club_id UUID NOT NULL REFERENCES clubs(id) ON DELETE CASCADE,
  user_id UUID NOT NULL REFERENCES users(id),
  status  TEXT NOT NULL CHECK (status IN ('owner','member','asked','declined','blocked')),
  since   TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (club_id, user_id)
);
CREATE UNIQUE INDEX club_one_owner ON club_members (club_id) WHERE status = 'owner';
CREATE INDEX club_members_user ON club_members (user_id);
ALTER TABLE games ADD COLUMN club_id UUID REFERENCES clubs(id) ON DELETE SET NULL;
CREATE INDEX games_club ON games (club_id, started_at) WHERE club_id IS NOT NULL;
```

`server/src/results.rs`
```rust
pub const WEEKLY: &str = "weekly";
/// What a room's games count toward.
#[derive(Clone, Copy, Debug, Default, PartialEq, Eq)]
pub enum GameTag { #[default] None, Club(Uuid), Weekly }

pub struct Placing { pub user_id: Uuid, pub place: i16, pub tied: i16, pub score: i32, pub left_early: bool }
/// Places among all four seats, bots included. Equal scores share the best place.
/// An early leaver (D27) is always place 4, tied 1; other players' places are unchanged.
/// `humans`: (user, seat index, left_early).
pub fn placings(scores: &[i32], humans: &[(Uuid, usize, bool)]) -> Vec<Placing>;
/// Tags the games row and adds its players. Call in the transaction that inserted the row, only when it inserted.
pub async fn record(tx: &mut sqlx::PgConnection, game_id: Uuid, tag: GameTag,
                    started_at: DateTime<Utc>, placings: &[Placing]) -> sqlx::Result<()>;

pub struct Rule { pub points: [i32; 4], pub best_of: Option<usize>, pub order: Order }
pub enum Order { Wins, Score }   // Wins: then fewer games. Score: summed score of counted games, then best place
pub const CLUB_RULE: Rule;       // [3,2,1,0], all games, Wins
pub const WEEKLY_RULE: Rule;     // [10,6,3,1], best 3, Score

pub struct ResultRow { pub user_id: Uuid, pub username: String, pub place: i16, pub tied: i16, pub score: i32 }
#[derive(Serialize, TS)]
pub struct BoardRow { pub rank: u32, pub user_id: Uuid, pub username: String, pub games: u32,
                      pub wins: u32, pub points: f64, pub score: i32 }
/// Pure: groups, scores, orders, shares ranks on full ties. Best-of picks by points, then score.
/// `games` is all finished games; `points`, `score` and the best place use the counted ones.
/// Order is points, then the rule's `Order`. Add in exact twelfths (12 × sum of shared places / tied).
pub fn rank(rows: &[ResultRow], rule: &Rule) -> Vec<BoardRow>;
/// Club games that count: not voided, at least two humans; current live members only.
pub async fn club_rows(pool: &PgPool, club: Uuid) -> sqlx::Result<Vec<ResultRow>>;
/// Weekly games: not voided, `from <= started_at < to`, `created_at <= finish_by` (created_at = when it finished).
pub async fn weekly_rows(pool: &PgPool, from: DateTime<Utc>, to: DateTime<Utc>, finish_by: DateTime<Utc>)
    -> sqlx::Result<Vec<ResultRow>>;
```
Both row functions join `ranked_users`, so bots (no user id), `sim_*` and deleted accounts can never be ranked.

`record` for `Club(id)`: first `SELECT id FROM clubs WHERE id = $1 FOR KEY SHARE`; no row → leave `club_id` NULL.
**Required:** a club deleted mid-game must not make the foreign key fail and lose everyone's result and XP.

`ratelimit.rs`, with `AppError::TooMany` → 429 `RATE_LIMITED`:
```rust
/// Counts one use of `key`; Err(TooMany) past `max` per `secs`. Redis INCR, EXPIRE on the first use.
/// If Redis is down: log and allow.
pub async fn check(redis: &redis::Client, key: &str, max: u32, secs: u32) -> Result<(), AppError>;
```
Stubs: `api/clubs.rs` and `api/weekly.rs` with an empty `pub fn router() -> Router<AppState>`, nested at `/clubs` and
`/weekly` in `api/mod.rs`; empty `db/clubs.rs`. After this, only F2 edits `api/mod.rs` (one line).

Tests: places for no tie / two, three, four tied / leaver with the top score; `rank` for tournaments.md tests 2, 3, 8
and club ties at 2.5; best-of keeps 22 of 10+1+6+3+6; three-way shares sum exactly; voided, `sim_*`, deleted and
non-member rows excluded; one-human club game excluded; `record` with a deleted club keeps the game; 429 after `max`.

Accept: `cargo test -p server`; `cargo clippy --workspace --all-targets -- -D warnings`.

---

## F2 — Rooms

1. `RoomConfig.tag: GameTag` → `RoomSummary.tag` (`#[serde(skip)]`) → `FinishedGame.tag`. Every existing
   constructor uses `GameTag::None`. The actor only carries it.
2. `RoomSummary.members` excludes players who explicitly left a running game (`left[i]`), so "you already have a
   table" never sends someone to a seat they gave up.
3. **Start now.** It does not exist today: an unfilled room always waits 60 s.
   `RoomCmd::StartNow { user_id, reply: oneshot::Sender<Result<(), JoinError>> }`: creator only and still seated, else
   `NotInRoom`; not `Waiting` → `Started`; otherwise the same code as `Wake::BotFill` (SamehTheBot included).
   `POST /api/rooms/:id/start` → 200 `{ "started": true }`; 403 `NOT_HOST`; 409 `GAME_STARTED`; 404.
   REST, not `ClientMsg`, so the wire protocol does not change.
   Also make `seat_user`, `deps` and `summaries` in `api/rooms.rs` `pub(crate)`: C2 and W1 both call them.
4. `record_finished_game`: use the id returned by the existing insert; when a row was inserted, call `results::record`
   **before** the `users` updates, in the same transaction. "Exactly once" stays the existing
   `ON CONFLICT (room_id) DO NOTHING` plus this transaction.

Tests: start-now gives exactly one SamehTheBot and starts; non-creator 403; second call 409; a join racing start-now
gets a seat or `ROOM_FULL`, never an extra seat; recording twice gives one `game_players` row per human; a bots-only
seat adds none; an untagged game has `event` and `club_id` NULL; a leaver is absent from `members`.

---

## C1 — Club API

All under `/api/clubs`, all need `AuthUser`. Every handler starts with `db::users::get_by_id`; `None` → 401, since an
access token outlives account deletion by up to 15 minutes. **Never return an email, avatar URL or provider id.**

| Endpoint | Who | Success `data` | Errors |
|---|---|---|---|
| `GET /` | any | `ClubList { mine, public }` | |
| `POST /` `ClubSettings` | any | `{ id }` | 400 `BAD_CLUB`; 409 `TOO_MANY_CLUBS`; 429 |
| `GET /code/:code` | any | `ClubCard` | 404; 429 |
| `POST /code/:code` | any | `{ id }` (joins, any mode; already in = same reply) | 404; 409 `CLUB_FULL`, `TOO_MANY_CLUBS`; 429 |
| `POST /:id/join` | any | `{ status: "Joined" \| "Asked" }` | 404 if private, unknown or blocked; 409 as above, `TOO_MANY_REQUESTS`; 429 |
| `GET /:id` | member | `ClubPage` | 403 `NOT_IN_CLUB` (same reply if the club does not exist) |
| `PATCH /:id` partial `ClubSettings` + `reset_code?: bool` | owner | `ClubPage` | 403 `NOT_IN_CLUB`, `NOT_OWNER`; 400 |
| `DELETE /:id` | owner | `{ deleted: true }` | 403 |
| `POST /:id/leave` | member | `{ deleted: bool }` | 409 `OWNER_MUST_HAND_OVER`; 403 |
| `POST /:id/members/:user_id` `{ action }` | owner | `ClubPage` | 403; 404 target not in that state; 400 `NOT_YOURSELF`; 409 `CLUB_FULL`, `TOO_MANY_CLUBS` |

`action`: `approve`, `decline`, `remove` (= blocked), `make_owner`.

```rust
#[derive(Serialize, Deserialize, TS)] pub enum JoinMode { Public, Request, Private }  // column value is lowercase
pub struct ClubSettings { name_a: u8, name_b: u8, number: u8, emblem: u8, join_mode: JoinMode }
pub struct ClubCard { id: Uuid, name_a: u8, name_b: u8, number: u8, emblem: u8, join_mode: JoinMode,
                      members: u32, owner_name: String, mine: Option<MyState> }
pub enum MyState { Owner, Member, Asked }          // a declined person still sees Asked
pub struct ClubList { mine: Vec<ClubCard>, public: Vec<ClubCard> }
pub struct ClubPerson { user_id: Uuid, username: String, is_owner: bool }
pub struct ClubPage { card: ClubCard, code: String, members: Vec<ClubPerson>,
                      requests: Vec<ClubPerson>,   // empty unless the caller is the owner
                      tables: Vec<ClubTable>,      // empty until C2
                      rank: Vec<BoardRow>, history: Vec<ClubGame> }
pub struct ClubTable { room_id: Uuid, status: RoomStatus, players: Vec<String>, open_seats: u8, mine: bool }
pub struct ClubGame { id: Uuid, finished_at: String, seats: Vec<ClubGameSeat>, ranked: bool }
pub struct ClubGameSeat { name: String, score: i32, place: u8 }
```
All derive `TS`; `ts_drift.rs` exports `ClubSettings`, `ClubList` and `ClubPage` (the rest follow). One `ClubPage`
request serves the whole page: at most 30 people and 20 games, so no paging and one loading state.

Rules:
- **Live member** = status `owner`/`member` and the user is not deleted or purged. All lists, counts and permission
  checks use live members. A club with no live member does not exist for anyone.
- **Owner** = first live member by `(status = 'owner') DESC, since, user_id`. So when an owner's account is deleted,
  the earliest member is owner at once; no job, and nothing added to the purge. `make_owner` demotes any stored
  owner first, in one transaction.
- **Leave**: the owner with other live members → 409; the last live member → the club is deleted; a member's row is deleted.
- Public list: `public` and `request` clubs that are not full, that the caller is not in and not blocked from; 50, most members
  first, then **newest** first. Searching by name words (D51) is a client-side filter over this list.
- `asked` and `declined` rows expire 14 days after `since` (checked on read; a new ask overwrites). A declined person
  sees "asked" until then, so declining is quiet and cannot be nagged. At most 20 pending per club, 5 per person.
- Limits: 30 live members; per person 5 clubs, 2 owned (inheriting is exempt); name words and emblem in range
  (`NAME_A = NAME_B = 16`, `EMBLEMS = 12` as server constants). Code: 8 characters of `23456789ABCDEFGHJKMNPQRSTUVWXYZ`
  from `OsRng`, upper-cased on input, retried on collision.
- Rate limits: create 3/day; join, ask and code together 30/hour; per user.
- History: last 20 non-voided games of the club from `games.seats` and `scores`; `ranked` = two or more players.

**Races.** Every mutation is one transaction that locks, in this order, the joining person's `users` row (join, ask,
approve, make_owner, create) and then the `clubs` row, both `FOR NO KEY UPDATE`, then re-checks. No club row → 404.
`FOR UPDATE` would deadlock with recording a game. So: two people and one place → one gets `CLUB_FULL`; owner leaving
while someone joins → either the joiner gets 404 or the owner gets 409, never a club without an owner; joining two
clubs at once cannot pass the limit of 5.

Tests (`clubs_tests.rs`): clubs.md acceptance 1, 3, 6, 8, 9, 10; each mode (public joins; request asks → approve /
decline; private by id 404, by code works); every endpoint as outsider, member and owner, and with a deleted
account's token; blocked person retries by id, code and ask → 404, and it is absent from their public list; 5 parallel
joins for the last place → one wins; parallel owner-leave and join, 20 times, never leaves members without an owner;
inheritance; the 14-day expiry (set `since` by SQL); no reply contains `@`.


### C1b — Review fixes (~1.5 h), before C1 is committed

1. **Compile-time queries.** `db/clubs.rs` moves to `sqlx::query!` / `query_scalar!` / `query_as!` (a user-set stack rule).
   `0013_club_fixes.sql` adds a view `live_club_members` (what `LIVE` is today), so the shared text is in one place and every
   query is static. Binding is already safe: this is not an injection fix.
2. **Public list** hides new clubs: ties are ordered oldest first under the cap of 50, and full clubs come first. Exclude full
   clubs, order by members then `created_at DESC`.
3. **Test data on the real weekly board:** `record_is_idempotent_per_player` writes a weekly game dated now. Use `far_week()`, and
   once, in the dev database, void the rows it left: `UPDATE games SET void_reason = 'test data' WHERE event = 'weekly'`
   (safe only until W1 exists: no real weekly game can exist yet).
4. **Idle members rank last**, after everyone who has played. Ranking a non-player above a player is confusing.
5. `asked_count` ignores deleted accounts, as `requests` does. Otherwise asks the owner cannot see fill the 20 places for 14 days.
6. `ClubPatch` fields are `#[ts(optional)]`, so the client can send only what changed.
7. **Withdraw a request (D52c):** `DELETE /api/clubs/:id/join` → `{ withdrawn: true }`, any caller, idempotent, same reply for an unknown
   club; locks user then club; counts toward the join rate limit. `asked` → the row is deleted. `declined` → status `withdrawn` (add to
   the CHECK in 0013): not counted as pending, shown as no relation, and asking again before the 14 days puts it back to `declined`
   with the same `since`. Without this, withdrawing and asking again would undo a quiet decline.
8. `ratelimit::check`: a 1 s timeout around the Redis call, then allow. Allowing on failure is accepted (the limits that matter
   are in the database), but a hung Redis must not hang every join.

Tests: one per item 2, 4, 5 and 7 (withdraw frees a slot; a declined person cannot reach the owner again; both look the same to the
asker). `results_tests` clean up the clubs they create, like `clubs_tests`.
---

## C2 — Club tables

- `POST /api/clubs/:id/tables` `{ turn_seconds? }` (default 15) → `{ room_id }`. 403 `NOT_IN_CLUB`; 400; 429 (20/hour). If the
  caller already sits at an unfinished table of this club, return that one: a double tap makes one table. Guard the
  check and the spawn with a `static tokio::sync::Mutex`. The room: `private: true`, `invite_code: None`, `tag: Club(id)`.
  A club room has no code, so code joins and Quick Join cannot reach it and the room list does not show it.
- `POST /api/rooms/:id/join`: for a `Club` room the caller must be a live member, else 403 `NOT_IN_CLUB`. `/join/<room>`
  links keep working for members.
- `ClubPage.tables`: unfinished rooms with this tag.
- `remove`, `leave` and `DELETE`: send `RoomCmd::Leave` to that club's `Waiting`/`Starting` rooms for those people. A running
  game is not touched, and the removed person is not ranked anyway.

Tests: clubs.md acceptance 2, 4, 5, 7 (full game on instant timings); join by id as non-member 403, by code 400; removed
while waiting loses the seat; club deleted mid-game still records the game and XP; two parallel starts give one table.

---

## S — App shell (both features)

- Routes, all `ProtectedRoute`, with placeholder screens exported from the files C3 and W2 will fill:
  `/clubs`, `/clubs/:id`, `/club/join/:code`, `/weekly`. A signed-out invite link already returns after login.
- `api.ts`: `export` `request`; add `class ApiError extends Error { code; status }`, thrown instead of `Error` with the **same message**.
- `roomStore.enterRoom(roomId: string, opts: { canStart: boolean }): void`: sets `phase: 'joined'`, `roomId`,
  `canStart`, `isHost: false`, and connects. New state `canStart`, false by default, true also after `createRoom`.
  Screens then `navigate('/game')`.
- `startNow(): Promise<void>` → the start endpoint. Button "Start now" in `WaitingTable` and `InviteTable` while
  `canStart` and the room is `Waiting`.
- Home (provided component, AD41: additive only): the dead "Social" icon opens `/clubs`; one Weekly entry (TOURN1).

Tests: routes render; `enterRoom` connects; the button shows only for the starter and disappears once starting; existing suites pass.

## C3 — Club screens (the UX expert settles wording and layout; not the number of screens)

| Screen | Content | One primary button |
|---|---|---|
| **Clubs** `/clubs` | My clubs; "Find a club" (public list, Join / Ask / Asked); "Enter a code". Create is a dialog: two words, emblem, three-way "Who can join?" | Create a club |
| **Club** `/clubs/:id` | Tabs Tables / Rank / History. "Members (N)" sheet: people, requests (owner), invite link and code. "..." menu: leave; owner: join mode, new code, delete | Start a table |
| **Join** `/club/join/:code` | Emblem, name, member count | Join |

TanStack Query; club page refetches every 10 s while visible; mutations invalidate it. "Join" at a table calls
`api.rooms.joinByRoomId`, then `enterRoom`; "Start a table" and "Back to your table" call `enterRoom(id, { canStart: true | false })`.
Strings and the word lists in `config/clubText.ts`; the list lengths must match the server constants. Existing `ui/` parts only.

Tests: loading / error / empty / filled for each screen; owner-only controls hidden from members; each error code has
a plain sentence; 375 px layout (Playwright screenshot of the club page).

Release acceptance: `cargo test --workspace`, clippy, `vitest`, `tsc`, lint; on the online stack with two accounts: create,
join by link, ask and approve, play a game, see rank and history; D29 deletion hands over the club.

---

## Risks and limits

- **Rank can be farmed with a second account.** Two accounts and bots count as "two members". Only identity checks
  would stop it; the owner can remove people, and there are no prizes. Accepted.
- **`/auth/oauth` accepts forged tokens** (existing: the signature is not checked), so anyone who knows a person's
  provider id can sign in as them, and here could delete their club. Clubs expose no provider ids or emails and add no
  sign-in path, so this is no worse. It **must be fixed before any public build**; separate task.
- `/auth/register` has no rate limit, so per-account limits do not stop mass accounts. Same release gate.
- `GET /api/rooms/:id` shows a private room's code to any signed-in caller with the id (existing). Club rooms have none.
- Usernames are unmoderated and now appear to strangers in the public club list, as on the leaderboard today.
