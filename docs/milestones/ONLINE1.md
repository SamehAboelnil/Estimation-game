# ONLINE1 — Local/LAN online test environment with human-like bots

Base: `a3d5070` (M0–M6 + QA1). Decisions: AD46 (stack), AD47 (simbots). Scope is a **local/LAN**
test environment for the R0 human-game sessions (`docs/pe-feedback.md`): Redis 7, real accounts,
real WebSockets, normal room timings. Public deployment (fly.io, Cloudflare) is out of scope.

**No change to `game-core`, `game-wasm`, the room actor, the wire types or rules.** Allowed code
changes: new `scripts/online/*`, the `soak` crate (new modules + a second binary), one line in
`frontend/vite.config.ts` and `frontend/playwright.config.ts` (proxy target), `.gitignore`, docs.

Gates after every Rust task: `cargo test -p soak`, `cargo clippy --workspace --all-targets -- -D warnings`.
After T1 also `cd frontend && npx vitest run && npx tsc --noEmit && npm run lint`.

Order: T1 → T2 → T3 → T4 → T5. T5 needs the user only for the browser game (scenario c).

## Environment facts (binding)

- Docker is not on PATH: `"/c/Program Files/Docker/Docker/resources/bin/docker.exe"`.
- Leave alone: Redis 3.0 service on 6379, a vite on :5173 and `target/debug/server.exe` on :8080
  that we did not start (PID verified at brief time). Never kill a process the scripts did not start.
- Our ports: Redis 7 on `127.0.0.1:6380`, server **8090** (normal) and **8091** (fast, e2e/quick
  runs), vite **5180**. Never print or edit any `.env`. Root `.env` is broken; the server must run
  with cwd `server/` so `dotenvy::dotenv()` finds `server/.env`; our values are passed as process env,
  which dotenvy never overrides.
- Running `target/debug/server.exe` is locked by Windows, so `cargo build -p server` fails to link.
  Windows allows **renaming** a running image: see T1 step 2.

---

## T1 — Online stack scripts · ~2–3 h

Files: `scripts/online/{common.sh,up.sh,down.sh,status.sh}`, `.gitignore` (`.online/`),
`frontend/vite.config.ts`, `frontend/playwright.config.ts`.

Git Bash scripts (the runbook says "run from Git Bash"; a bare `bash` in PowerShell may be WSL).
State lives in gitignored `.online/`: `bin/`, `logs/`, `pids/`, `metrics_token`, `results/`.

`up.sh [--fast] [--port N] [--lan [--ip A.B.C.D]] [--no-frontend] [--vite-port N]`
1. Preflight: fail with a clear message if the chosen ports are taken (`netstat -ano`); find docker.
2. Build: `cargo build -p server -p soak` (debug only). If linking fails because
   `target/debug/server.exe` is locked, `mv` it to `server.exe.locked-<epoch>` (also `.pdb` if needed),
   print that it was renamed (the running process is unaffected) and build again. Copy the result to
   `.online/bin/server.exe` and `soak.exe`/`simbots.exe`, and **run the copies** so our stack never
   locks the dev binaries.
3. Redis 7: `docker start thirteen-redis7` or
   `docker run -d --name thirteen-redis7 -p 127.0.0.1:6380:6379 redis:7-alpine`. Health: `redis-cli ping`
   = PONG and `INFO server` `redis_version` major ≥ 7, else abort.
4. Server: cwd `server/`, env `PORT=<port>`, `REDIS_URL=redis://127.0.0.1:6380`,
   `ROOM_TIMINGS=fast` only with `--fast` (else unset = normal), `METRICS_TOKEN=<random 32 hex,
   created once, stored in .online/metrics_token>`, `RUST_BACKTRACE=1`,
   `RUST_LOG=server=info,tower_http=warn`; stdout+stderr → `.online/logs/server-<port>.log`.
   Record the **Windows** PID (`cat /proc/$!/winpid`) in `.online/pids/server-<port>`.
   Health: poll `GET /health` = `OK` for ≤ 60 s.
5. Frontend (unless `--no-frontend`): `npm run dev -- --port 5180 --strictPort` (+ `--host 0.0.0.0`
   with `--lan`), env `VITE_SERVER_URL=VITE_API_URL=VITE_PROXY_TARGET=http://<host>:<port>` where
   `<host>` = `127.0.0.1`, or with `--lan` the LAN IPv4 (`--ip`, else first private IPv4 from
   `ipconfig`). Process env beats `frontend/.env.local`. Health: `GET http://127.0.0.1:5180/` = 200.
   PID file `.online/pids/vite-5180`.
6. Print a summary: URLs (local and LAN), log paths, metrics curl line (token read from file, not echoed).

`down.sh [--all|--port N] [--redis]`: for each PID file, check the image path is under `.online/bin`
or is `node.exe` whose command line contains `--port <our vite port>` (`wmic`/PowerShell
`Get-CimInstance Win32_Process`), then `taskkill //PID <pid> //T //F`; delete the PID file. A PID
that does not match is reported and left alone. `--redis` also `docker stop thirteen-redis7`.

`status.sh`: health of each PID file, Redis version, `/health`, vite 200.

Proxy (AD46): `vite.config.ts` uses `const API = process.env.VITE_PROXY_TARGET ?? 'http://localhost:8080'`
for `/auth`, `/api` and `/ws` (ws scheme derived). `playwright.config.ts` passes
`VITE_PROXY_TARGET: SERVER_URL`. Default behaviour unchanged.

Acceptance: `up.sh` then `status.sh` all green; `up.sh --fast --port 8091 --no-frontend` runs beside
it; `down.sh --all --redis` stops only our processes (the :8080 server and :5173 vite still answer).

---

## T2 — Simbots: human-like WS clients (`soak` crate) · ~3 h

Files: `soak/Cargo.toml` (`default-run = "soak"`), `soak/src/lib.rs`, `soak/src/client.rs`
(visibility only + `deadline_ms`), new `soak/src/human.rs` (pure), `soak/src/sim.rs` (network),
`soak/src/bin/simbots.rs`, `soak/src/report.rs` (sim stats).

Reuse, do not fork: `register`, `ws_url`, `open_ws`, `parse_in`, `send_act`, `data_of`,
`check_persistence` become `pub(crate)`; `ViewIn` gains `#[serde(default)] deadline_ms: Option<u32>`.
The existing `soak` binary and its behaviour are unchanged. Decisions always come from
`ai::decide(&view, &mut rng)` (AD19); simbots only change **when** and **whether** they act.

`human.rs` (pure, seeded `ChaCha20Rng`, unit-tested):
```rust
pub struct HumanProfile { pub pace: f64, pub sit_out: f64, pub drop: f64, pub long_drop: f64,
    pub leave: f64, pub phrases: bool }           // defaults below; pace scales think times
pub enum DecisionKind { Dash, Auction, Confirm, Estimate, Play { forced: bool } }
pub fn decision_kind(view: &PlayerView) -> Option<DecisionKind>;   // None = not my turn
#[derive(PartialEq, Eq, Clone)] pub struct DecisionKey { round: u8, phase: String, hand: usize, legal: Vec<Action> }
pub fn decision_key(view: &PlayerView) -> Option<DecisionKey>;
pub enum Timing { ActAt(Duration), SitOut }         // offset from the view's receipt
pub fn plan_decision(p: &HumanProfile, k: DecisionKind, turn: Duration, deadline_ms: Option<u32>,
    rng: &mut ChaCha20Rng) -> Timing;
pub enum Trigger { Seated, TrickLostToOther, MissedDeadline, GameOver }
pub struct PhraseGate { last: Option<Instant> } // impl: fn pick(&mut self, t: Trigger, now: Instant, rng) -> Option<&'static str>
```
- Think time (pace 1.0), uniform-ish with a long tail: Dash 1.5–4 s, Auction 2–6 s, Confirm 1–3 s,
  Estimate 2–6 s, Play 0.8–3 s, forced play (one legal card) 0.4–1.2 s; 10% of decisions ×2 ("thinking").
  Scaled by `pace`. UI pause `p = deadline_ms − turn` (deal preview / trick sweep) is waited first.
  Result clamped to `deadline_ms − 700 ms`. With probability `sit_out` → `SitOut` (no action; the
  server's D13 safe action must fire). `deadline_ms == None` on my turn → `ActAt(think)`.
- Drops (per decision, prob `drop`): close socket, reconnect after 1–8 s; a `long_drop` fraction stays
  away 65–80 s (exercises the 60 s bot takeover, D13/AD27). Leave: per game prob `leave`, at a random
  round 2–17, final (D27). Phrases (if enabled, D22 ids only, gate ≥ 3.5 s client-side): Seated 30%
  Hello/GoodLuck, TrickLostToOther 3% WellPlayed, MissedDeadline 30% Oops, GameOver 50% GoodGame.
- Defaults: `pace 1.0, sit_out 0.03, drop 0.01, long_drop 0.2, leave 0.0, phrases true`.

`sim.rs`: `play_sim_client(...)` = the `play_client` loop plus a `pending: Option<(Instant, DecisionKey, Action)>`
branch (`sleep_until`). On every View: run all existing checks; if `decision_key` differs from the
pending key, replace or cancel the pending action (a deadline-applied safe action or a trick won must
never be answered with a stale action). An `Error` frame right after our send (`NOT_YOUR_TURN`/
`ILLEGAL_ACTION`-class codes, engineer checks the actor's codes) when the deadline had ≤ 1 s left is a
`late_reject` (counted, not a failure); any other `Error` is a failure (`Check::Setup` detail "server error").
Stall limit default: `max(60 s, 2 × (turn + 10 s preview + 5 s next round))`; reset after each rejoin.

Setup modes: `Host` (create private room with `turn_seconds`, print `INVITE <code> ROOM <id>`),
`Code(code)` (`POST /api/rooms/join-by-code`), `Quick` (`POST /api/rooms/quick-join`; needs beta).
Each simbot connects its WS immediately after its seat is reserved (FairnessTracker requires round 1).
`turn_seconds` from the create/join response.

Accounts (AD47): a persistent pool in `.online/simbots.json` (`[{email,password,username}]`, local test
data, gitignored); usernames `sim_<firstname>` (e.g. `sim_layla`, `sim_omar`; 16 names, suffix digit on
collision). Login if present, else register and append. `grant-beta` sets `users.beta_access = true`
through the existing `DATABASE_URL` pool (test tool, not a server endpoint).

CLI `simbots`:
```
simbots run   --games N --sims K(1-4) [--join code|quick] [--parallel P] [--turn-seconds 5|10|15|30]
              [--pace F] [--sit-out P] [--drop P] [--long-drop P] [--leave P] [--no-phrases]
              [--base-url URL] [--metrics-token T] [--stall-ms N] [--game-timeout-s N] [--seed S]
simbots join  --code CODE --count K [behaviour flags]   # fill seats of a room a person created
simbots host  --count K [--turn-seconds N] [behaviour]  # create a private room, print the code, play
simbots grant-beta (--email E | --sims)                 # Quick Join needs beta (D23, AD22)
```
`run` with `--sims K < 4`: remaining seats are filled by the server's bot-fill (60 s normal, 1 s fast).
Default `--base-url http://127.0.0.1:8090`, `--game-timeout-s 5400`. Output: the existing `Summary`
JSON plus `sim: { think_ms_p50, think_ms_p95, sit_outs, late_rejects, drops, long_drops, leaves,
phrases }`. Exit non-zero on any failure, as `soak`.

Tests (`human.rs`, no network): think time inside its band and ≤ `deadline − 700 ms` for every kind
and pace; `p` waited first; `SitOut` frequency ≈ `sit_out` over 10k seeded draws (±1%); same seed →
same plan; `decision_key` changes after a trick is won and a new lead is due; `PhraseGate` never emits
two phrases within 3.5 s and only D22 ids. One `sim.rs` unit test: stale pending action is cancelled
when a view with a different key arrives (factor the decision into a pure `fn on_view(pending, view)`).

Acceptance: against `up.sh --fast --port 8091`: `simbots run --games 3 --sims 4 --pace 0.15
--turn-seconds 5 --base-url http://127.0.0.1:8091` finishes 3/3, 0 failures, `sit_outs > 0`.

---

## T3 — Scenario runner and post-run checks · ~2 h

File: `scripts/online/scenarios.sh <name>`; results → `.online/results/<name>-<ts>.json` + `.log`.
Every scenario: record the server log offset and `/metrics` before, run, then check
(a) simbots exit 0; (b) server log since offset has no `panicked at` and no action-log write error;
(c) `redis-cli --scan --pattern 'room:*:log'` count ≥ rooms started, and `XLEN` of one > 0 (streams
really used, `pe-feedback` item 1); (d) `game_turn_timeouts_total{reason="deadline"}` delta ≥ 1 when
`sit_out > 0`, and `{reason="away"}` delta ≥ 1 when drops happened; (e) metrics check of `soak`.

| Name | Server | Command (essentials) |
|---|---|---|
| `quick-4sims` | 8091 fast | `run --games 10 --sims 4 --parallel 5 --pace 0.15 --turn-seconds 5 --drop 0.02 --leave 0.1` |
| `quick-mix` | 8091 fast | `run --games 10 --sims 2 …` then `--sims 1 …` (same flags) |
| `real-4sims` | 8090 normal | `run --games 1 --sims 4 --join quick --turn-seconds 10` (after `grant-beta --sims`) |
| `real-mix` | 8090 normal | `run --games 1 --sims 2 --turn-seconds 10` and `--sims 1`, in parallel with `real-4sims` |
| `e2e-server` | 8091 fast | `cd frontend && E2E_TRANSPORT=server E2E_SERVER_URL=http://127.0.0.1:8091 npm run e2e` (both specs) |

`real-*` games take ~30–50 min (normal timings); run them in parallel, once. `--join quick` racing
bot-fill is reported as a warning (fewer simbots seated than asked, from `RoomState`), not a failure.

Acceptance: all five scenarios pass; results recorded in T5.

---

## T4 — Runbook `docs/online-testing.md` · ~1 h

For the user, ≤ 150 lines, Git Bash commands only: prerequisites (Docker running, Git Bash); start
(`up.sh`, `up.sh --lan`), stop, status; register in the browser; **play with simbots**: Online New Game →
Private → Start → read the code → `simbots join --code K7X92M --count 2` within 60 s (else the server
bot-fills); or `simbots host --count 3` and join by code; Quick Join with simbots (`grant-beta --email
<you>`); **LAN**: `up.sh --lan`, friends open `http://<ip>:5180`, allow `server.exe`/node in the Windows
firewall prompt on *Private* networks only (scripts never change firewall rules), known limitation:
copy-to-clipboard buttons do nothing on a plain-http LAN address — read the code off the screen;
**Verify deal**: after a scored round open Verify deal on the round-end scoreboard, expect three ✓,
note round number and result; where logs are (`.online/logs`, simbots stdout, `.online/results`);
what to report (template: time, room id, round, what you saw, expected, screenshot, server log lines
around the time); what is *not* a bug (safe action on timeout, 60 s takeover, simbots named `sim_*`).

---

## T5 — Run and record · ~1 h engineer + one user session

Run T3 scenarios; add an "ONLINE1 results" table to `docs/engineering-plan.md` Status (scenario,
finished, stalls, disputes, timeouts deadline/away, drops/long drops, leaves, late rejects, panics,
Redis log keys). Scenario **c** (user, browser): user creates a private room, `simbots join --count 2`,
1 seat server bot; full game at normal timings; user clicks **Verify deal** on at least one round;
record the result (this closes the M6-T2 click-through and `pe-feedback` item 2). If the user is not
available, leave the row "pending user" — do not simulate it.

## Risks

1. Locked `target/debug/server.exe` (handled by rename in T1). Never kill PID on :8080.
2. LAN pages are not a secure context: `navigator.clipboard` is undefined (copy buttons throw, see
   `WaitingRoomScreen.tsx:94`, `InviteTable.tsx:44,51`, `InviteSheet.tsx:37`). Verify deal uses WASM,
   not `crypto.subtle`, so it works. Not fixed in ONLINE1; logged as a QA item.
3. Quick-join vs bot-fill race at fast timings: quick-join only in `real-*`.
4. Normal-timing games are long; `real-*` runs once. Do not loop them.
5. A failure found by a scenario is reported, not fixed inside ONLINE1, unless it is in the harness.

## Review round 1 (2026-12-10): CHANGES (AD50)

Packages share no files; A–D may run in parallel. Then rerun as listed.

- **A** `server/src/ws/handler.rs`, `server/tests/ws_close_tests.rs`: drain in `reject()`; discard
  frames read after the room ended the connection; correct the "game over" comments.
- **B** `soak/src/{sim.rs,bin/simbots.rs}`: socket loss fails the game; late-reject whitelist and
  log; `games` row check when no client saw the end; `rooms` and `games_observed` in the output.
- **C** `scripts/online/{scenarios.sh,scenario-report.mjs}`: add 3 sims + 1 bot to `quick-mix`;
  forced long drops and a takeover check in `real-4sims`; facts per room id.
- **D** `frontend/e2e/game.spec.ts`: server-transport test that reloads the page mid-game.

Rerun on the resulting build: `quick-4sims`, `quick-mix`, `real-4sims`, `e2e-server`.
`real-mix` of 18:58 stands: QA2 changed only refresh/logout, which simbots do not use, and its
action log shows a 60 s takeover and return. Scenario c: pending user (on hold at their request).

## Review round 2 (2026-12-10): APPROVE

A–D match the spec; results are in `docs/engineering-plan.md`. Scenario c stays pending user.
