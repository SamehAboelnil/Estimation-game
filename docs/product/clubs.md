# Clubs — product spec (owner: PM; user-ordered scope, D47)

Status: proposal for PE planning. Rules of Estimation unchanged. Decisions: D47, D48.
Not in the codebase today: no club, friend, group or season table, route or screen (checked
`server/src`, `server/migrations` 0001-0010, `frontend/src`). Reusable pieces: `games` table
(`room_id`, `seats` JSON with user ids; AD23), private rooms + invite codes + `/join/:roomId`
(AD8, AD32), room actor, D45 bot seats, D29 deleted-account rules, `GET /api/leaderboard` (XP only).

## What a club is (one sentence for the rules page)
A small named group of friends with its own table list, game history and ranking. Nothing else.

## Roles
| Role | Can |
|---|---|
| Owner (exactly 1) | everything below, rename emblem/name, reset invite code, remove+block, make another member Owner, delete club |
| Admin (Phase 2) | remove members, approve join requests, start tables; cannot delete, transfer or remove the owner |
| Member | see club page, start/join club tables, leave |
- Owner cannot Leave while other members exist: must "Make owner" someone first or delete the club.
  Owner alone leaving = delete (confirm dialog).
- Owner's account deleted (`deleted_at` set, D29): ownership passes automatically to the member with the
  earliest join time (tie: lowest user id); no other members -> club deleted. Done by the same daily job
  as the purge; until then the club works with the owner shown as "Deleted player".
- Any member's account purged: they vanish from member lists and rank tables; history rows show
  "Deleted player" (D29). Their past games stay so the others' history is intact.

## Names, emblems, abuse (D22 spirit: no free text in R0/R1)
- Club name = pick two words from a fixed localisable list (e.g. "Golden" + "Falcons") + optional number
  1-99; stored as ids, text owned by the client (like D22 phrase ids). Emblem = one of ~12 presets.
  Duplicate names are allowed (the invite code is the identity). Owner's username is shown as "by <name>".
- No club description, no club chat, no member notes. Phrase picker at club tables only (D22/D35).
- Custom names are Phase 2 and need report + block + profanity filter (store UGC policy; user question U1).
- Rate limits (server): create 3 clubs per account per day; max 2 owned clubs, max 5 joined clubs.

## Preset name words and emblems (D52; server accepts ids 0-15, 0-15, emblem 0-11, number 0-99)
Any first word + any second word is safe by construction (no religious, political, gambling or violent
words; plain English). `config/clubText.ts` must list them in this order; ids are the 0-based index.
- First word (16): 0 Golden, 1 Silver, 2 Swift, 3 Brave, 4 Calm, 5 Bright, 6 Clever, 7 Happy, 8 Sunny,
  9 Mighty, 10 Quick, 11 Wise, 12 Bold, 13 Gentle, 14 Cool, 15 Merry.
- Second word (16): 0 Falcons, 1 Eagles, 2 Lions, 3 Tigers, 4 Foxes, 5 Hawks, 6 Owls, 7 Stars, 8 Palms,
  9 Dunes, 10 Waves, 11 Comets, 12 Rockets, 13 Horses, 14 Gazelles, 15 Oryx.
- Emblems (12, simple glyphs; shapes differ at 32 px): 0 spade, 1 heart, 2 diamond, 3 club-suit, 4 star,
  5 crown, 6 eagle, 7 lion, 8 sun, 9 palm tree, 10 rocket, 11 flame. Use inline SVG/icon names, not
  platform emoji, so they look the same everywhere.
- Display: "Golden Falcons 7"; number 0 = no number.

## Visibility and joining
| Mode | Phase | Who finds it | How to join |
|---|---|---|---|
| Private | 1 | nobody; not listed | invite link `/club/join/<code>` or typing the code |
| Request to join | 1 (D51) | listed (name, emblem, member count) | "Ask to join"; owner/admin approves; request expires after 14 days; max 20 pending |
| Open (public) | 1 (D51) | listed and searchable | "Join" immediately |
- Invite code: 8 characters, unambiguous alphabet, shown on the club page with Copy and Share (use
  `lib/clipboard.ts`). Owner "Reset code" invalidates the old one at once. Wrong/old code -> generic
  "Club not found" (no hint whether it existed).
- Size: Phase 1 max 30 members (full -> "This club is full"); Phase 2 max 100.
- Removal = remove **and block**: the user cannot rejoin by code/link or request (Phase 1 has no unblock;
  owner can Reset code but a blocked user stays blocked; unblock list is Phase 2). The removed user sees
  "You are no longer in this club" and nothing about why. A member can Leave freely and rejoin with a
  valid code (not blocked).
- Outsider / signed-out visitor with a valid link: sees emblem, name, member count and a "Join" button
  after sign-in; never the member list, history or tables. Without a valid code a private club does not
  exist for them. Guests (offline play, no account) cannot use clubs: "Sign in to use clubs".

## Club games
- Any member taps "Start a table" on the club page: creates a private room tagged with the club
  (settings: turn seconds as usual). Club page lists open tables (names of seated members, free seats);
  members tap "Join" - no code needed. Non-members are rejected by the server (`NOT_IN_CLUB`).
- Bots fill empty seats exactly as today (60 s bot-fill; D45: one seat is SamehTheBot when any bot
  plays). Ask for PE: a "Start now with bots" button for the host (needed for one-person clubs).
- A club game is recorded in the club history when it reaches round 18 (D24 rule); abandoned rooms leave
  no row. Every human seat in the game must be a member at start (server enforced).
- Club rank counts a game only if **at least 2 human members** were seated at the start. Solo-with-bots
  games appear in history labelled "vs bots" but give no rank points (cannot be farmed alone).
- Bots, SamehTheBot and takeover bots never appear in the rank table; they are rows in game history
  under their D45 names. A dropped human keeps their result (D13/D14). A human who explicitly Leaves
  before round 18 (D27) scores 0 rank points for that game.

## History, rank, seasons
- History (Phase 1): last 20 club games: date, 4 seats with final score and place, "vs bots" tag.
  Tap a game -> final scoreboard (existing component). Full list/pagination is Phase 2.
- Rank (Phase 1, all-time): placement points per counted game: 1st 3, 2nd 2, 3rd 1, 4th 0; ties share the
  average (two tied for 1st: 2.5 each). Table columns: place, name, games, points, wins. Order: points,
  then wins, then fewer games (points per game is not used: simplest to explain). A club with 1 member
  shows that member alone plus "Play with a friend to rank".
- Seasons (Phase 2): calendar month (UTC) auto-rolls; the all-time table stays; season table resets;
  previous season champion shown as a small crown on the club page. No prizes.
- Club tournaments (Phase 2): "Club night" = the tournament engine of `tournaments.md` restricted to one
  club's members and a window chosen by the owner (preset: tonight / this weekend). Build only after
  the open Weekly Open (tournaments.md) is live.

## Privacy
- Club pages are visible to members only (Phase 1). A member's public XP profile is unchanged.
- Leaving a club: you disappear from the table and member list; your past rows stay in history under your
  username until your account is purged (then "Deleted player"). Deleting a club deletes its
  membership and rank rows but not the `games` rows (used for stats).

## Phase 1 (smallest useful version for real friends)
1. Create a private, public or request-to-join club (D51; preset name + emblem); a 1-person club works.
   Public and request clubs are listed (name, emblem, member count) and searchable by preset words.
2. Invite link + code with Copy; join, leave, owner removes+blocks, owner makes another owner, owner deletes.
3. Start/join club tables; bots fill; history of last 20 games.
4. All-time rank table with placement points (>= 2 human members counted).
5. Home gets one "Clubs" entry; empty state "Create a club" - nothing else on the screen.

Phase 2: admins (D51: public and request-to-join moved to Phase 1); blocked list; seasons; full history paging; custom
names with report/block; Club night. Later / not doing: club chat or free text, club vs club, shared coins
or treasury, club levels/shop, push notifications, cash or coin prizes, voice, cross-club leaderboards.

## UX (for the UX expert; keep it plain)
Home -> Clubs list (my clubs, "Create", "Join with code"). Club page has three tabs only: Tables, Rank,
History; members list behind a small "Members (N)" link; owner actions in a "..." menu. One primary
button per screen ("Start a table"). No badges, no feeds.

## Acceptance tests (concrete)
1. User A creates club "Golden Falcons 7": 1 member, code length 8, Rank shows A with 0 games.
2. A starts a table alone, bots fill (SamehTheBot present), game ends: History row "vs bots"; Rank still 0 games.
3. B signs in via link with a valid code -> member; with a reset (old) code -> "Club not found".
4. A and B play (2 bots): both rank rows +games; places 1st/2nd give 3 and 2 points (ties: 2.5 and 2.5).
5. B Leaves in round 9 (D27): B gets 0 points for that game; game continues with Expert.
6. A removes B: B's request to join with the code is rejected "Club not found"; B sees no history.
7. Non-member POST to start/join a club table -> 403 `NOT_IN_CLUB`; full club (30) -> "This club is full".
8. A (owner) tries to Leave with 2 members -> blocked with "Make someone else owner first"; after Make owner it works.
9. A's account is deleted and the job runs: B becomes owner; A not in rank or members; A's old games show "Deleted player".
10. Only member deletes club: code stops working; rows gone; `games` rows remain.

## Open questions
- PE: how does the room actor learn `club_id` and member-only join (new `RoomSettings` field, REST check)?
  "Start now with bots" for private rooms - exists? Ownership-transfer job placement.
- U1 (user): custom club names in Phase 2 require report/block flow for store UGC policy. Default: preset names only.
- U2 (user): OK to treat clubs as not beta-gated (like D23)? Default: not gated.
