# SAMEH1 — SamehTheBot in every game with bots (online and offline)

Decisions: D45, D46, AD51, AD52, AD53. Revised 2026-12-10: search ships in the first release (96.0% wins on
held-out deals against three Experts, playbook 34.2%); one history covers online and offline games.

## What the user gets

| Where | Release 1 | Release 2 (optional) |
|---|---|---|
| Offline, any device | His name, search policy, games saved in that browser with a record page | – |
| Offline on this PC's dev server | same, plus saved to a file on disk | + LLM between near-equal options |
| Online | His name, search policy; games saved to the same file when the server has `SAMEH_HISTORY_FILE` | + LLM between near-equal options |

The LLM has no measured effect on results (40 paired games), so it is last.

## Packages, order, and what may start now

| Pkg | Files owned | Needs | Start |
|---|---|---|---|
| **A** round log, playbook | `game-core/src/{game,round}.rs`, `ai/mod.rs`, `ai/sameh/`, `tests/sameh_tests.rs` | – | written, in the tree |
| **C1** wasm seat | `game-wasm/src/lib.rs` | A | written, in the tree |
| **D1** search into core | `game-core/src/ai/sameh/`, `game-core/src/game.rs`, `game-core/examples/sameh*`, `tests/sameh_tests.rs` | A | **now** (the upgrade engineer) |
| **G1** record in core + wasm | new `game-core/src/ai/sameh_record.rs`, `ai/mod.rs`, new `game-core/tests/sameh_record_tests.rs`, `game-wasm/src/lib.rs` | A, C1 | **now** (the engineer who did A and C1) |
| **D2** build profile | root `Cargo.toml` | D1 | after ONLINE1 commit (5 min) |
| **B** server | `server/src/ws/protocol.rs`, `server/src/room/{actor,bot}.rs`, generated `SeatOccupant.ts` | D1 | after ONLINE1 commit |
| **C2** frontend identity | files listed in C2 | B1, C1 | after ONLINE1 commit |
| **G2** offline history UI | files listed in G2, incl. `server/tests/ts_drift.rs` | C2, G1 | after C2 |
| **G3** online history | `server/src/room/{sameh_history,actor,mod}.rs`, `config.rs`, `state.rs`, `main.rs`, `api/rooms.rs`, `server/tests/helpers.rs` | B, G1 | after B, parallel with G2 |
| **E**, **F** LLM online / offline | see below | G3 / G2 | release 2, last |

D1 and G1 share no file and run in parallel; so do G2 and G3. B and C2 are **one commit** (`tsc`
fails between them) and may overlap once B1 is done. If D1 slips, B and C2 still ship with whatever
`sameh::decide` does; no host code changes when search lands.

Until ONLINE1 is committed: no edits under `frontend/` (Vite 5180 hot-reloads), `server/`, `soak/`, or
root `Cargo.toml`. `game-core` must compile at every save and `ai::decide` must not change (the simbots
use it). Run only `cargo test -p game-core -p game-wasm -j 4`; do not run `npm run wasm`. Commit by explicit path.

Full gates, end of release 1: `cargo test --workspace`; `cargo clippy --workspace
--all-targets -- -D warnings`; in `frontend`: `npm run wasm && npx vitest run && npx tsc --noEmit
&& npm run lint && npm run build`.

---

## A — Core: playbook policy and round action log (written)

1. `RoundState` gains `pub actions: Vec<(Seat, Action)>`, empty in `new`. `Game::apply` pushes
   `(seat, action)` **only after** the action succeeded (AD12: an `Err` leaves the game unchanged).
   ```rust
   /// The current round's actions in order. Public information; reset at each deal.
   pub fn round_actions(&self) -> &[(Seat, Action)]
   ```
   Not added to `PlayerView` or any wire type.
2. `ai/sameh/playbook.rs`: **copy** `game-core/examples/sameh/playbook.rs` (do not edit the example;
   another engineer is in it), imports changed to `crate::`.
3. `ai/sameh/mod.rs`, `pub mod sameh;` in `ai/mod.rs`:
   ```rust
   pub const NAME: &str = "SamehTheBot";
   pub type RoundLog = [(Seat, Action)];
   #[derive(Clone, Debug)] pub struct Params { pub budget: f64 } // D adds fields
   impl Params {
       pub fn playbook() -> Self;              // budget 0: no search
       pub fn with_budget(budget: f64) -> Self;
   }
   #[derive(Clone, Copy, Debug)] pub struct Scored { pub action: Action, pub ev: f64 }
   #[derive(Clone, Debug)] pub struct Move { pub action: Action, pub options: Vec<Scored> }
   /// None iff `view.legal_actions` is empty; otherwise `Move.action` is one of them.
   pub fn decide(view: &PlayerView, log: &RoundLog, params: &Params) -> Option<Move>
   ```
   Slice 1 body: playbook action; if `None`, Expert `ai::decide` with a fixed-seed RNG; then first
   legal. `log` and `params` are unused until D.

Tests (`sameh_tests.rs`): 20 full games with him in seat 1 finish with every move legal; same inputs
give the same move; over 5 games his choice differs from Expert's at least once (he is not a
relabelled Expert); `round_actions` replayed over the same deal reproduces the view, is empty after
a deal, and is unchanged by a rejected action.

Accept: `cargo test -p game-core -j 4`; clippy on `game-core` clean.

## B — Server (~2 h)

**B1.** `SeatOccupant` gains the unit variant `SamehTheBot`, doc `/// The bot named SamehTheBot (D45).`
Regenerate with `UPDATE_TS=1 cargo test -p server --test ts_drift`.

**B2.** `actor.rs`:
- `Occupant::Sameh`. `BotFill`: if no seat is already `Sameh`, the first `Empty` becomes `Sameh`;
  remaining empties become `Bot`. (Leave during the countdown reopens the lobby and fills again;
  this rule is why a second one cannot appear.)
- `room_state` maps it to `SeatOccupant::SamehTheBot`. `finish` records `username: NAME`,
  `user_id: None`. `start_game` already gives any non-human `Controller::Bot`.
- `on_turn(Bot)`: occupant `Sameh` calls `bot::sameh_action(game, seat)`; every other seat,
  including taken-over humans, calls `bot_action`.
- `ActBy` and `LOG_VERSION` do not change.

```rust
// bot.rs
/// Search budget for his moves (AD53).
const SAMEH_BUDGET: f64 = 0.25;
/// SamehTheBot's action from his own view (D45): `ai::sameh::decide` with that budget, inline.
pub fn sameh_action(game: &Game, seat: Seat) -> Option<Action>
```

Tests: solo creator gives `[Human, SamehTheBot, Bot, Bot]`; three humans give one `SamehTheBot`; four
humans give none; leave after fill, then a new join and refill, still gives exactly one; dropped human
past takeover and a leaver both stay `Human` on the wire; finished game's record has his name and no
`user_id`. Update the `seats[1..] all Bot` assertion. `VOID_SEED` assumes three Experts: if its test
breaks, rescan for a seed and fix the comment; do not weaken the test.

Accept: `cargo test -p server`, clippy.

## C — Offline and UI (~2 h)

**C1 wasm (written; G1 raises the budget to 0.25).** `const SAMEH_SEAT: u8 = 1` and `const SAMEH_BUDGET: f64 = 0.0` in `game-wasm`;
`WasmGame::sameh_seat(&self) -> u8`; `bot_action` for that seat calls
`ai::sameh::decide(&view, game.round_actions(), &Params::with_budget(SAMEH_BUDGET))`, others Expert.
Test: the seat's action equals `sameh::decide`'s and the game still reaches round 18.

**C2 frontend.** Files: `src/wasm/engine.ts`, `src/transport/localHost.ts`, `src/lib/{seatLabels,
tableHelpers,viewSelectors}.ts`, `src/components/rooms/WaitingRoomScreen.tsx`, their tests.
- `Engine` and `WasmEngine` gain `samehSeat(): number`; `LocalHost.room()` builds seats from it:
  seat 0 human, that seat `'SamehTheBot'`, the rest `'Bot'`.
- `seatLabels.ts`: `export const SAMEH_LABEL = 'SamehTheBot'` and
  `export function occupantName(o: SeatOccupant | undefined, seat: number): string`, used by both
  `tableHelpers` and `viewSelectors` (removes today's duplicate).
- Waiting room: a `'SamehTheBot'` slot uses the bot style with label `SAMEH_LABEL`.
- No other component changes; provided components are not touched (AD41).

Tests: offline `RoomState` has exactly one `'SamehTheBot'` at `samehSeat()`; "Play again" likewise;
`seatNames` and `playersFromRoom` give `['Ann','SamehTheBot','Bot 3','Bot 4']`; waiting-room label.

Accept: full gates; both E2E runs (`local`, `server`); one look at the table at 375 px: the 11-letter
name must not overlap a neighbour (report it if it does, do not restyle).
Measure his decision time in the browser over one offline game: p95 ≤ 150 ms; if above, lower
`SAMEH_BUDGET` in `game-wasm` and report.

---

## D — Search into core

**D1 (~2 h, now).** Move `policy.rs` and `search.rs` from `game-core/examples/sameh/` into
`game-core/src/ai/sameh/`. `fmt.rs` goes too (the prompt uses it), as `pub`. The example imports the
library and deletes its copies, including `playbook.rs`; runner, history, stats and HTTP stay in the example.
- `search_move` becomes the body of the existing `sameh::decide`. Same signature; `Move` may gain fields.
  `params.budget <= 0.0` is playbook only, so `Params::playbook()` and `with_budget(0.0)` keep their meaning
  and `with_budget(1.0)` equals `Params::default()`.
- Add `pub const POLICY: &str = "search-v2";`.
- `shell()` becomes a `pub(crate)` constructor in `game.rs`, replacing the JSON patch.
- `gen_range` over `usize` becomes `u32`: wasm32 samples `usize` differently, so browser and server
  would choose differently from the same position.
- No environment reads in `game-core`; tuning overrides stay in the runner.
- Keep the `options` tie-break and all constants as measured.

Accept: the honesty tests pass in the library; `cargo test -p game-core -j 4` and clippy on `game-core`.
The `u32` change alters sampling, so rerun deals **6000-6099** once, LLM off, recording off: win rate within the
interval of the earlier run (89/100). Do not re-run or tune on 5000-5199.

**D2 (5 min, after the ONLINE1 commit).** Root `Cargo.toml`: `[profile.dev.package.game-core] opt-level = 2`. All our
builds are debug, including local WASM; without this, search is far slower than the measured times.

Budget for hosts: **0.25**, server and browser. It is not significantly weaker than full, and p95 is 13 ms natively,
so the server calls it inline (AD53). Measure WASM in C2's acceptance: p95 over one game ≤ 150 ms.

---

## G — One history of his games

One record format, built in Rust for both hosts; TypeScript only stores and shows it.

| | Stored where | Seen where |
|---|---|---|
| Offline, any device | that browser's `localStorage` | `/sameh` page; export button |
| Offline, this PC's dev server | also appended to `scripts/sameh-the-bot/history/app-games.jsonl` | `/sameh` page |
| Online, with `SAMEH_HISTORY_FILE` set to that path | same file | `/sameh` page on this PC |

**In a record:** his dealt hand and his own actions each round, the round result by seat number (promises,
tricks, points: public to the table), final scores, outcome, policy version, whether the LLM was on, date, source.
**Not in it:** other players' cards, any name, user id, room id or seed.

### G1 — Record in core and wasm (~1.5 h, now)

`game-core/src/ai/sameh_record.rs`, `pub mod sameh_record;`. Pure; serde, and `ts_rs::TS` under feature `ts`:
```rust
pub const RECORD_VERSION: u8 = 1;
pub enum Source { Online, Offline }
pub enum Outcome { Unfinished, Win, Tie, Loss }       // Tie = shared win (D18)
pub struct RoundRecord {
    pub round: u8,
    pub trump: Option<Trump>,
    pub hand: Vec<Card>,               // his 13 cards, sorted
    pub actions: Vec<Action>,          // his own, in order
    pub result: Option<RoundResult>,   // None = void round
}
pub struct GameRecord {
    pub v: u8, pub id: String, pub date: String, pub source: Source,
    pub policy: String, pub llm: bool, pub seat: Seat,
    pub rounds: Vec<RoundRecord>,
    pub final_result: Option<FinalResult>, pub outcome: Outcome,
}
impl GameRecord {
    /// `id` and `date` (ISO 8601, game start) come from the host.
    pub fn new(id: String, date: String, source: Source, policy: &str, llm: bool, seat: Seat) -> Self;
    /// Adds the round that just ended. Does nothing outside RoundOver/GameOver or if already added.
    /// On GameOver also sets `final_result` and `outcome`.
    pub fn add_round(&mut self, view: &PlayerView, log: &RoundLog);
}
```
- `hand` = `view.hand` plus his cards in `view.round_tricks` (all 13, whether scored or void).
- `actions` = `log` entries of his seat. `result` = `view.last_result`, which is `None` for a void round.
- `outcome`: not in `winners` = `Loss`; only winner = `Win`; several = `Tie`.

`game-wasm`: `SAMEH_BUDGET = 0.25`. `WasmGame` keeps an inner
`GameRecord`, updated in `apply` after a successful action, with empty `id` and `date`.
```rust
/// SamehTheBot's record so far as JSON, stamped with the host's id and date (D46).
pub fn sameh_record(&self, id: &str, date: &str) -> Result<String, String>
```
`policy`: `sameh::POLICY` once D1 lands; until then the literal `"playbook-v1"`.

Tests: full game gives 18 rounds, each with 13 distinct cards and only his actions; a void round has `result: None`
and 13 cards; outcome win / tie / loss from constructed `winners`; abandoned game stays `Unfinished`; calling
`add_round` twice adds once; **the JSON contains no card outside his own dealt hand for that round**.

Accept: `cargo test -p game-core -p game-wasm -j 4`, clippy on both.

### G2 — Offline storage and the record page (~3 h, after C2)

Files: `server/tests/ts_drift.rs` (also export `GameRecord`) and generated types; `src/wasm/engine.ts`,
`src/transport/{localHost,local.worker,LocalTransport}.ts`, `src/lib/{offline,api}.ts`, new `src/lib/samehHistory.ts`,
new `src/components/screens/SamehScreen.tsx`, `src/App.tsx` (route), `src/components/SessionGate.tsx` and
`GameEndView` in `GameRouter.tsx` (links), `frontend/vite.config.ts`, `.gitignore`, tests.

1. `Engine.samehRecord(id, date): GameRecord`. `LocalHostOptions.onRecord?: (r: GameRecord) => void`, called after a batch
   containing `RoundScored` or `RoundVoid`. Worker generates `crypto.randomUUID()` and an ISO date per game and posts
   `{ kind: 'record', record }` (not a `ServerMsg`). `LocalTransport` takes `onRecord?`; `startOfflineGame` passes `saveRecord`.
2. `samehHistory.ts`, key `sameh-history-v1`:
   - `saveRecord(r)`: insert or replace by `id`, so a game is saved after every round and an abandoned one survives as
     `Unfinished`. Games with no finished round are not saved.
   - Keep the newest **200** games (about 2 MB). When one is dropped, its outcome is added to stored totals first, so
     the record never shrinks. Any storage error is swallowed: history must never interrupt a game.
   - `loadHistory(): { games: GameRecord[]; totals: Record<Outcome, number> }`; unreadable data counts as empty.
   - `exportJsonl(): string`.
3. `SamehScreen` at `/sameh`, no login: headline "Played N, won W, shared T, lost L" and separately "Unfinished U";
   games newest first (date, Online/Offline, outcome, his score and the others'); a game opens to its rounds: hand, trump,
   promise, tricks, points, his actions. Buttons: Export (downloads `.jsonl`) and Back. Loading, empty and error states.
   Links: beside "Play offline" on sign-in, and on the offline game-over screen. Strings in one constants object.
4. Dev-server file (`vite.config.ts` plugin, `command === 'serve'` only; off under Vitest and when `VITE_LOCAL_PACE=fast`,
   so E2E games are not recorded). `/__sameh-history`: `GET` returns the file's lines as a JSON array; `POST` appends one
   record. Loopback clients only, `Origin` absent or equal to the request's own host, body ≤ 64 KB, must parse as an
   object with a string `id`. The file path is fixed in the plugin and never taken from the request. Finished games
   only; a failed `POST` is ignored, since the browser copy exists.
   `SamehScreen` merges `GET` with `loadHistory()`, deduplicated by `id`; if `GET` fails, browser games only.
5. `.gitignore`: `scripts/sameh-the-bot/history/app-games.jsonl`.

Tests: save, replace by id, cap with totals kept, corrupt storage, quota error; `LocalHost` emits a record per round and
marks game over; page with none / offline / merged records counts each game once. `npm run build` output contains no `__sameh-history`.

### G3 — Online history (~1.5 h, after B)

- `Config.sameh_history_file: Option<String>` from `SAMEH_HISTORY_FILE`; unset (default, tests, public) = off.
- `room/sameh_history.rs`: `spawn_history_writer(path: PathBuf) -> mpsc::UnboundedSender<GameRecord>`, the pattern of
  `spawn_recorder`: one line per game, errors logged only. `RoomDeps.sameh_history: Option<...>`, via `AppState`.
- Actor: if the sender exists and a seat is `Sameh`, create a `GameRecord` in `start_game` (`id` = fresh UUID, **not** the room id);
  `add_round(&game.view(seat), game.round_actions())` after each round-ending batch, before the next deal; send it in `finish`.
  Abandoned online games are not written, as in the `games` table.
- `docs/online-testing.md`: how to set it. Do not set it for simbot or soak runs; their games would fill his history.

Tests: sender set, a finished game yields one 18-round `Online` record that fails nothing in G1's "no other cards" check and contains no
username or room id; unset yields nothing.

---

## E and F — LLM (release 2)

Built last: measured effect is not distinguishable from zero. `GameRecord.llm` becomes true when it is enabled.

**E, server (~2 h).** With `SAMEH_LLM_URL` set (loopback hosts only, else logged and off): when his turn is scheduled, run `decide` in
`spawn_blocking`, ask the model if `near_ties` has at least two options (400 ms, no proxy, no redirects, one request at a time), and store
the result in a `oneshot` receiver on the actor. When the bot timer fires, use it if ready, else inline `decide`. Unset: B's inline path, unchanged.
Metric `game_sameh_moves_total{by="search|llm"}`. Tests: valid / junk / slow fake model; non-loopback URL refused.

**F, offline (~2 h).** WASM builds the prompt and validates the reply; TypeScript carries strings.
`WasmGame::sameh_think(seat) -> Option<String>` (prompt JSON, keeps the `Move`) and `sameh_resolve(seat, reply: Option<String>) -> Option<String>`.
`LocalHostOptions.askModel?`, used only for his seat; a reply after `stop()` or after the turn moved on is ignored; two failures in a row stop
asking for that game. `lib/samehLlm.ts` posts to `/sameh-llm` with a 1 s abort. Vite proxies that path to `SAMEH_LLM_URL` only when serving,
the URL is loopback and the client is loopback. `npm run build` output contains no `sameh-llm`.

---

## His online record in SQL

Finished online games, no new code after B (also counts a shared win; abandoned and offline games are not in this table):
```sql
WITH g AS (
  SELECT scores, (s->>'seat')::int AS me
  FROM games, jsonb_array_elements(seats) s
  WHERE jsonb_typeof(scores) = 'array'
    AND s->>'username' = 'SamehTheBot' AND s->>'user_id' IS NULL)
SELECT count(*) AS games, count(*) FILTER (WHERE (scores->>me)::int =
  (SELECT max(x::int) FROM jsonb_array_elements_text(scores) x)) AS wins FROM g;
```

Match-runner games stay in `scripts/sameh-the-bot/history/{games,rounds}.jsonl`. Do not add them to the app's record: different opponents.
Never use the Redis action log for history: it holds every player's cards and expires in 24 h.

## Risks

- 96% is against three Expert bots, which the search simulates exactly. Nothing is measured against people; he may feel very hard to beat.
  The budget is the dial (1/16 gave 79.5%).
- Clearing browser data erases that browser's offline history; on this PC the file keeps finished games. A phone's offline games
  stay on the phone unless exported.
- A human can register the username `SamehTheBot`; not blocked here (the SQL above excludes them).
