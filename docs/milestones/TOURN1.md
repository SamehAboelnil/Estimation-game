# TOURN1 — Weekly tournament

Decisions: D47, D49 as amended by D51 and D52, AD54, AD57. Product: `docs/product/tournaments.md`. Built on F1, F2 and S of
`docs/milestones/CLUBS1.md`.

## What the user gets

One screen, **Weekly**: when it ends, your points, a **Play** button, the top 20, and last week's champion. Free, every
signed-in player, Monday to Sunday UTC. A game is you against the same three bots (SamehTheBot and two Experts), started at
once. Best three games count. No sign-up, no waiting, no code, no other players.

## Packages

| Pkg | Files it owns | Start |
|---|---|---|
| **W1** server (~1.5 h) | `server/src/api/weekly.rs`, `server/tests/weekly_tests.rs`, one line in `tests/ts_drift.rs`, generated types | after F2; **may run beside C2**, no shared file |
| **W2** screen (~2 h) | `components/weekly/WeeklyScreen.tsx`, `lib/weeklyApi.ts`, `config/weeklyText.ts`, tests | new files after W1 and the UX pass; runnable after S |

No migration, background job or new table: the board is F1's `rank()` over `weekly_rows()`, computed on each read.

## W1 — Server

Both need `AuthUser` and a live account (401 otherwise).

| Endpoint | Success `data` | Errors |
|---|---|---|
| `GET /api/weekly` | `WeeklyPage` | 401 |
| `POST /api/weekly/play` | `{ room_id }` | 401; 429 (20 new games an hour) |

```rust
#[derive(Serialize, TS)]
pub struct WeeklyPage {
    pub ends_at: String,              // RFC 3339
    pub top: Vec<BoardRow>,           // 20
    pub me: Option<BoardRow>,         // None until your first finished game
    pub champions: Vec<String>,       // last week's rank 1; several if shared; empty if none or still counting
    pub running: bool,                // you have an unfinished weekly game
}
/// `now` is a parameter so tests need no clock.
pub async fn weekly_page(pool: &PgPool, me: Uuid, running: bool, now: DateTime<Utc>) -> sqlx::Result<WeeklyPage>;
/// Monday 00:00 UTC of the week containing `t`.
pub fn week_start(t: DateTime<Utc>) -> DateTime<Utc>;
```
- **Boundary.** Week = `[start, start + 7 days)` by `started_at`; a game must finish by `start + 7 days + 1 h`. Last week's
  champion shows from Monday 01:00 UTC. Nothing is frozen or stored: after that hour no new game can enter the old week.
  Only a deleted account or a voided game can still change it.
- **Play**, under one `static tokio::sync::Mutex` so parallel taps cannot open two games:
  1. The caller sits at an unfinished `Weekly` room (`RoomSummary.members`) → return it, before the rate limit, so
     Continue never fails.
  2. Else the rate limit, then `spawn_room` (`private: true`, `invite_code: None`, `turn_seconds: 15`, `tag: Weekly`) and
     `RoomCmd::StartNow` as its first command, awaiting the reply.
- **Nobody else can ever sit there**, with no extra check in `api/rooms.rs`: all seats are filled before the id is returned, and
  the room closes if its only human leaves before the start. A test proves it.
- The normal 3 s start countdown gives the client time to connect.
- **Voiding:** `UPDATE games SET void_reason = '...' WHERE id = '...'`, by hand.
- A room has one tag, so ordinary and club games can never count here.

### Which games count

| What happened | Counts? |
|---|---|
| Reached round 18 in time | Yes, by place |
| Explicit Leave (the Expert finishes it) | Yes: 4th place, 1 point (D51c); frees the player to start another |
| Finished after Monday 01:00 UTC, or the server restarted | No |
| Player away; the Expert took the seat at 60 s and finished | **Yes today (D51). PE recommends no; PM-QUESTION** |

**Why the last row matters.** Open a game, close the tab, repeat: a script gets about 200 Expert-played games a week and keeps the
best three. Real players cannot compete with that. "One game at a time" slows it but does not stop it.
Recommended rule: *if the Expert takes over your seat, that game is not counted*, neither points nor a penalty. A short drop
(under 60 s) still counts, and XP and the result stay (D13). Cost, in F2: one `bool` in the actor set when `Wake::Takeover` fires for
a human; `finish()` sends `GameTag::None` instead of `Weekly` when it is set. Build only if the PM agrees.

Tests (`weekly_tests.rs`). The database is shared and real: give each test its own week far in the future (`now` = year 2200 plus a
random number of weeks) and insert games with explicit `started_at` and `created_at`. **Never write a weekly game dated now**, and
void the one real game below afterwards. Cover: tournaments.md acceptance 1–9; `week_start` on Sunday 23:59:59, Monday 00:00
and New Year; champion empty at Monday 00:30 and present at 01:00; `me` at rank 25; two parallel `play` calls → one room; `play`
during a game → the same room; after Leave → a new one; seats are human, SamehTheBot, Bot, Bot; another account joining by id →
409 and no seat; one real game through `play` adds exactly one row; `sim_*` and deleted accounts absent; signed out → 401.

Accept: `cargo test -p server`, clippy.

## W2 — Screen

`/weekly`, TanStack Query, refetch every 60 s: "Ends in 3 d" in local time; one **Play** button (**Continue** when
`running`); "You: #7, 22 points, 3 games"; the top 20 with your row highlighted; a "Champion: name" line; "Be first" when
empty. Play → `POST`, `roomStore.enterRoom(room_id, { canStart: false })`, `/game`. One line explains it: "You against the same
three bots. Your best 3 games count: 1st 10, 2nd 6, 3rd 3, 4th 1." Leave dialog text: D52(b). Loading and error states. Strings
in `config/weeklyText.ts`.

Home: one entry, "Weekly - ends in 3 d", with last week's champion. `HomeScreen` is a provided component (AD41) and shows two
invented panels. Default until the user answers: S makes the first panel show the real weekly data and open `/weekly`, keeping
its box and style; the second stays as it is.

Tests: loading, error, empty, not ranked, ranked, running; 375 px.

Release acceptance: full gates; on the online stack one account plays a weekly game and appears on the board; Quick Join and club
games do not change it.

## Risks

- SamehTheBot won 96% against three Experts, so first place will be rare and most players will score 6 or less per game. It is the same
  for everyone (D51), but may feel discouraging.
- Second accounts and forged OAuth sign-ins: as in CLUBS1; no prizes. Revisit before any prize is offered.
