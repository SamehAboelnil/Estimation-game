# Decision log — single source of truth

This file overrides any conflicting text in `CLAUDE.md`. Full product spec:
https://claude.ai/artifact/LthR2dkrUgwmXjvSETPXT6 · Engineering plan:
https://claude.ai/artifact/VzcNuoZ8aZ7ipaiGwtbHZs (the repo copies are
`docs/decisions.md` and `docs/engineering-plan.md`; if they disagree, this file wins).

**Owners.** Product Manager owns D-rules and product scope. Principal Engineer owns
AD-architecture and the plan. The user owns anything marked *user* and any
disagreement the PM and PE cannot settle. New decisions are appended with an id,
date, owner and one-line rationale. Never edit an existing decision silently;
supersede it with a new entry.

---

## Game rules (canonical)

- 4 players, no partners, 52-card deck, 18 rounds. Rank 2 (low) … A (high).
- Call strength high → low: No Trump (Open) > ♠ > ♥ > ♦ > ♣.
- Highest total after round 18 wins; ties share the win.

### Rounds 1–13

1. **Deal and preview.** 13 cards each, sorted ♠ ♥ ♣ ♦ high→low. 10 s preview (UI only).
2. **Dash Call.** From the opener, in play order, each player chooses Dash Call (win zero
   tricks) or Continue. Max 2 per round. Dashers skip auction and estimation.
3. **Auction.** From the opener, in play order among non-dashers: call (4–13 + suit) that
   beats the current call, or pass. Beats = higher number, or equal number and stronger
   suit. A pass is final unless a raise reopens the auction. Ends when one caller remains.
4. **Confirm or raise** (D2). Leader confirms or raises the number (suit locked). A raise
   clears every pass and reopens the auction to all non-dashers. Repeat until Confirm.
5. **All pass** → void round (D3, D11).
6. **Estimation.** Trump fixed. Every other non-dasher, in play order from the caller,
   estimates 0..=caller's number. Equal to the caller's number = **With** (scoring label
   only, not a team). A 0 is a normal estimate (D9). Last estimator may not make the
   total 13; automatic Risk (D6).
7. **Play.** Caller leads. Must follow suit; otherwise any card. Emit Avoid when a player
   cannot follow. Highest trump wins, else highest of led suit; No Trump = highest of led
   suit. Trick winner leads.
8. **Score** after 13 tricks.

### Rounds 14–18 (color rounds)

- Preset trump: 14 No Trump, 15 ♠, 16 ♥, 17 ♦, 18 ♣.
- No Dash Call, no auction, never void. All 4 estimate 0–13 in play order from the opener;
  total ≠ 13; automatic Risk for the last estimator.
- Super Call / caller: D10.

### Scoring (D1) — multiplied by the round multiplier (D11)

| Outcome | Points |
|---|---|
| Made it exactly (any non-Dash player) | +(10 + tricks won) |
| Caller or With, made it | +10 more |
| Only non-Dash player who made it (D12) | +10 more |
| Last estimator on Risk, made it | +10 per Risk level |
| Missed (any non-Dash player) | −(tricks over or under) |
| Caller or With, missed | −10 more |
| Only non-Dash player who missed (D12) | −10 more |
| Last estimator on Risk, missed | −10 per Risk level |
| Dash Call made (0 tricks) | +25 if Over, +33 if Under |
| Dash Call missed | −25 if Over, −33 if Under |

Over = total of all estimates (caller's number included) > 13; Under = < 13.

Worked examples (×1): Caller 5♠ estimates A5 B3 C2 D4 (14), tricks A5 B4 C1 D3 →
A +35, B −1, C −1, D −1. Caller A6, B With 6, C 0, D 2, tricks A6 B6 C1 D0 → A +26,
B +26, C −1, D −2. Dash Call in an Under round, made → +33.

---

## Decisions

| ID | Owner | Decision |
|---|---|---|
| D1 | user | Jawaker score table above is the only table. No ×2 for 8+, no flat ±23. |
| D2 | user | Confirm/raise kept as a house rule. Timer expiry = Confirm. |
| D3 | user | All pass → void round: no play, no score; D11 applies. |
| D4 | user | Original brand. Codename `BRAND` constant until a trademark search (before R1). No "Pocket Estimation" text, style or assets. |
| D5 | PM | Seat 0 = host; seat index increases in play order (counterclockwise = turn passes to the right). Round 1 opener = seat 1. Later rounds: previous round's caller. After a void round: the seat after that round's opener. |
| D6 | user | Risk is automatic for the last estimator when \|total − 13\| ≥ 2. Level = floor(\|total − 13\| / 2), max 3. |
| D7 | PM | Sa'aydeh = every non-Dash player missed. Round scores 0 for everyone (Dash included); D11 applies. |
| D8 | PE | All rules, validation and scoring live in `game-core`. Clients render server state only. `frontend/src/lib/scoring.ts` is deleted (M5). |
| D9 | user | A 0 estimated after trump is known is a normal estimate (made = +10, missed = −tricks taken), not a Dash Call, and does not count toward the 2-Dash cap. |
| D10 | PM | Color rounds: only an estimate of 8+ may name a new trump. Caller = highest estimate (ties: earlier seat in play order from the opener) and leads. If the caller made a Super Call, that trump applies; otherwise the preset trump. |
| D11 | PM | Void or Sa'aydeh scores 0 and arms the next round that actually scores: ×2, or ×4 if already armed; never above ×4. A scored round uses the multiplier then resets to ×1. Color rounds cannot be void. A multiplier armed at round 18 is lost. |
| D12 | PM | Sole winner / sole loser are counted among non-Dash players only. |
| D13 | PM | Timeout = safe action, never the bot: Dash→Continue, auction→Pass, confirm→Confirm, estimate→lowest legal estimate that does not make 13, play→lowest legal card. A disconnected seat gets safe actions for its first 60 s away, then the Expert bot. The human keeps the result. |
| D14 | PM | Rating (R1, not R0): bot tables and offline games don't move rating; tie = draw; a dropped player keeps the result. |

## Architecture decisions (owner: Principal Engineer)

| ID | Decision |
|---|---|
| AD1 | `game-core` is a pure reducer: `Game::new(cfg, seed)`, `apply(seat, Action) -> Result<Vec<Event>, GameError>`, `legal_actions(seat)`, `view(seat) -> PlayerView`, `safe_action(seat)`. No I/O, no clock, no `thread_rng`. |
| AD2 | `PlayerView` contains only the seat's own hand; others' hands are counts. `Game` is never sent to clients. Bots only see a `PlayerView`. |
| AD3 | Server: one tokio task (actor) per room owning `Game`, seats, connections and the decision timer. The global map holds only `room_id → Sender`. |
| AD4 | Wire types generated from Rust with `ts-rs` into `frontend/src/types/generated/`; CI fails on drift. |
| AD5 | Per-round 32-byte seed from `OsRng`; engine shuffles with `ChaCha20Rng`; bots use their own seeded stream. Same seed + actions = same game. |
| AD6 | Offline: `game-core` compiled to WASM behind a `GameTransport` interface (M5, out of current scope). |

## Open questions

| ID | Owner | Question | Needed by |
|---|---|---|---|
| Q4 | PM | Mini and Micro lengths (10 / 5 rounds are placeholders) | R2 |
| Q5 | user | Final brand name | R1 |
| Q7 | user | Silver/Gold subscription entitlements | R2 |
| Q8 | PE | 4-player rating model | R1 |

## Log of decisions made during the build

<!-- Append: | ID | date | owner | decision | rationale | -->
| ID | Date | Owner | Decision | Rationale |
|---|---|---|---|---|
| AD7 | 2026-12-09 | PE | CI (`.github/workflows/ci.yml`): Rust job on ubuntu with `postgres:15` + `redis:7`, `SQLX_OFFLINE=true`, clippy/test `--workspace --exclude tauri-app`; `cargo fmt --check` non-blocking until a first format pass. Frontend job: `npm ci`, lint, vitest, `tsc --noEmit`. Frontend gets an `.eslintrc.cjs` (TS recommended + react-hooks, `no-explicit-any` as error, `components/ui` ignored). | Tauri needs webkit + built dist; no local rustfmt; `npm run lint` had no config. |
| AD8 | 2026-12-09 | PE | Join links are `/join/:roomId` (room UUID) and use `POST /api/rooms/:id/join`. `InviteSheet` and `InviteTable` both build that link; the invite code stays for manual entry. | Matches the route in `App.tsx` and the in-game invite table; one link format. |
| AD9 | 2026-12-09 | PE | Server integration tests get DB/Redis URLs from process env, then `server/.env` (via `dotenvy`), then a fallback constant, through `helpers::{test_database_url, test_redis_url, test_pool}`; `test_pool()` runs `sqlx::migrate!("./migrations")`. The `.sqlx` offline cache is committed and regenerated with `cargo sqlx prepare --workspace` after any query change. | Hard-coded credentials broke tests; CI must build without a DB. |
| AD10 | 2026-12-09 | PE | Duplicate components: keep the implementations that are actually imported (top-level game components with test ids; `screens/{NoRooms,Searching}Screen` on `authStore`) and move them into `components/game/` and `components/rooms/`, deleting the unused copies. | The plan's default would have deleted the live code; the locations still follow the plan. |
| AD11 | 2026-12-09 | PE | M1 migration: the old engine moves unchanged to `game_core::legacy::{bid,game,scoring,ai,error}`; server and tauri change only `use` paths; old tests become `legacy_*_tests.rs`. The new API lives at the crate root. M3 deletes `legacy`. | Workspace stays green while the server keeps the old API until M3; no dual-maintenance of logic. |
| AD12 | 2026-12-09 | PE | `Game` API (refines AD1): `new(cfg, seed)` deals round 1; `start_round(seed)` / `start_round_with_deal(hands)` only from `RoundOver` and return `Result`; `with_deal(cfg, hands)` for tests/replays; `safe_action(seat) -> Option<Action>` (play tie-break: lowest rank, then ♣<♦<♥<♠); `apply` validates fully before mutating, so an `Err` leaves state unchanged; `Event`s contain only public information. | Deterministic, replayable, testable with constructed deals; server can broadcast events. |
| AD13 | 2026-12-09 | PE | Wire shape of game-core types: `Action`, `Event`, `Phase` are `#[serde(tag="type", content="payload")]` with struct variants; `Seat` serialises as a number 0–3; `Trump` = `NoTrump|Spades|Hearts|Diamonds|Clubs` (Ord = call strength); per-seat collections are `Vec` indexed by seat; no tuples, maps or 64-bit ints. | Matches the existing `WsMessage` envelope and is ts-rs friendly (AD4). |
| AD14 | 2026-12-09 | PE | Super Call is carried by `Action::Estimate { num, super_trump: Option<Trump> }`; `Some` is legal only in rounds 14–18 with `num >= 8` and a trump different from the preset. | One estimation action for both round types; illegal combinations rejected by the engine. |
| AD15 | 2026-12-09 | PE | Deal = `ChaCha20Rng::from_seed(seed)` + `Deck::shuffle` + sort; `rand 0.8` and `rand_chacha 0.3` pinned and a snapshot test fixes the deal for one seed. Proptest case count comes from `PROPTEST_CASES` (default 256 locally, 10,000 in CI). | Replay (M4) breaks silently if the shuffle changes; fast local loop, thorough CI. |
| D15 | 2026-12-09 | PM | Color rounds (14–18): the D10 caller scores Caller ±10 and any other seat whose estimate equals the caller's number scores With ±10, exactly as in rounds 1–13, **except** when the highest estimate is 0: then there is no Caller and no With (the tie-break seat only leads, per D10) and no ±10 applies; 0-estimators score as plain estimators (D9). The last-estimator Risk (D6) still applies, including at total 0 (level 3). Acceptance A (R14 No Trump, opener seat 1, estimates s1=5 s2=5 s3=2 s0=2, total 14 Over, tricks s1=5 s2=4 s3=2 s0=2, ×1): s1 +25 (10+5, Caller +10, not sole winner), s2 −21 (−1, With −10, sole loser −10), s3 +12, s0 +12. Acceptance B (R15 ♠ preset, opener seat 1, all estimate 0, total 0 Under, last estimator s0 Risk level 3, tricks s1=0 s2=5 s3=4 s0=4): s1 +20 (10+0, sole winner +10), s2 −5, s3 −4, s0 −34 (−4, Risk −30); no Caller/With bonus anywhere. | A "With" at 0 would pay +10 for the easiest outcome and a "Caller" with no commitment is meaningless; with a real number (≥1) the rounds 1–13 rule is simplest to explain. Differs from the PE default only in the all-zero case. |
| D16 | 2026-12-09 | PM | A void round (D3) consumes one of the 18 rounds; there are never extra rounds. The game ends after round 18 whether or not earlier rounds were void. Next opener follows D5; the multiplier follows D11. Acceptance: round 5 void (no play, all scores 0), round 6 has multiplier ×2 and `round` = 6, game still ends after round 18. Round 6 (×2) caller s1 estimates 4, others 3, 3, 2 (total 12 Under), tricks 4, 3, 3, 3: caller 2×(10+4+10) = +48, the two 3-estimators 2×(10+3) = +26 each, the 2-estimator 2×(−1−10 sole loser) = −22; round 7 returns to ×1. | Fixed length is the simplest promise to players and matches D11 (a multiplier armed at round 18 is lost). |
| D17 | 2026-12-09 | PM | Once two Dash Calls have been made in a round, the Dash phase ends at once: remaining seats are skipped (treated as Continue) and no `DashDecision` is requested from them; a late `DashDecision{dash:true}` is rejected as illegal. Acceptance: opener s1 Dash, s2 Dash, then phase = Auction turn s3 (s3, s0 never get a Dash turn; `DashDecision` from s3 → Err). Continue: s3 calls 6♠, s0 passes then estimates 5 (total 11 Under), tricks s1=0 s2=1 s3=7 s0=5: s1 +33, s2 −33, s3 −21 (−1, Caller −10, sole loser −10), s0 +35 (10+5, sole winner +10, Risk level 1 +10: last estimator, |11−13| = 2) (corrected: D6 Risk applies); s0 is not With (5 ≠ 6). | No pointless prompt and no UI for an impossible choice; avoids a stalling opportunity from seats that can only Continue. |
| D18 | 2026-12-09 | PM | Confirms literal D12: with exactly two non-Dash players where one made and one missed, the made one gets sole-winner +10 and the missed one sole-loser −10, both applied, on top of Caller/With ±10 where they apply. (Same for 3 or 4 non-Dash players when exactly one made or exactly one missed.) Acceptance (rounds 1–13, ×1): s0 and s3 Dash, s1 calls 5♠ and estimates 5, s2 estimates 3 (total of estimates 8 Under); tricks s0=0 s1=5 s2=4 s3=4: s1 +35 (10+5, Caller +10, sole winner +10), s2 −31 (−1, sole loser −10, Risk level 2 −20: last estimator, |8−13| = 5, floor(5/2) = 2) (corrected: D6 Risk applies), s0 +33, s3 −33. | Keeps D12 a single mechanical rule with no special case for two players; every rule counts only non-Dash seats. |
| AD16 | 2026-12-09 | PE | The client never sends placeholder OAuth tokens. Sign-in uses the redirect flow (`buildGoogleAuthUrl`/`buildAppleAuthUrl` → `OAuthCallback`). Linking a provider from the Profile screen is disabled ("Coming soon") until a real link flow exists (redirect + callback, server-verified id token, M5); unlinking stays enabled. | `'mock-id-token'` reached the OAuth login and `/auth/link-provider` endpoints; a disabled button is the smallest correct fix. |
| AD17 | 2026-12-09 | PE | M0 quarantine approved for `ws_create_game_tests.rs::{ws_player_joined_room_broadcast_to_existing_players, ws_room_starting_broadcast_on_fourth_player_connect}` with `#[ignore = "TODO(M3): …"]`. M3's room actor (AD3) must ship equivalent tests: a newly seated player is broadcast with its real seat index, and the start broadcast fires when the 4th seat fills (REST join and WS identity must be the same user; the old tests quick-join with a random `user_id`). | The old room/WS join flow is replaced in M3; the tests are partly self-inconsistent, so fixing the old code is wasted work. |
| AD18 | 2026-12-09 | PE | Engine bookkeeping conventions (M1 review): (a) seats skipped by the D17 Dash cap get state `dash = Some(false)` but **no** `DashDecided` event — events record decisions, not defaults; clients learn the skip from the phase change and `SeatInfo.dash`. (b) Round-end bookkeeping (armed multiplier, next opener) is written at the moment the round ends — void in `advance_auction`, scored in T5 — through one shared helper, never deferred to `start_round`. (c) `EstimationDone.caller` / `PlayerView.caller` is the seat that leads (D10); under D15's all-zero case it has role `Estimator`, not `Caller`. (d) `ScoringInput.estimates` holds 0 for dashers; Sa'aydeh zeroes every component incl. Dash (D7). | Keeps the event log a pure record of player decisions and makes replay/round transitions single-sourced. |
| D19 | 2026-12-09 | PM | D17 and D18 acceptance examples corrected to include the automatic D6 Risk (D17 s0 = +35, D18 s2 = −31). No rule changed; supersedes the original example numbers. | Examples omitted D6; caught by golden tests, confirmed by PM. |
| AD19 | 2026-12-09 | PE | Bot API: `game_core::ai::decide(view: &PlayerView, rng: &mut ChaCha20Rng) -> Option<Action>` (refines plan's `-> Action`): `None` iff `view.legal_actions` is empty, otherwise always an element of it (`debug_assert!` on the strategy's choice, first legal action as release fallback). Bots see only `PlayerView`; each bot seat has its own ChaCha20 stream seeded by the room. Single Expert level. | No panics in production paths; illegal strategy choices still fail loudly in tests; AD2 hidden-info guarantee holds for bots. |
| AD20 | 2026-12-09 | PE | Wire protocol (`server/src/ws/protocol.rs`): `ClientMsg { Act{action}, Phrase{phrase}, Leave, Ping }`, `ServerMsg { RoomState, View(ViewMsg{view, events}), Error{code,message}, Phrase{seat,phrase} }`. View and events travel together in one message per change (supersedes separate View/Events in the plan). Lobby changes are full `RoomState` snapshots; `PlayerJoined/PlayerLeft/RoomStarting/ReadyForNextRound` and free-text chat are removed. `ts-rs 10.1` derives sit behind game-core feature `ts`; output in `frontend/src/types/generated/`; `server/tests/ts_drift.rs` fails on drift, `UPDATE_TS=1` regenerates. | One atomic update per change avoids client tearing; snapshots are idempotent and reconnect-safe; game-core stays dependency-light for WASM (AD6). |
| AD21 | 2026-12-09 | PE | Room actor shape (refines AD3): registry `Arc<RwLock<HashMap<Uuid, RoomHandle>>>`, `RoomHandle { tx: mpsc::Sender<RoomCmd>, summary: watch::Receiver<RoomSummary> }`; all mutation goes through `RoomCmd`. Seats are reserved only via REST (`Join`); WS `Connect` attaches to a reserved seat or gets `NOT_IN_ROOM`. One timer per actor (`tokio::time`), durations from `RoomTimings` in `AppState`; seeds from `SeedSource` (`Os` in prod per AD5, `Fixed` in tests). Finished games go to a recorder task over a channel. Until M4, an in-game disconnect hands the seat to the bot controller and reconnect restores it. The initial state after `Game::new` is sent as views (no `RoundStarted` exists for round 1). | REST listing needs metadata without locking actors; single identity path fixes AD17; paused-clock tests; DB I/O never blocks the game loop. |
| AD22 | 2026-12-09 | PE | Room REST endpoints authenticate with `AuthUser`; body `user_id`/`username` are ignored, username comes from the DB. Quick Join requires `users.beta_access = true` (migration 0008), else 403 `BETA_ONLY`, and only matches public Waiting rooms whose seated humans all have beta access. | REST and WS identity must be the same user (AD17); closed beta for matchmaking per plan. |
| AD23 | 2026-12-09 | PE | Game persistence: migration 0009 adds `games.room_id UUID UNIQUE` and `games.seats JSONB`. `db::games::record_finished_game` runs in one transaction: insert with `ON CONFLICT (room_id) DO NOTHING`; only when inserted, award XP (`max(10, 50 + score/10)`, humans only) and bump `games_played`/`games_won`. | "Saved and XP awarded exactly once" enforced by the database, not by actor bookkeeping. |
| AD24 | 2026-12-09 | PE | M3→M5 client stance: frontend keeps its hand-written types, stores and game screens unchanged (compiling, tests green); only `src/types/generated/` is added; the online game screen is non-functional against the new server until M5. Tauri drops its game commands and `game-core` dependency (webview only, `TODO(M5)` for WASM offline per AD6). `game_core::legacy` and its tests are deleted in M3-T5. | Least work: an adapter to the legacy `GameState` shape would be thrown away in M5; nothing has shipped. |
| D20 | 2026-12-09 | PM | Bot confirm/raise: 20% chance to raise by 1, only when its hand supports the higher number (trick_potential >= n+1); otherwise Confirm. Supersedes the old unconditional 20%. | Bots should not raise into a sure loss; still adds variety. |
| D21 | 2026-12-09 | PM | Bot Dash: dash iff no Ace, no King and no suit longer than 4. The old "never dash if someone bid 8+" is dropped (Dash precedes the auction). | Rule must use only information available at Dash time. |
| D22 | 2026-12-09 | PM | Preset chat phrases are ids, not strings, on the wire; the client owns the text (i18n-ready). R0 set: Hello, Good luck, Well played, Thanks, Oops, Good game. "Hurry up" is removed (`PhraseId::Hurry` becomes `GoodGame`). No free-text chat in R0. Product rule: at most 1 phrase per seat per 3 s (server drops extras silently). | A nag phrase invites toxicity in a moderated beta; ids keep localisation open. |
| D23 | 2026-12-09 | PM | Beta gate applies to Quick Join only (AD22): it matches only rooms whose humans all have beta access. Creating rooms and joining by code or link stay open to any signed-in user. | Gate matchmaking, not friends playing together; keeps the pool clean. |
| D24 | 2026-12-09 | PM | XP per finished game = max(10, 50 + score/10) (integer division toward zero), humans only, including bot-filled tables; a disconnected or dropped human keeps XP (D13). Floor stays 10 so a bad game never feels punished. Only games that reach round 18 count; abandoned rooms award nothing. XP is separate from rating, so D14 is unaffected. | XP is a participation reward; rating (R1) is the competitive measure. |
| D25 | 2026-12-09 | PM | Pause before the next round is 5 s after both scored and void rounds; the scoreboard/"Round void" notice stays visible throughout. | One timing to explain; void rounds still need reading time. |
| AD25 | 2026-12-09 | PE | Property-test budget (refines AD15, AD7): `tests/props.rs` uses `ProptestConfig` with `cases = PROPTEST_CASES` if set, else `LOCAL_CASES = 16` (~5 s in debug), so plain `cargo test` stays fast locally and in CI. CI adds a separate step `cargo test -p game-core --release --test props` with `PROPTEST_CASES=2000`; the nightly workflow runs 10,000 the same way. Both release runs set `CARGO_PROFILE_RELEASE_DEBUG_ASSERTIONS=true` and `CARGO_PROFILE_RELEASE_OVERFLOW_CHECKS=true` so optimisation does not hide `debug_assert!`/overflow panics. Locally, never `--release` (disk); run more cases with `PROPTEST_CASES=N cargo test -p game-core --test props` when touching the engine. | Full random games cost ~0.3 s/case in debug (256 = 80 s, 10k ≈ 45 min); release is an order of magnitude faster without losing the panic checks. |
| AD26 | 2026-12-09 | PE | Bot hand evaluation gets a long-trump term (refines M2 strategy; spec in `docs/milestones/M2.md` "T2 follow-up"). With a trump suit of `n` cards: trump tricks = `min(honours + length + ruffs, n)` where honours = the existing A/K rule on the trump suit, `length = n − 4` if `n >= 5` and the hand holds the trump A or K (else 0), `ruffs = min(voids, n)`. Side suits and No Trump are unchanged. The Super Call condition (`p* >= 8 && p* >= preset_p + 2`) stays. | The ported evaluator capped every hand at ~8 (A+K in four suits), so 8+ calls and Super Calls never happened; long strong trumps are exactly the hands that should make them. Capping at `n` stops ruffs and length double-counting trumps. |
| AD27 | 2026-12-10 | PE | Seat control (supersedes AD21's "in-game disconnect hands the seat to the bot until M4"): actor-private `Controller { Human, Away { since }, Bot }`. Disconnect (incl. heartbeat drop) → Away; Away for 60 s → Bot (eager timer); explicit Leave → Bot at once; Connect → Human, input accepted immediately but the already scheduled turn keeps its kind ("Human at the next decision"); an idle connected Human only ever gets `safe_action` at its deadline. One turn timer `Turn(Deadline\|Safe\|Bot)` chosen at scheduling time (Human = `turn_seconds`, Away/Bot = bot pace) plus derived Takeover wakes; first decision of a round adds `deal_preview` (10 s), a decision after `TrickWon` adds `after_trick`. Turn length from `turn_seconds` ∈ {5,10,15,30} (else 10 s; REST rejects others). | D13 semantics with one timer slot; deterministic under paused tokio time; no timer runs while the UI is still animating. |
| AD28 | 2026-12-10 | PE | `deadline_ms: Option<u32>` lives on `ViewMsg`, not `PlayerView` (engine stays clock-free, AD1): ms from send time until the pending human deadline fires, `None` for bot/Away turns and between rounds; public, identical for all seats; every `ViewMsg` (incl. on Connect) is built by one helper. | Relative time needs no clock sync; engine purity kept. |
| AD29 | 2026-12-10 | PE | Action log: Redis stream `room:{id}:log`, one field `e` = JSON `LogEntry { Start{v,cfg,seed,turn_seconds} \| Round{round,seed} \| Act{seat,action,by: Human\|Safe\|Bot} }`, only successful actions, written before the broadcast via a single writer task (`XADD` + `EXPIRE 86400` pipelined; failures logged, never fatal). `room::log::replay(&[LogEntry]) -> Result<Game, ReplayError>`; `Game` equality is the state hash. Bot RNG not logged. Server-only (contains seeds = all hands). Restore is R1. | Smallest log that reproduces the game exactly (AD5, AD15); game loop never waits on Redis. |
| AD30 | 2026-12-10 | PE | Heartbeat: server sends WS Ping frames every `RoomTimings.heartbeat` (15 s); any inbound frame (Pong, Text incl. `ClientMsg::Ping`, Binary) counts as alive; two consecutive silent intervals → close + `Disconnect` (→ Away, AD27). Pure `ws::heartbeat::Liveness` state machine, unit-tested; one real-time integration test at 100 ms. | Browsers answer pings natively, so no client change; the counting logic is testable without a clock. |
| AD31 | 2026-12-10 | PE | Account purge: migration 0010 `users.purged_at`; `jobs::purge::purge_deleted_accounts(pool, now)` (one transaction, set-based) anonymises users with `deleted_at < now − 30 days AND purged_at IS NULL` (username `deleted_<hex id>`, email `<id>@deleted.invalid`, password `!`, nickname/avatar/device token cleared), deletes OAuth links and refresh tokens, rewrites their `games.seats` username to "Deleted player"; keeps ids, stats and game rows. `spawn_purge_job` runs 60 s after boot then daily. | Idempotent via `purged_at`; `now` as a parameter makes the DB test clock-free. |
| D26 | 2026-12-10 | PM | An Away (disconnected) seat's turn gets its D13 safe action at bot pace (900 ms), not after the full turn timer; after 60 s Away it becomes the Expert bot (D13). If the player reconnects, input is accepted at once and they play from the next decision. | The table must not wait a full turn per decision for an absent player; the 60 s window and safe-only action limit the cost of a blip and cannot be exploited by stalling. |
| D27 | 2026-12-10 | PM | Explicit Leave mid-game hands the seat to the Expert bot at once; the player keeps the result (D14). XP (D24) is kept but a player who explicitly Leaves before round 18 gets the 10 XP floor only, never the score-based amount. Rejoining a left seat is not allowed in R0. | Result kept as agreed, but full XP for walking away early would be farmable; the floor removes the incentive without punishing anyone. Dropped/Away players are unaffected (D13, D24). |
| D28 | 2026-12-10 | PM | One turn length (room `turn_seconds`) applies to every decision type. The first decision of each round gets the 10 s deal preview added before the timer starts; the leader after a trick gets the 2 s sweep added. No timer runs while the UI is still showing cards. | Simplest rule to explain; fair to slow animations. |
| D29 | 2026-12-10 | PM | Account purge wipes username, email, password, nickname, avatar, device token, OAuth links and refresh tokens; XP, stats and game rows stay, and past games show "Deleted player". Leaderboards, friend/search lists and any public profile lookup must exclude purged users (and users with `deleted_at` set). | Nothing identifying remains, so the retained row is anonymous; stats keep other players' game history intact. |
| AD32 | 2026-12-10 | PE | Invite codes exist only for private rooms; public rooms have `invite_code: null` (REST, `RoomSummary`, `RoomStateMsg`). Supersedes CLAUDE.md "always generated". Public rooms are reached by Quick Join or the `/join/:roomId` link (AD8). Heartbeat interval comes from `AppState.timings.heartbeat` read directly in `ws_handler`; the interim `HeartbeatConfig` axum `Extension` (M4-T3) is removed in M4-T1. | A code nobody can use is dead state; the frontend already hides invite UI on `null`. One source of truth for timings. |
| AD33 | 2026-12-10 | PE | Turn pacing (refines AD27, D28 for non-human seats): every decision has a UI pause `p` = `deal_preview` (first decision of a round) + `after_trick` (decision after a `TrickWon`). Human seat: deadline at `p + turn_seconds`. Bot or Away seat: acts at `max(p, bot_move)` — 900 ms normally, 2 s after a trick, 10 s after a deal (as the M3 plan's "900 ms (2 s after a trick)"), never `bot_move + p`. Explicit Leave (D27) converts the leaver's pending turn to a Bot turn at once: a running human deadline is cut to `max(now + bot_move, end of p)` and views are re-sent so clients drop the stale `deadline_ms`. Disconnect does not shorten a running deadline (a quick refresh can still act; D26 bot pace applies from the next decision). A seated human not connected when the game starts is `Away` (D13), not `Bot`. | Bots wait for the animation, not animation plus thinking time; a leaver never holds the table for up to 30 s; Leave is final so nothing is lost by cutting the clock. |
