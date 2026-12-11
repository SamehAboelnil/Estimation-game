# Tournaments — product spec (owner: PM; user-ordered scope, D47)

Status: proposal for PE planning. Decision: D49. Rules of Estimation unchanged (18 rounds, D1-D46).
Tournaments are open to every signed-in player and are separate from clubs (clubs.md).

## What exists today
Nothing. No tournament, event, bracket, schedule or season code in `server/src`, migrations 0001-0010 or
`frontend/src`. Related only: the XP leaderboard (`GET /api/leaderboard`, page `/leaderboard`, Home
"Ranks"), which excludes deleted/purged users (D29) but not `sim_*` test accounts (D44: must be excluded
before any public build). HomeScreen has **hardcoded fake panels** ("Join Next Championship - 6 Days
Left", "Weekly RP Leaderboard Winner #1 GHORILLA") - static mock data; remove or replace by the real card below.

## Research (V = read on the page, A = assumed / not verified)
- Jawaker competitions - https://blog.jawaker.com/en/competitions-rules/ (V): system or user organised;
  single-round or multi-round (scores accumulate); entry by tickets, tokens or watching ads; prizes tokens
  or XP; non-partner games: highest scorer takes the prize; not started for too few players -> cancelled
  and refunded; scheduled ones start early if 75% of seats are filled; leaving allowed, re-entry limited to
  3. Not stated: minimum players, no-show or disconnect handling. Estimation specifics: A.
- Jawaker clubs (App Store listing, https://apps.apple.com/us/app/-/id870092728, V that clubs exist; weekly
  club ranking A). One reviewer complains about cheaters in clubs (V as a review, not as fact).
- Chess.com / Lichess arenas - https://support.chess.com/en/articles/8562889-what-are-arena-tournaments
  (V): fixed time window, no rounds, continuous pairing, 2/1/0 points, streak bonus, tie-break by longest
  streak, then wins, then fewest losses; winner = most points when the clock ends. Berserk (Lichess) A for us.
- Pocket Estimation (https://blog.pocketestimation.com/en-how-to-play-estimation/): rules page only; I found
  no verified tournament information (A). Plato and VIP Baloot/Tarbi3ah: not checked; treat as A.
- Lesson: arena-style windows work for small populations because nobody waits for 15 others; live brackets
  need all players online at once. Entry fees and cash prizes are where regulation and abuse live (user-owned).

## Options considered
| Option | Needs at once | 30-50 min games | Few users | Verdict |
|---|---|---|---|---|
| Live bracket (16 players, 2-3 rounds) | 16 online together | 2+ h evening | fails: no-shows kill it | Later (>= 40 weekly players) |
| Scheduled "arena" (e.g. 2 h) | ~8+ online | only 2-3 games each | thin | no |
| **Async weekly leaderboard "Weekly Open"** | nobody | any time in 7 days | works with 1 player | **choose** |

## Format: Weekly Open (Phase 1)
- Window: Monday 00:00 UTC to Sunday 23:59 UTC, shown in local time. Free entry, one tap to take part;
  every signed-in player is in automatically once they finish an event game. No beta gate (D23 spirit).
- Event game (D51, supersedes the shared table): a normal 18-round game started from the Tournament page
  ("Play"): you plus the same three bots every time (SamehTheBot + 2 Expert, D45), started at once, turn
  timer 15 s. No matching, no code, no other humans, so every game is equally hard and cannot be fed by
  friends. One unfinished weekly game per player (Continue button). Random deals stay (no fixed deals:
  seeds are revealed after each round and would be shared). Quick Join and club tables never count. Same rules and fairness as every game
  (commit-reveal and Verify deal stay).
- A game counts if it **starts** before the window ends and **finishes** by Monday 01:00 UTC. Only
  games that reach round 18 count (D24). Leaving early (D27) = place 4 and 0 event points for that game.
  Dropped/Away humans keep their result (D13/D14).
- Event points per game by place among the 4 seats: 1st 10, 2nd 6, 3rd 3, 4th 1; ties share the average
  (two tied for 1st: 8). **Best 3 games count** (a ladder, not a grind). Rank = sum of best 3.
- Ties on rank: tie-break 1 = sum of final game scores in the counted games, 2 = better single game
  place; still tied = shared rank. Shown as "T-3".
- Leaderboard: top 20 plus "You: #7, 2 of 3 games played"; names as usernames; deleted/purged and `sim_*`
  accounts excluded (D29, D44). Provisional until the window closes; results frozen at Monday 01:00 UTC.
- Reward: bragging rights only (D49): last week's champion name on the Home card. No profile line in
  Phase 1 (D51). No coins, XP bonus or items.
- Early leaver scores 1 point (4th place), never 0 (D51); Away/dropped keep their result (D13).
- Rating (D14): event games on bot tables do not move rating (R1 not built); event points are separate.
- Home card: one small card "Weekly Open - ends in 3 d - You: #7" with a Play button; nothing else.

## Hard cases (decided)
- No-shows: none (async). A table that never fills starts with bots after the usual 60 s; ask PE for
  "Start now with bots".
- Drops: D13/D26 unchanged; the player keeps place and points. Stalling cannot help: safe actions only.
- Bots at the table: allowed, same SamehTheBot + Expert seats for everyone, so the challenge is comparable.
  Four-human tables give the same points as bot tables (placement only).
- Collusion / throwing between friends (4 friends feeding one): cannot be fully prevented without
  identity checks. Mitigations in Phase 1: best-3 cap; no prizes (low incentive); results provisional
  until Monday 01:00 UTC; admin can void a game or disqualify an account by DB flag (`void_reason`), logged;
  Phase 2: flag tables where a human's play is a statistical outlier from the action log (AD29). Not a promise.
- Multiple accounts: A (not prevented). Same user cannot sit twice at one table (already true).
- Few players: champion = top of the board whatever the number of games (>= 1), so a quiet week still
  has a winner. Zero players -> the card says "Be first".

## Phase 1 (small)
1. Weekly Open window and `event_games` records linking a `games` row to a week; points computed on read.
2. "Play event game" button creating a flagged private table; bots fill.
3. Leaderboard screen (top 20 + you) and the Home card; remove the hardcoded fake panels.
4. Champion text on the card and a one-line profile history entry.
5. Staff void a finished game from the admin portal (D65, `docs/product/admin.md`). Points drop on the next read. XP stays.
Phase 2: Club night (clubs.md); live Night Cup (scheduled, registration, cancelled if < 8 entrants, only
when >= 40 players play weekly); outlier flagging; streak badges. Later / not doing (user decision): entry
fees, tickets, coin or cash prizes, ad-for-entry, sponsor prizes.

## Acceptance tests
1. Week 50, solo player plays 1 event game with 3 bots, finishes 2nd: board shows them #1 with 6 points, "1 of 3".
2. Same player plays 5 games with points 10, 1, 6, 3, 6: shown 22 (10+6+6), not 26.
3. Two players tied on 16: the one with the higher summed game scores ranks above; equal -> both "T-2".
4. Game started Sunday 23:50 UTC, finishes Monday 00:40 -> counts for the old week; finishing at 01:10 -> does not.
5. Player Leaves in round 7: 1 point (4th), D27 XP floor; the same game never counts twice (unique `games.id`).
6. A Quick Join or club game: no event row, board unchanged.
7. Deleted account (D29): absent from the board; a `sim_*` account: absent.
8. Two players tie 1st in a game: each 8 points.
9. Staff void a finished game from the portal (D65): Weekly points disappear after the next read; XP is unchanged; the player sees nothing else.

## Open questions
- PE: where the week boundary job lives (compute on read vs nightly freeze); "Start now with bots" for
  private tables; how the table is flagged (settings field) and who may void.
- U3 (user): any prize with value or paid entry is yours. Default: none, free, bragging rights only.
- U4 (user): weekend/time zone: default Mon-Sun UTC; a Gulf-weekend Thu-Sat window is a one-line change.
