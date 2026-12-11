# PLAY2: play feedback and avatars

Owner: PE. Rules: D54-D58, D60-D62. Look: `docs/product/avatars-ux.md`. Friends (D59) is another brief.
Three engineers: **A** (Avoid, King/Kouz), **B** (server), **C** (avatars, then waiting room).

| Step | Who | Package | Can start |
|---|---|---|---|
| 1 | A | P1 core: Avoid, standing | now |
| 1 | B | P2.1 wire types (lands alone, first) | now |
| 1 | C | P3.1-P3.2 art, renderer, picker (no wire types needed) | now |
| 2 | A | P1b table marks | after P1, and once the uncommitted `TableShell`/`PlayerAvatar` edits are committed |
| 2 | B | P2.2-P2.4 server rules | after P2.1 |
| 2 | C | P3.3 avatars on screens | after P2.1 |
| 3 | C | P4 waiting room, Invite, Leave | after the Quick Join fix is committed and P2.3 |

Shared rule: `frontend/src/types/generated/` is regenerated, never hand-edited. A commits only `SeatInfo.ts`,
`Standing.ts`, `Event.ts`; B commits the rest. Stage files by name. Generated type changes and the fixtures
that must compile with them go in the same commit. FRIENDS1 S1 (server) is being built in the same tree: PLAY2 needs no migration (0014 stays unused,
friends is 0015), and `.sqlx/` is shared, so run `cargo sqlx prepare` when both compile and stage only your own query files.

## P1. Core (A)
Files: `game-core/src/{round,game,estimation,event,view,scoring,lib}.rs`, `game-core/tests/{play_tests,view_tests,ai_tests}.rs`,
`soak/src/checks.rs` (fixture), `frontend/src/tests/fixtures/views.ts`, `gameSounds.test.tsx`.

**Avoid (D58).** At the end of `finish_estimation`, after `EstimationDone`, all four hands still hold 13 cards. For each
seat in seat order whose hand lacks at least one suit: `rs.avoid[i] = true`, push `Event::Avoid { seat }` (drop `led`).
`do_play` no longer touches avoid. `complete_trick` keeps clearing it. A Dasher counts. A void round never gets here.

**Standing (D61).** `pub enum Standing { King, Kouz }` and `pub fn standings(scores: [i32; 4]) -> [Option<Standing>; 4]` in
`scoring.rs`: all equal gives four `None`; else max = King, min = Kouz. `SeatInfo.standing: Option<Standing>` is
`standings(self.scores())[i]`. No new state: totals change only in `score_round_end`, so void rounds, mid-round and
pre-game follow by themselves. `FinalResult` is unchanged (the final view carries `seats[].standing`).

Effects checked in code:
- Stored logs and replay are safe: the log holds seeds and actions only (`room/log.rs`), no events or views. `LOG_VERSION` stays 1.
- Deal commitment, Verify, SamehTheBot's history: unaffected. Goldens cover `score_round` only: unaffected.
- WASM: rebuilt by `npm run wasm` (runs before dev/build/test); `pkg/` is not committed.
- Bots must **not** use the new information now (no search change; strength numbers stay comparable).

Tests: no clubs in hand: event and flag at play start, flag through trick 1, gone in trick 2; runs out of hearts in trick 4: never;
two void seats give two events; a Dasher with a void; a color round; a void round gives none. View test: an opponent's view has only
the bool (no suit). Standing: zeros, tie for top, tie for bottom, all equal non-zero, all negative, unchanged by a void round.
Replace `avoid_flag_is_set_when_void...` and `play_tests.rs:270-291`. Run `cargo test --workspace` (a soak test may need the fixture).

## P1b. Table marks (A)
Files: `PlayerAvatar.tsx`, `TableShell.tsx`, `PlayingTable.tsx`, `lib/tableHelpers.ts`, `game/{RoundEndScoreboard,GameEndScoreboard}.tsx`,
`config/playText.ts`, their tests. A owns these files for all of PLAY2.
- `PlayerAvatar` (AD41, not rebuilt): new prop `standing?: 'King' | 'Kouz' | null`; score chip 14 px bold at least, width grows with the number, green at >= 0, red with a minus sign below. Nothing else changes.
- The mark sits **bottom-right**, not top-left as in the UX file: PASS, bid and winner badges already use top-left. Accessible names exactly as D61. `title` gives the tooltip; no long-press.
- AVOID: badge is `p.avoid` only. Remove `localAvoid` and `playSound('avoid')` on an illegal tap; keep the shake and the hint text. `useGameSounds` already plays one sound per Avoid event. Two in one batch: start them 0.3 s apart.
- Scoreboards: optional props `standings` and `avatars`, so C's renderer plugs in.
- `TableShell`: `avatarUrl={avatarUrlFor(occupant, seat)}` once P3.1 exists (one line).
Tests: chip for -15 and 120; both marks and their names; illegal tap shows the hint, no badge, no sound; score and marks at 375 px.

## P2. Server (B)
**P2.1 Wire types.** New `server/src/avatar.rs`:
```rust
#[derive(TS, Serialize, Deserialize, Clone, Copy, Debug, PartialEq, Eq)] #[serde(deny_unknown_fields)]
pub struct Avatar { pub face: u8, pub color: u8 }            // 0..=23, 0..=11
pub fn parse(v: &Value) -> Option<Avatar>;                   // strict: ids in range, no other keys
pub fn of(config: &Value, id: Uuid) -> Avatar;               // parse, else face = bytes[0] % 24, color = bytes[1] % 12
```
- `SeatOccupant::Human` gains `avatar: Avatar`. `RoomStateMsg` gains `host: Option<u8>` (seat), `bots_in_ms: Option<u32>` (Waiting only), `start_in_ms: Option<u32>` (time until the host may start; `None` = now).
- Fill them at once (host and times may be `None` until P2.3). `SeatUser` gains `avatar`, set in `seat_user`.
- Same commit: fix frontend places that build a `Human` seat: `GameRouter.provisionalRoom`, `transport/localHost.ts`, `tests/*`, `e2e/*`. GameRouter is also in the Quick Join fix: touch only that line.

**P2.2 Avatar rules.** `PATCH /api/users/:id`: an `avatar_config` that `parse` refuses gives 400 `BAD_AVATAR`, nothing stored.
Replace `patch_user_updates_avatar_config` (it stores a free colour today). Everything read goes through `avatar::of`: `GET /users/:id`,
leaderboard, `UserPayload.avatar`, `BoardRow.avatar`, `ClubPerson.avatar`. No migration: an empty config means the computed
default. The default is never stored, so purge (`{}`) keeps working. Run `cargo sqlx prepare --workspace`.
A seat keeps the avatar it joined with; a takeover keeps it. `list_items` hides `avatar_item`; `purchase` refuses it as not found.
Reserved names: `auth::is_reserved_username(&str)`: lower-case, remove spaces and underscores, refuse `samehthebot` and
`bot` + digits only. Use it in register, `PATCH /auth/profile`, `PATCH /users/:id` (400 `RESERVED_NAME`) and OAuth (fall back to "Player").

**P2.3 Waiting room (D56, D57, D62).** `room/{actor,mod}.rs`, `api/rooms.rs`, `soak/src/{client,sim}.rs`.
- Host = lowest human seat while Waiting or Starting, computed, never stored. `start_now` checks it instead of `cfg.creator`.
- `RoomConfig.quick: bool`, true only from `quick_join`. Then `start_now` before 20 s from room creation gives 409 `TOO_EARLY` (`JoinError::TooEarly`). Other rooms: at once.
  The wait is one function `host_wait(&cfg)`: D62 as written also gives public New Game 20 s; PE and facilitator propose Quick Join only, PM confirms.
- One `fill_at` set at creation: public 60 s (`timings.bot_fill`), private and club 10 min (new `timings.private_cap`; `fast` 10 s, `instant()` 1 h). Joins and leaves never move it; back from Starting to Waiting uses `max(fill_at, now)`.
- At `fill_at` a private room with no connection left empties its seats and closes; otherwise (and always when public) bots fill. `bots_in_ms` is always sent while Waiting.
- The soak and simulator open private rooms and wait for the 60 s fill today: make them call `POST /rooms/:id/start`. Check `scripts/` for the same.
- Four humans still get the 3 s countdown ("at once" in D56). Leave already frees the seat and an empty room already closes.
Tests: host passes on leave and the new host starts; an ex-host gets `NOT_IN_ROOM`; 19 s refused, 20 s accepted; a private room at 0 s, not filled at 60 s, filled at 10 min, closed at 10 min with nobody connected;
`bots_in_ms` falls across joins and after a Starting leave; a lone leave closes the room. Time tests use the paused clock.

**P2.4** Tests for the avatar matrix (avatars.md 6.2, 6.6), stable default, reserved names (`samehthebot`, `Bot 2`, `bot_2` refused; `Botros` accepted).

## P3. Avatars (C)
**P3.1 Renderer** `lib/avatars.ts`, new `lib/avatarArt.ts`: `avatarUrl(a: Avatar)`, `botAvatarUrl(seat)`, `SAMEH_AVATAR_URL`,
`avatarUrlFor(o: SeatOccupant | undefined, seat)`: data-URI SVGs, cached. 24 curated faces from layers, 12 colours. Own art, no copied assets.
The robot shape alone marks a bot: **no frame change and no BOT chip** (replaces that part of D55 and avatars.md 4).
**P3.2 Picker** `components/profile/AvatarSheet.tsx` (bottom sheet, 24 faces, 12 colours, preview, Save, Shuffle),
`config/avatarText.ts`, `ProfileScreen.tsx`. Guest choice: `localStorage` key `guest_avatar`, opened from the offline start. Remove the avatar step from
`AuthScreen` sign-up (stock photos). Home and Profile stop showing the Google photo (U6 default).
**P3.3 Screens** `HomeScreen` (leaderboard, own picture), `clubs/{ClubScreen,MembersSheet}`, `weekly/WeeklyScreen`, `localHost.ts` (guest
avatar), API types. Not `TableShell` or scoreboards (A wires those).
Tests: 24 faces give 24 different SVGs; the same id gives the same picture; three bots and SamehTheBot all differ; Save sends only `{face,color}`; a failed
Save keeps the sheet open; a guest choice survives a reload. Look at 32 px and 375 px before handing over.

## P4. Waiting room, Invite, Leave (C)
Files: `WaitingTable`, `InviteTable`, `InviteSheet`, `StartNowButton`, `OnlineLeave`, `GameRouter`, `store/roomStore.ts`, `clubs/MembersSheet`, `config/{inviteText,startText}.ts`,
new `components/InviteButton.tsx`.
- **One screen.** `WaitingTable` takes the code row and the Invite button; delete `InviteTable`, `InviteSheet`, and `showInvite`/`isHost` in GameRouter.
- **Host from the server:** show Start when `room.host === mySeat`. Delete `canStart`, `isHost` and `STARTER_ROOM_KEY`. Disabled with "in 14s" while `start_in_ms` runs. Empty seats say "Waiting..."; "Bots join in 0:42" from `bots_in_ms` when it is at most 60 s, else "Waiting for friends (2 of 4)" (replaces the fake 60 s timer).
- **InviteButton({ message, url })**, the only share code in the app (D60); links come from `publicUrl()` in `config/server.ts` (MOBILE1 P1, done); FRIENDS1 F3 reuses it: `navigator.share` if present; else a menu WhatsApp, Email, Copy link (`lib/clipboard.ts`). A cancelled share shows nothing. Waiting room and club page. Hidden where sharing a link cannot work (a club table keeps none).
- **Leave (D57):** while the room is absent, Waiting or Starting, Leave acts at once and browser/Android Back does the same. **A running game still asks**, because the bot then keeps the seat for good (D27). Back during a running game (D62) is MOBILE1 P3: start that after P4.
Tests: host change shows Start to the next player; share, menu, cancel; lobby Leave has no dialog, game Leave has; Back in the lobby frees the seat.
Update `waiting.spec.ts` and `leave.spec.ts`.

## Dropped for now
Frames, packs, BOT chip, 8 bot designs (seats give at most four names: draw 4 plus SamehTheBot), long-press tooltips, "Throw away your changes?", avatars in club
history and club table lists, avatar change during a running game.

## Open, with defaults
- D56/D62 20 s wait: PE view is Quick Join only; New Game and club hosts start at once. Needs the PM to amend D62.

## Accept (each package)
`cargo test --workspace`; `cargo clippy --workspace --all-targets -- -D warnings`; `cd frontend && npx vitest run && npx tsc --noEmit && npm run lint`; P4 also `npx playwright test waiting leave`.
