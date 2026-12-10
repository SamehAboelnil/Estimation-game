# UX review 1

Walked at 375px (all screens), 768px and 1280px (Home only), against Vite on :5231 and the
8091 server with a throwaway `ux_test_*` account, plus an offline game. Screenshots are in the
session scratchpad `ux/` folder. Not seen: the real waiting room and the scoreboard (server
filled the seats at once; the fast-paced offline round skipped past the scoreboard), and the
join-by-link screen (rendered blank in my session, unverified).

## What is good, keep it

- Login screen is clean: one main button, Apple/Google first, "Play offline" is easy to find.
- Create screen: one main green button pinned at the bottom, big stepper for seconds.
- Estimation modal: four large numbers, "With" marked, one CONFIRM. The bottom third stays free.
- Table: "YOUR TURN" in green, a glowing seat for whose turn it is, empty pot slots dashed,
  trump chip with the +/- balance, last trick shown top-right. Sorted, fanned hand is readable.
- Rules page: plain words, back link, tables. Leaderboard: clear rows, medals, big tap rows.

## Findings, worst first

**1. Home is broken on a phone. [BUILD NOW] [M]**
At 375px the three play buttons (New Game, Quick Join, Play vs Bots) are off screen to the right
and cannot be reached; I saw only the side cards and a cut-off banner. Cause: fixed 320px left
column plus a row layout, no small-screen rule. Fix: below ~768px stack to one column and put
the three play buttons first, full width; side cards underneath, or hide them. The right icon
rail becomes a bottom row.
Files: `frontend/src/components/screens/HomeScreen.tsx` (lines 52-160).

**2. Store is a white screen. [BUILD NOW] [S]**
Opening /store throws `item.price_usd.toFixed is not a function` and shows an empty white
page (no error state). The server sends the NUMERIC price as a string. Fix: `Number(price_usd)`
(or fix the type at the wire), and wrap the page in a visible error state.
Files: `frontend/src/pages/Store.tsx` (43-44), `frontend/src/lib/api.ts` (store type).

**3. Home shows made-up data and dead buttons. [BUILD NOW] [S]**
Coins "670" are hardcoded and appear twice in the top bar; "Championship Winner Kamiloz", "Weekly
winner GHORILLA", "Surprise Boosted RP", the 7-day streak and "0 | 0" are fake. Dead: the people
icon, SUBSCRIBE, "+", the home icon, "RP Booster". The globe goes to `/` (nothing) and the cog
(labelled Settings) opens the Rules. A player will tap and nothing happens. Fix: delete the fake
cards and dead buttons, show the real coin count once, keep four labelled links (Ranks, Rules,
Shop, Profile). Less on screen, not more.
Files: `HomeScreen.tsx`.

**4. No way to join a friend by code. [BUILD NOW] [S/M]**
The only entry is an `/join/:roomId` link. `joinByInviteCode` exists in the room store but no
screen uses it. Fix: one small "Have a code?" field and Join button under the play buttons on
Home. Error text: "No game with that code." PM-QUESTION: should the field accept the 6-letter
invite code only (as the Create spec says)? Yes assumed.
Files: `HomeScreen.tsx`, `roomStore.ts` (`joinByInviteCode`).

**5. Create screen says one thing, shows another. [BUILD NOW] [S]**
Switch to Private: the title still reads "PUBLIC GAME / Anyone can join via Quick Join", and
no invite code appears (the spec shows it with a copy button). FULL / SINGLE look like a red
selectable choice but the spec says display-only, and the line under reads "In addition to normal
13 colours, I'll reveal all 16 suit" (garbled). Fix: title and sub-line follow the switch
("PRIVATE GAME / Friends join with a code"); show the code once the room exists (waiting room is
fine); make the mode a quiet label: "Full game: 18 rounds, 4 players".
Files: `frontend/src/components/screens/CreateGameScreen.tsx` (89-104).

**6. Wrong password says "unauthorized". [S]** (could join the build-now set)
Raw server code in red. Fix: "Wrong email or password." for 401, "Cannot reach the server, try
again" for network errors.
Files: `frontend/src/store/authStore.ts` or `AuthScreen.tsx`.

**7. The bid panel does not say what it is. [S]**
Numbers, four suit icons, PASS and a greyed CALL, with no title. A new player cannot tell
"tricks I will bid" from "tricks on the table". "Dash Call?" has no one-line meaning. Fix: add a
heading "Your bid: how many tricks, and trump" (and "Pass" helper), and under Dash Call a
line: "Win no tricks at all?". Wording is the PM's: PM-QUESTION. The panel also covers the
left/right bots' bids.
Files: `frontend/src/components/BiddingTable.tsx`, `DashCallTable.tsx`.

**8. Legal cards are hard to find. [M]**
When you must follow a suit, illegal cards go translucent and their face art ghosts through the
legal ones; the one legal card (A of hearts) was a narrow sliver in the fan. Tapping a faded card
says nothing. Fix: when the turn label says "YOUR TURN", add "follow hearts"; lift legal cards a
few pixels; make faded cards dimmer (no see-through art).
Files: `frontend/src/components/game/PlayerHand.tsx`, `game.css`.

**9. Small text on the table. [S]**
Score widget header and labels are 9-10px, rows 11px; the seat timer (10s) sits over the own
name. Raise to 12px minimum, move the timer off the name.
Files: `frontend/src/components/game/ScoreWidget.tsx`, `PlayerAvatar.tsx`.

**10. Sign-out and avatar are inconsistent. [S]**
Sign-out is only at the bottom of Profile; Profile shows a stock photo while Home and the seat
show a letter or grey silhouette. Fix: one avatar everywhere, and a plain "Sign out" row in
Profile near the top.
Files: `ProfileScreen.tsx`, `HomeScreen.tsx`.

## Simple, high value, build now

1. Home layout on phone (finding 1).
2. Store crash and error state (finding 2).
3. Strip fake data and dead buttons from Home (finding 3).
4. Join-by-code field on Home (finding 4).
5. Create screen text follows the switch, show code (finding 5).

Findings 6, 7 are cheap follow-ups if wording is approved.

## Clubs and tournaments on Home (PM is designing these)

After finding 3, Home has room. Keep one entry each, as labelled tiles in the same style as the
three play buttons, never new banners:
- **Clubs**: one tile "Clubs" in the quiet row under the play buttons (or replace the dead
  globe/"Social" icon in the rail). Opens a clubs page; no club content on Home.
- **Tournaments**: one tile "Tournaments" with a single line of live state ("Next: Fri 20:00" or
  "Enter now"). It replaces the fake "Championship Winner / Join Next Championship" card, which
  already points at this idea.
On phone, both sit in the same one-column stack under Play, so Home is: Play buttons, join code,
Clubs, Tournaments, Ranks/Rules/Shop/Profile.
