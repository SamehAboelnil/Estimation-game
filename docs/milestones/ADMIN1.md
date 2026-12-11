# ADMIN1: staff admin portal (build plan)

Spec: `docs/product/admin.md` (D65, D66). Architecture: AD61. Nothing here is built yet.

## 1. Decision: same repo, separate web app, separate port

- **Pages**: new folder `staff-web/` (React + Vite + Tailwind, own `package.json`, own build). It imports nothing from `frontend/`, and `frontend/` imports nothing from it.
- **API**: module `server/src/staff/` in the game server process, served by a **second listener** on its own port. The public port has no staff route. The same listener serves the built `staff-web` files: one address, no CORS.
- **Database**: the same `server/migrations`. Wire types: the same ts-rs drift test, writing staff types to `staff-web/src/types/generated/`, never to `frontend/`.

| | Separate repo | **Same repo, own folder (chosen)** | Pages inside the game |
|---|---|---|---|
| Kept out of phone apps | Yes | Yes: Tauri packs only `frontend/dist`; a build check proves it | No: staff screens would be in every download |
| Types and tables | Two copies that drift, or a published package | One source, one test, one commit per change | One source |
| Live data for Now and Suspend | Its API must still be in the game server | Direct | Direct |
| Who can read the code | Can be limited to fewer people | Everyone with repo access | Everyone |

**On the owner's suggestion.** The aim (nothing of staff in the phone apps) is right and is met. The second repo is not needed for it: the apps ship one folder, not the repo. It would also move only a few web pages, because the API needs the rooms and presence held in the game server's memory. Hiding code is not the protection; sign-in and the closed port are. Reconsider if outside people get access to the game repo, or staff pages get their own team. The folder can move out then at low cost.

**Not a separate service**: it would need a private API into the game server for live state, which is the same code plus a network hop.

## 2. The wall (enforced by checks)

1. **Every game build fails on a leak.** A small plugin `frontend/vite-plugins/noStaff.ts` covers the web, installable and Tauri builds. It fails if a bundled module's path is under `staff-web/`, or if any built file contains `/staff-api` or `staff-web` (two fixed strings, no list to maintain). A unit test feeds it a leak and expects failure.
2. A server test sends staff paths to the public router and expects exactly the answer of an unknown path.
3. CI gains `npm run build` for `frontend` (today CI never builds it) and a `staff-web` job.

The game may hold player-facing text only: "This account is suspended..." and "Report a problem".

## 3. Listener, staff list, sign-in

- **Off by default.** Runs only if `STAFF_PORT` is set. `STAFF_BIND` defaults to `127.0.0.1`. A bad value or a busy port logs an error; the game keeps running. Files come from `STAFF_WEB_DIR` (`tower-http` feature `fs`).
- **Reach it from outside** over a private network only (for example fly's private network or a VPN app on the phone). `fly.toml` must never list `STAFF_PORT`.
- **Staff list**: table `staff(user_id PK, password_hash, added_at)` of account ids (registration does not prove an email, and names change). Changed with `scripts/staff.sh add|password|remove|list <username>`, a wrapper for a small `server/src/bin/staff.rs` (set `default-run = "server"`). It shows username, id and join date, asks first, and writes a log row by "operator". No new build, no restart (a restart ends live games). Only this tool writes to `staff`.
- **Staff password**: separate from the game password, because game passwords have no length rule and a Google-only account has none. `add` and `password` ask for it twice at a hidden prompt (`read -rs`), pass it to the tool on standard input only, refuse under 12 characters, and store a bcrypt hash. It is never an argument, a setting, a log line, or typed into chat. Each person types their own.
- **Sign-in**: `POST /staff-api/login {username, password}` with the staff password. One identical refusal for wrong password, not on the list, suspended or deleted; dummy bcrypt on the miss paths, off the async threads.
- **Session**: random 32 bytes, its SHA-256 kept in server memory, one expiry (8 h), cookie `HttpOnly; SameSite=Strict; Secure` (`STAFF_COOKIE_INSECURE=1` for local http only). Chosen over a signed cookie: no key to guard, and sign-out really ends it. Every request re-reads the `staff` row and account state, so removal or a new staff password ends the session at the next request. Changes need header `X-Staff: 1`. **Game tokens, refresh tokens and OAuth are never accepted.**
- **Guessing**: in-process limit, 5 failures per account and 20 in total per 15 min. Not `ratelimit::check`, which allows when Redis is down.
- Headers: `Cache-Control: no-store`, `X-Frame-Options: DENY`, CSP `default-src 'self'`.

**OAuth hole** (`/auth/oauth` trusts unsigned tokens): a forger who knows a player's Google id gets a *game* session for that account. It cannot open the portal. It still undermines suspension and players' accounts, so A1 closes it.

## 4. Data (one migration per package; next free number after 0015)

- `users.suspended_at TIMESTAMPTZ`. No reason column: the reason lives in the log only.
- `staff_log(id, at, staff_id NULL = operator, action, target_user NULL, target_game NULL, reason)`. No names or emails: names are joined on reading, so "Deleted player" is automatic. Triggers refuse UPDATE, TRUNCATE, and DELETE of rows under 12 months old; the daily purge job deletes older ones. The action and its log row share one transaction.
  The log is protected **against the app and its staff, not the operator**: whoever holds the database password can remove the triggers.
- **Void (1b)**: `games.staff_void_reason`, separate from `void_reason`, which stays the D53 rule flag. View `counted_games` = both NULL. Both ranking readers move to it: `results::club_rows` and `results::weekly_rows`. Points are computed on every read, with no stored totals or cache, so a void or undo shows at once. `db::clubs::history` is not a ranking and keeps its filter (section 8, question 2). The migration moves any `void_reason` other than `'taken over'` across.

## 5. Suspension: one check, every door

`auth::gate(pool, user_id) -> Result<(), AppError>`: one read of `suspended_at`, `deleted_at`. Suspended: 403 `ACCOUNT_SUSPENDED`. Deleted: 401. Database down: refuse.

| Door | Where |
|---|---|
| Sign-in (password, OAuth) | before `issue_tokens`, after the password is proved, so it reveals nothing to a guesser |
| Refresh | before rotation; revoke the chain |
| REST | in the `AuthUser` extractor, so no handler can forget it |
| WebSocket | in `jwt_auth_middleware`, and again after `RoomCmd::Connect` (closes the race with a suspend) |

**Ending a live session**: commit first, then `RoomCmd::Kick { user_id }` to every room, then `Social::forget(user_id)`. Kick: waiting or starting = `leave`; in progress = drop the connection and go Away (D13), **not** `leave`, which would record an early leave. Socket close code 4003; the client treats it as final. `Conn.replaced` becomes a close code (`Arc<AtomicU16>`, 0 = none). Staff deletion uses the same path.

## 6. Packages

**Start only after the uncommitted friends and waiting-room work is committed**: A1-A4 edit the same files. One engineer each, another reviews (D64), in sequence.

### Phase 1a

**A1. Sign-in safety (M, 3-4 h).** `auth/handlers.rs`, new `auth/oauth_verify.rs`, `config.rs`, `state.rs`, `main.rs`.
Verify Google ID tokens (RS256, Google's keys cached 1 h, issuer, audience = `GOOGLE_CLIENT_ID`, expiry; email used only if verified) with the existing `jsonwebtoken` + `reqwest`. No client id, or Apple: refused. No raw-token fallback. `link-provider` verifies too and stores `sub`. Limits via `ratelimit::check`: register 10/h per IP; login 10 per 15 min per email and 60 per IP; numbers from settings so soak and tests can raise them. Client IP = socket address, or the header named by `TRUSTED_IP_HEADER` if set.
*Tests*: unsigned, wrong audience, expired, wrong key all refused; a good one (test key) works; register and login limits. *Accept*: the forged-token test fails on today's code and passes after.

**A2. Suspension (M, 3-4 h).** Section 5. Migration; `auth/mod.rs`, `ws/handler.rs`, `room/{mod,actor}.rs`, `social.rs`; frontend: `config/support.ts` (`SUPPORT_EMAIL` placeholder), the suspended screen, "Report a problem" in Profile.
*Tests*: a JWT issued before the suspension fails on the very next REST call (the gate is one query with `deleted_at`); a suspended refresh is refused **and** its chain is gone from Redis (still refused after a lift); sign-in and WebSocket doors; kick in waiting, starting, in game (Away, then bot at 60 s, `left_early` false); suspend during connect; lift works; unit tests without a database still pass.

**A3. Listener, sign-in, log (M, 4-5 h).** After A2. New `server/src/staff/{mod,session,log}.rs`, `server/src/bin/staff.rs`, `scripts/staff.sh`, `config.rs`, `main.rs`, `.env.example`; migration (`staff`, `staff_log`). `pub fn create_staff_app(state: StaffState) -> Router`; `StaffState { app: AppState, sessions }` (`AppState` unchanged); `pub async fn record(tx, entry) -> sqlx::Result<()>`; `GET /staff-api/log`.
*Tests*: game JWT refused; identical refusals; short staff password refused; removed, or password changed = out at the next request; sign-out; two staff at once; limits; log rows cannot be changed; section 2 point 2; port unset = no listener.

**A4. Now and Users API (M, 3-4 h).** `staff/{now,users}.rs`, `social.rs` (`present_ids(now)`), `room/mod.rs` + `actor.rs` (`RoomSummary` gains `away: Vec<Uuid>`, `quick: bool`).
Now: reuse `social::seating` and presence, ignoring appear-offline; Online = present or connected at a table (so it includes Playing and Waiting). Search by `POST` (no email in URLs). Beta, suspend, lift, delete: a reason of 3-200 characters. Deletion shares one function with `DELETE /auth/account`. Staff targets refused inside the SQL.
*Tests*: spec acceptance 2-8; a test that no response or log holds a password, token, OAuth id, or (outside an opened account) an email; no cards or invite codes in Now.

**A5. The wall, then staff pages (M, 5-6 h).** After A4. First section 2 points 1 and 3 (`noStaff.ts`, `vite.config.ts`, `ci.yml`), then `staff-web/`: Sign-in, Now (refresh 10 s), Users, Staff log. react-query; no router, no component library (disk: 4.7 GB free). Confirm box with the reason field on every action, with the hint about other people's data.
*Tests*: vitest per page; one Playwright test at 375 px on faked API answers: every page fits and its actions can be pressed (D66; staff may use a phone).

### Phase 1b

**B1. Void API (S-M, 2-3 h).** Migration (section 4; `games.kind` written from now on, older non-club, non-Weekly rows show "Game"); `results.rs`, `db/{games,clubs}.rs`, `FinishedGame.quick`, `staff/games.rs`. *Tests*: acceptance 9; both voids at once; voiding twice; undo never clears D53.
**B2. Games pages (S-M, 2-3 h).** `staff-web/` only. Follows B1 at once: a void API with no page is no use.

## 7. Before it goes live

Closed beta (private network): A1-A5 done; every staff member has set a staff password; `staff.sh list` read by the owner; the public port checked from outside. Use on this PC needs no VPN; use from a phone does.
Public launch: also the MOBILE1 items (restrict CORS); real `SUPPORT_EMAIL` (a store release must not ship the placeholder); privacy policy (names staff access to emails and "Appear offline" people), which the owner confirmed is needed before any store listing.

## 8. Risks and questions

- One process: a staff page bug could hurt the game. Kept small; lists capped at 100 rows; no heavy queries.
- A restart signs staff out. Accepted.
- PM-QUESTION 1: acceptance 1 says non-staff see "an unknown page". Default: the public address shows exactly that; the private address shows a sign-in form whose refusal never says why.
- PM-QUESTION 2: today a voided game also leaves the club's game list; the spec says history stays. Default: rank only, list unchanged.
- PM-QUESTION 3: the spec says "No second password"; section 3 needs one. Default: PM amends that line before A3.
