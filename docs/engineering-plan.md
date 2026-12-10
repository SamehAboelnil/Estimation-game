# Engineering plan — R0 milestones M0–M6

Owner: Principal Engineer. Rules: `docs/decisions.md`. **M0–M6 complete; R0 gate pending the
human-game sessions** (20 moderated human games, user-owned). Briefs: `docs/milestones/M5.md`,
`docs/milestones/M6.md`.

## Status (2026-12-10, branch `feat/r0-m0-m4`)

**M0–M6 complete; R0 gate pending the human-game sessions.** M5 (frontend on the new protocol,
WASM offline, Playwright E2E on both transports) and M6 (commit–reveal + Verify deal, Prometheus
metrics, soak harness; AD38–AD40, AD43) accepted. Open for the R0 gate: the 20 moderated human
games and the brand/trademark decision (Q5, D4), both user-owned.

**M0–M4 accepted.** Done: CI (Postgres 15 + Redis 7, offline sqlx, clippy, tests, 2k release
props; nightly 10k), deduped components, codename brand; rules engine with golden + property
tests (M1); Expert bot, 1,000 legal deterministic games (M2); ts-rs types + drift test, room
actor, REST/WS protocol, game persistence + XP once, beta-gated Quick Join (M3); controllers
Human/Away/Bot, per-decision deadlines with safe actions, `deadline_ms`, 60 s takeover, Leave =
bot at once (AD27, AD33), Redis action log + `replay` (AD29), heartbeat (AD30), account purge
(AD31) (M4).

**Known gaps / deferred:**
- R0 gate (user-owned): 20 moderated human games; brand/trademark (Q5, D4).
- R1: restore a live room from the action log after a server restart (the log is written but
  never read in production); multi-instance rooms (registry is in-process); rating; soak in CI;
  Grafana dashboards.
- `cargo fmt --check` is still non-blocking in CI (no local rustfmt; AD7).
- Action-log writes on a Redis without streams fail per record (logged, non-fatal).

**M6-T5 soak acceptance (2026-12-10, local debug build, `ROOM_TIMINGS=fast`, Redis 3.0):**

| Run | Command | Finished | Stalls | Disputes | p50 / p95 | Notes |
|---|---|---|---|---|---|---|
| Bot-only | `soak --games 100 --clients 1 --parallel 10` | 100/100 | 0 | 0 | 41.5 s / 46.3 s | 1800 commit-reveal audits (18 per game); `/metrics` check clean; no panics in server stderr |
| Mixed | `soak --games 20 --clients 3 --parallel 10 --drop 0.02 --leave-at 9` | 20/20 | 0 | 0 | 38.4 s / 47.5 s | 237 drop-and-rejoin, 20 Leave (client 1, round 9), 720 audits (36 per game, the leaver is not audited); `/metrics` check clean (started/finished deltas, no stuck/abandoned, gauges back to 0); server run with `RUST_BACKTRACE=1`, no "panicked at" |

Fixes found by the soak: (1) the 178-of-180 audit count was harness-side: `localhost` made
tokio-tungstenite try `::1` first (about 2 s refusal on Windows), so the client connected after
round 1 was already played by its Away seat; the harness now uses `127.0.0.1`. Engine/server
emit `DealRevealed` for every round, void included. (2) The Redis action-log writer reopened a
connection after every failed `XADD` (Redis 3.0 has no streams), exhausting Windows ephemeral
ports after ~35 games; it now reconnects only on I/O errors.

**M6 final review (PE, AD43):** the mixed run above used `--clients 3`; the brief's
`--clients 4 --drop 0.02 --leave-at 9` was re-run as a smoke (6 games: 6/6 finished, 0 stalls,
0 disputes, 106 drop-and-rejoin, 324 audits), together with 10 bot-only games (180 audits), both
with the stricter per-round reveal checks of AD43(c). Added tests: rejected-XADD keeps the
connection, wire-level seed secrecy across mid-round reconnects. M6 acceptance met: golden suite
100%, 100 bot-only + 20 mixed games with zero stalls and disputes, `/metrics` series checked,
Verify deal (D36–D38) covered by unit tests with the real WASM audit (three ✓ honest, ✗ tampered)
and by the soak's client-side `audit_deal` on every round; the M6-T2 manual click-through on an
online game is not recorded here and should be done in the first human-game session.

**ONLINE1 results (2026-12-10, AD46, AD47, AD50; real server, accounts, WebSockets and Redis 7):**
"People" are simbots: `ai::decide` moves at human-like pace, not human play.

| Scenario | Seats, timings | Finished | Stalls / disputes | Timeouts deadline / away | Drops (long) | Leaves | Rooms with takeover and return | End seen by a client |
|---|---|---|---|---|---|---|---|---|
| `quick-4sims` | 4 people, fast | 10/10 | 0 / 0 | 316 / 1130 | 134 (32) | 2 | 9 | 9/10 |
| `quick-mix` | 2+2, 1+3 and 3+1 people+bots, fast | 30/30 | 0 / 0 | 462 / 1956 | 200 (28) | 6 | 12 | 24/30 |
| `real-4sims` | 4 people, normal (50 min) | 1/1 | 0 / 0 | 35 / 28 | 18 (7) | 0 | 1 | 1/1 |
| `real-mix` (round 2 build) | 2+2 and 1+3, normal | 2/2 | 0 / 0 | not separable | 10 (1) | 0 | 1 | 2/2 |
| `e2e-server` | browser, fast | 14/14 tests; **only 2 use the real server** (full round 1; reload mid-game), 12 are offline or mocked | n/a | n/a | 1 reload | n/a | n/a | n/a |
| c: the user's own browser game, with Verify deal | 1 person + simbots, normal | **pending user** (on hold at their request) | | | | | | |

In all runs: 0 panics, 0 action-log errors; in round 3 also 0 late rejects and 0 unexpected socket
losses. Games whose end no client saw are checked by server metrics, plus the saved `games` row when
a simbot came back to a closed room. `real-mix` ran in parallel with `real-4sims`, so its server
counters are shared; its takeover was read from the action log.

Open point: round 2 lost 4 sockets (10053) on rejoins to a finished room, round 3 lost none in 24.
Round 3 changed two things at once, the server drain in `reject()` and the simbots' ping burst after
a drop, and no test reproduces the loss on the old `reject()`. So the cause is inferred, not proven.
The harness now fails any such loss; a browser would only need one more retry.

**Local-environment caveats:**
- Local Redis is the Windows 3.0 port (no streams). `action_log_tests` skips locally with a
  `SKIPPED` line and **fails** when env `CI` is set; CI runs `redis:7`. The live server logs an
  error per action-log write locally; games are unaffected.
- The repo-root `.env` has a stale `DATABASE_URL`; the server tests read
  `server/.env` (`tests/helpers.rs`), which must stay present. Do not rely on the root file
  until it is fixed.

## Environment (Windows, Git Bash)

```bash
export PATH="$HOME/.rustup/toolchains/stable-x86_64-pc-windows-msvc/bin:$PATH"   # cargo, clippy (no rustfmt installed)
# sqlx macros compile against the live local Postgres (DATABASE_URL from server/.env). The .sqlx cache is
# complete and CI builds with SQLX_OFFLINE=true. After changing queries, run `cargo sqlx prepare --workspace`
# (sqlx-cli is in ~/.cargo/bin) and commit .sqlx/.
cargo test -p game-core            # fast loop for M1/M2
cargo test --workspace             # full
cargo clippy --workspace --all-targets -- -D warnings
cd frontend && npx vitest run && npx tsc --noEmit
```

- WASM (M5, AD34): no `rustup` here. The wasm32 `rust-std` (must equal rustc 1.94.0) and
  `wasm-bindgen` 0.2.130 are installed by hand (M5 "S0"); `cd frontend && npm run wasm` builds
  `src/wasm/pkg/` (gitignored) and must run before vitest/tsc. Playwright: `npx playwright install chromium`.
- PostgreSQL 17 (service `postgresql-x64-17`) and Redis (service `Redis`) run locally on the
  default ports. Never print `.env` values.
- Disk is tight. Never build `--release`; run `cargo clean -p <crate>` if `target/` passes ~10 GB.
- Do not push to any remote. Work on branch `feat/r0-m0-m4`.

## M0 — Foundations

- CI workflow `.github/workflows/ci.yml`: fmt check, clippy `-D warnings`, `cargo test --workspace`
  (with a Postgres + Redis service), `npm ci`, lint, `vitest run`, `tsc --noEmit`.
- Fix failing `AuthScreen` and `JoinByCodeScreen` suites. Quarantine `ChatPanel` and
  `ProfileScreen` failures with `describe.skip` + a `TODO(M5)` comment naming the cause.
- Delete duplicate components: keep `components/game/*` and `components/rooms/*`; remove
  top-level copies (`DealingScreen`, `EstimationModal`, `WinnerConfirmModal`,
  `CountdownOverlay`, `RoundEndScoreboard`, `GameEndScoreboard`) and `screens/NoRoomsScreen`,
  `screens/SearchingScreen`, after repointing imports.
- Brand: `BRAND` constant holding the neutral codename "Thirteen" until D4/Q5 resolve (product name text only).
  No "Pocket Estimation" strings in `frontend/src`.
- CLAUDE.md: replace contradictory rules/scoring/confirm text with a pointer to
  `docs/decisions.md`; keep stack, layout, coding standards.
- `.sqlx` offline cache regenerated (`cargo sqlx prepare --workspace`) and committed so CI builds without a DB.
- **Acceptance:** Rust + frontend tests green locally;
  `grep -ri pocket frontend/src` empty.

## M1 — Rules engine (critical path)

New `game-core` modules: `phase.rs`, `action.rs`, `auction.rs`, `estimation.rs`,
`round.rs`, `scoring.rs` (rewrite), `view.rs`, `rng.rs`, `game.rs` (rewrite). Keep
`card.rs`, `deck.rs`, `trick.rs`. Add deps `rand_chacha`, `proptest` (dev).

API sketch (AD1):

```rust
pub enum Phase { Dash { turn: Seat }, Auction { turn: Seat }, Confirm { leader: Seat },
                 Estimation { turn: Seat }, Playing { turn: Seat }, RoundOver, GameOver }
pub enum Action { DashDecision(bool), Call { num: u8, trump: Trump }, Pass, Confirm,
                  Raise { num: u8 }, Estimate { num: u8, super_trump: Option<Trump> }, Play(Card) }
pub enum Event { .. Avoid(Seat), TrickWon { .. }, RoundVoid, RoundScored(RoundResult), GameOver(FinalResult) }
impl Game {
    pub fn new(cfg: GameConfig, seed: [u8; 32]) -> Self;
    pub fn start_round(&mut self, seed: [u8; 32]) -> Vec<Event>;
    pub fn apply(&mut self, seat: Seat, a: Action) -> Result<Vec<Event>, GameError>;
    pub fn legal_actions(&self, seat: Seat) -> Vec<Action>;
    pub fn view(&self, seat: Seat) -> PlayerView;
    pub fn safe_action(&self, seat: Seat) -> Action;
}
```

Tasks: every rule in `docs/decisions.md` (D2, D3, D5, D6, D7, D9–D13), Avoid events,
round multiplier, opener rule, `legal_actions`, `view` (redacted), `safe_action`.
Golden suite `game-core/tests/golden_tests.rs`: one scored-round fixture per rule
(Dash Call Over/Under made/missed, zero estimate made/missed, Risk 1–3, void then
Sa'aydeh, two Sa'aydeh in a row, ×4 cap, Super Call beaten by a non-renaming estimate,
ties, all three worked examples). Property tests (`proptest`, 10,000 cases in CI,
fewer locally): random legal games end at round 18; 13 tricks per played round;
estimate total never 13; multiplier ≤ 4; illegal `apply` errors and leaves state
unchanged; determinism. Delete `bid.rs` and the old API once server/tauri callers move
(the server switch happens in M3; until then keep the old API compiling or gate it).
**Acceptance:** golden + property tests pass; clippy clean.

## M2 — Expert bot

`ai.rs`: `pub fn decide(view: &PlayerView, rng: &mut ChaCha20Rng) -> Option<Action>` (AD19), always from
`view.legal_actions`. Port hand evaluation; decisions for Dash Call, auction, Confirm/Raise
(20% raise by 1), estimation (avoid 13, aware of automatic Risk, zero as normal estimate),
Super Call, card play (existing strategy, played cards from the view).
**Acceptance:** 1,000 all-bot games, zero illegal actions; same seed → identical log.

## M3 — Protocol and room actor

- `ts-rs` on `Action`, `PlayerView`, `Event`, `RoundResult`, `FinalResult`, room types →
  `frontend/src/types/generated/`. A test regenerates and fails on diff.
- `ClientMsg { Act(Action), Phrase(PhraseId), Leave, Ping }`,
  `ServerMsg { RoomState, View{view, events}, Error, Phrase }` (AD20). Free-text chat disabled in R0.
- Room actor (AD3) owning `Game`; send each seat its own `view` after every change.
- Bot pacing 900 ms (2 s after a trick). Server advances rounds 5 s after `RoundScored`;
  remove `ReadyForNextRound`.
- `GameOver`: insert into `games`, award XP once in one transaction, room Finished.
- Quick Join matches only users with `users.beta_access = true` (new migration).
- The frontend game screens are rewired in M5. In M3 keep `frontend` compiling and its
  tests green (adapter or leave old screens unused); do not rebuild UI.
**Acceptance:** seat-2 client never receives another seat's card; a bot playing the final
card ends and saves the game; generated-type drift test exists.

## M4 — Timers, takeover, action log

- Per-decision deadline in the actor; on expiry apply `safe_action`. `deadline_ms` in view.
- `SeatController { Human, Away { since }, Bot }`: disconnect → Away (safe actions);
  after 60 s → M2 bot; reconnect → Human at the next decision.
- Append `{config, seeds, actions}` to Redis stream `room:{id}:log` (24 h TTL). Restore is R1.
- Heartbeat: ping every 15 s, drop after 2 misses.
- Account purge job: soft-deleted > 30 days → email, username, OAuth links anonymised.
**Acceptance (fake clock tests):** dropped client → game reaches round 18; idle connected
player only ever gets safe actions; log replay reproduces live state hash; purge works.

## Definition of done (every task)

Tests for every new rule; clippy clean; no game logic outside `game-core`; doc comments
on public Rust items; no `unwrap()` in production paths; generated types updated.

## M5 — Frontend rewire — brief `docs/milestones/M5.md` (AD34–AD37)

- `GameTransport` interface with `WsTransport` and `LocalTransport` (WASM game-core + bots in a Web Worker).
- gameStore holds the latest PlayerView and an event queue for animations; uiPhase is derived from view.phase, never set by hand.
- Buttons enable from view.legal_actions (Call/Pass, Confirm/Raise, Estimate 0–N, legal cards).
- Delete lib/scoring.ts; scoreboards render RoundResult from the server.
- Tauri loads the same WASM build (Tauri game commands already removed in M3, AD24).
- Show Risk level and Over/Under badge from the view; Avoid badge from Avoid events.
- Rules page rendered from one markdown file kept in the repo beside the decision log.
- Preset-phrase picker replaces the free-text chat input in R0 (D22).
- Un-quarantine or rewrite the TODO(M5) tests; real OAuth link flow (AD16) only if small, else defer.
- **Acceptance:** `grep -r "calculateRoundScores\|isValid" frontend/src` returns nothing; the same Playwright flow passes against LocalTransport and a real server.

## M6 — Fairness and soak — brief `docs/milestones/M6.md` (AD38–AD40)

- Commit–reveal: send sha256(seed) with the deal, reveal the seed in RoundScored; a "Verify deal" link that replays the shuffle client-side.
- Soak harness: `cargo run -p soak -- --games 100 --clients 1` (all four seats Expert-driven, AD40) and a mixed run with 1–4 scripted WS clients that drop and rejoin.
- Metrics via tracing + Prometheus: decision latency, timeouts, autopilot seats, games finished vs abandoned.
- **Acceptance:** golden suite at 100%; 100 bot-only games with zero stalls and zero score disputes. The "20 moderated human games" part of the R0 gate needs real people and is the user's to run after M6.
