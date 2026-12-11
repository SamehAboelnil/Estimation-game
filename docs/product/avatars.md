# Avatars — product spec (owner: PM, with UX; user-ordered scope, D54/D55)

Look, art style and picker flow: `docs/product/avatars-ux.md` (UX). This file: what exists, rules, tests.
Simple on purpose: pick a face, pick a colour, done.

## 1. What exists today (checked in code)
| Piece | State |
|---|---|
| `users.avatar_config` JSONB (0001) + `PATCH /api/users/:id` | Wired but **unvalidated**: any JSON of any size is accepted and returned on `GET` and the leaderboard. Needs a schema check before anyone can use it. |
| `users.avatar_url` (OAuth) | Shown only to yourself (Home, `ProfileScreen`, photo or first letter). Never sent to others. |
| `lib/avatars.ts` | One grey silhouette `DEFAULT_AVATAR_URL` (data URI). |
| `PlayerAvatar.tsx` (provided, AD41) | Renders any `avatarUrl`; `TableShell`/`InviteTable` pass the grey default for **every seat**: four silhouettes, no names of style. Wired, but nothing real feeds it. |
| `ProfileScreen` | No editor; shows photo/letter. |
| `AvatarShowcase` at `/dev/avatars` | Dev-only gallery of PlayerAvatar states; not a picker. |
| Leaderboard | Own mini `Avatar`: `config.color` circle + 2 letters. Only thing that reads `avatar_config`. |
| Store `avatar_item` rows (0006: "Gold Avatar Frame" 1000 coins, "Diamond Avatar Frame" $1.99) | **Dead**: listed in the Store, nothing applies a frame. Selling them would sell nothing (hide until frames render). |
| Purge (D29, `jobs/purge.rs`) | Already clears `avatar_url` and resets `avatar_config` to `{}`. |
| Waiting room, clubs (members list), weekly board, scoreboards | No avatar (club has an emblem only, clubs.md). Seat info on the wire carries no avatar. |

## 2. What other games do (V = read; A = not verified)
- Chess.com: upload your own picture, with written rules (no gore, no mocking or impersonation, no
  political or religious content) - https://support.chess.com/en/articles/8614549-what-kind-of-avatars-are-allowed (V).
  Lesson: uploads need rules and moderation; we skip uploads.
- World of Card Games: one "Avatar" link top-left, a panel of ready-made pictures, tap one, green tick,
  free and changeable any time, shown from the next game -
  https://worldofcardgames.com/blog/2022/09/how-to-change-your-appearance (V). Lesson: the whole feature is one panel.
- Tarot online (GameDuell): tap your picture on Home, Edit, pick one of 33 presets, gold ring marks the
  choice, tap OK; Facebook users may keep their photo -
  https://gameduell.helpshift.com/hc/en/21-tarot-classique-multijoueur/faq/1467-customize-your-game-choose-your-avatar-your-name-and-your-region (V).
  Lesson: gold ring selection, no free form.
- Tower of Fantasy / Ninja Party (frames): tap your avatar, tabs Avatar/Frame/Background, preview around
  the current avatar before confirming -
  https://nekki.helpshift.com/hc/en/23-ninja-party/faq/477-how-do-i-change-the-avatar-frame-background-of-my-game-profile (V).
  Bingo Bash gives frames for milestones (https://scopely.helpshift.com/hc/en/64-bingo-bash/faq/8096-how-to-change-profile-picture/, V).
  Lesson for later: frames as earned cosmetics.
- UNO Mobile: lets players use a personal avatar (Bitmoji) as profile picture -
  https://thetoyinsider.com/uno-mobile-game-bitmoji-avatars/ (V). Lesson: personal expression sells; out of scope.
- Jawaker, VIP Baloot/Kammelna, Trickster Cards: I found no official avatar documentation (A: Jawaker
  lets you set a picture/frame; Trickster guide has none). Bot portraits in Hearthstone/UNO: not verified.
Ideas copied: preset grid, gold-ring selection, one confirm, preview. No art copied.

## 3. Phase 1 (everything free)
1. **Shape.** An avatar = `{ face: 0-23, color: 0-11 }` (24 human faces, 12 background colours, ids; UX draws them).
   Server stores only this; anything else -> 400 `BAD_AVATAR`; max size trivial. No photo, no text, no upload.
2. **Create.** Nobody starts with a silhouette: at sign-up the server assigns face and colour deterministically
   from the user id (stable, looks varied). No extra sign-up step. OAuth photos are ignored for display.
3. **Customise.** Profile -> tap your avatar -> one sheet: face grid, colour row, live preview, Save. Free,
   unlimited changes. (Frames: Later.)
4. **Guests and offline.** The same picker is available without an account; the choice is stored on the
   device and used at the offline table (your seat) and nowhere else. Signing in uses the account's avatar.
5. **Where it shows (same renderer, 3 sizes):** every seat at the table, waiting room, scoreboards and final
   standings, leaderboard, club members and club tables, weekly board, own Home/Profile.
6. **What others see.** Face + colour only, plus the username. The seat info on the wire gains the avatar
   (human seats only; PE decides the field). A purged or deleted account shows a neutral "Deleted player"
   avatar (D29), never the old face. A club or weekly row of a deleted user is hidden as today.
7. **Renderer.** A pure function builds an SVG data URI from the ids and is passed to `PlayerAvatar`'s existing
   `avatarUrl` (no change to the provided component, AD41). Same function used by leaderboard.
8. **Store.** Hide the two dead `avatar_item` rows from the Store until frames exist (PE: filter or delete seed).

## 4. Bots (D55)
- **SamehTheBot** has one fixed artwork (a distinct robot with a gold ring), the same online, offline, in
  history and on scoreboards, with his name. It is not in the 24 human faces and the server rejects any id outside
  0-23, so a person cannot choose it.
- **Other bots**: 8 distinct robot designs (not grey), fixed per seat label ("Bot 3" always the same one), so a
  table never shows four identical figures. Offline uses the same table.
- **Bots stay recognisable:** bots use a rounded-square frame and a small "BOT" chip; humans are round with no
  chip. Colours and faces of bots may never be mistaken for the human set (UX checks at 32 px).
- Register guard (PE): usernames equal to "SamehTheBot" or "Bot <n>" (case-insensitive, spaces ignored) are
  refused, since SAMEH1 notes a human can register that name today.
- A taken-over seat (D13/D27) keeps the human's name and **their avatar** (the human is still the player).
- `sim_*` test bots (D44) get ordinary human faces assigned from their id but keep their `sim_` name.

## 5. Paid or later (user-owned, not built)
Avatar frames (the seeded Gold 1000 coins and Diamond $1.99), extra face packs, animated avatars, earned frames
(weekly champion, club rank), photo upload (needs moderation and store UGC policy), personal Bitmoji-style
avatars. Default: none of it, all free.

## 6. Acceptance criteria
1. New account: avatar present at once (no silhouette anywhere), same on every device and for every viewer.
2. PATCH `{face:3,color:5}` -> 200 and it shows at the next table; `{face:24}`, `{color:12}`, `{url:"x"}`,
   a 10 KB blob, or unknown keys -> 400 `BAD_AVATAR`, stored value unchanged.
3. Four-human table: four different avatars as chosen; two humans with the same choice are allowed.
4. Table with SamehTheBot: his artwork on every screen listed in 3.5, never changes between games; the other two
   bots differ from each other and from him; offline identical.
5. No human can end up with a bot design (API and UI); a bot design never has a round frame without the chip.
6. Deleted + purged user: neutral avatar in history, absent from leaderboard/clubs/weekly (D29).
7. Guest/offline: pick, close the app, reopen: still chosen; signing in swaps to the account avatar.
8. Check at 375 px and 32 px: faces distinguishable, bot vs human distinguishable by shape and chip, no text clipped.

## 7. Test scenarios (tag: A automated, M manual)
- A: validation matrix in 6.2 (server). A: deterministic default (same id -> same avatar). A: renderer snapshot per id.
- A: seat info contains avatar for humans, bots resolved on client by label; takeover keeps human avatar.
- M: change avatar in tab A while in a game in tab B -> shown next game, current game unchanged.
- M: two tabs and refresh mid-game keep seat avatars; slow network shows the default-assigned avatar, never a blank.
- M: RTL/Arabic username next to avatar does not overlap; 20-char names truncate.
- M: colour contrast of seat name on every background colour; colour-blind check of 12 colours (shape/face carries identity).
- A: register "samehthebot", "Bot 2" -> refused. A: store lists no dead avatar items.

## 8. Out of scope
Photo upload, free-text avatar fields, animated or voice avatars, avatar marketplace, trading, frames (Later),
showing OAuth photos to others, per-club avatars (clubs keep emblems).

## Questions only the user can answer
- U5: Do you want frames sold later (and for coins or money)? Default: no, everything free; the two seeded store rows hidden.
- U6: Should players with a Google/Apple photo be able to use it? Default: no (moderation, privacy).
