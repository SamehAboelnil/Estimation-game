# Clubs and Weekly: screens for building (UX expert)

Phone first (375px). Dark theme, same buttons as Home. One main green button per screen; everything else is
quiet text or a small link. Strings go in `config/clubText.ts` and `config/weeklyText.ts`. Types:
`types/generated/Club*.ts`, `WeeklyPage`. Rules: `docs/decisions.md` D47-D51 win.

## Home: two tiles
Under the "Have a code?" field, one row, two tiles the same size and style as the play buttons (on phones the row is
two columns, on desktop it fills the empty space under the play buttons):
```
[ people icon  Clubs         ]  [ trophy icon  Weekly          ]
[ "3 clubs" / "Create one"   ]  [ "Ends in 3 d"                ]
```
- Clubs: second line = "N clubs" (from `GET /api/clubs`, `mine.length`), or "Create one" when 0. Not loaded: no second line.
- Weekly: second line = "Ends in 3 d" (under 24 h: "Ends in 5 h"). Opens `/weekly`. The icon rail's Ranks stays.
- No badges, no dots, no counters for requests (the owner sees them inside the club).

## Screen 1: Clubs (`/clubs`)
```
<- Clubs
MY CLUBS
 (emblem) Golden Falcons 7        Owner
          3 members
 (emblem) Silver Lions            Member
[ + Create a club ]                       <- main button
FIND A CLUB
 (emblem) Quiet Owls  by Rana  12 members  [Join]
 (emblem) Red Hawks   by Omar   4 members  [Ask]
 (emblem) Blue Kings  by Sami   9 members  Asked
Have a club code?  [______] [Open]
```
- Main action: **Create a club** (bottom, full width, pinned like Start Game). Tap a row of My clubs -> club page.
- Join button by `join_mode`: Public "Join" (joins at once, then opens the club); Request "Ask" (then shows grey "Asked");
  `mine` = "Asked" shows "Asked" and no button. Private clubs never appear here; the code field opens `/club/join/<code>`.
- Under "Ask" (first time only, one line): "The owner has to say yes. You will see the club here when they do."
- Empty (no clubs, none to find): "Clubs are small groups of friends with their own tables and ranking. Start one, even
  alone." with the Create button. Empty find list: "No open clubs right now."
- Loading: three grey rows. Error: "Could not load clubs." + Retry.
- Errors by code: TOO_MANY_CLUBS "You are in the most clubs you can be in (5)." CLUB_FULL "This club is full."
  RATE_LIMITED "Too many tries. Wait a little." 404 "Club not found." (same text for wrong, old or blocked codes).
- Create (a bottom sheet, not a new page): "Name" two rows of word chips (first word, second word) and a
  number stepper "None, 1-99"; "Emblem" a row of 12 small icons; "Who can join?" three lines with a radio each:
  **Anyone** "They join at once." / **By request** "People ask and you say yes." / **Only with a code** "Share the code with friends."
  Preview line "Golden Falcons 7". Button "Create club". Error BAD_CLUB "Pick two words and an emblem."

## Screen 2: Club (`/clubs/:id`), members only
```
<- Golden Falcons 7        [...]
 (emblem)  3 members - Members (3)
[ Start a table ]                        <- main button
 Tables | Rank | History
 (Tables) Ann, Bo + 2 empty    [Join]
          Your table             [Open]
          "No tables yet. Start one - bots fill empty seats."
```
- Main action: **Start a table** (`POST /clubs/:id/tables`), then the normal waiting room, which has **Start now** (below).
- **Tables**: each row = names of seated members, "N seats free", button Join (or Open when `mine`). Only `Waiting` tables
  get Join; a running table says "Playing" with no button.
- **Rank**: columns `#  Name  Games  Wins  Points` (from `rank`), your row highlighted. One-person club (rank has 1 row
  or none): shows you alone and the line "Play with a friend to get ranked. Games with only you and bots do not count."
  Under the table one line: "3 points for 1st, 2 for 2nd, 1 for 3rd. Needs two people at the table."
- **History**: last 20; each row "Today 20:14  Ann 41, Bo 12, Bot 3, SamehTheBot -8" (names with scores, winner bold) and a
  tag "vs bots" when `ranked` is false. No game detail screen in this release (API has none). Empty: "No games yet."
- **Members (N)** opens a sheet: names (owner marked "Owner"); the invite block "Invite friends: code K7X92MQ4 [Copy]
  [Share]" (use `lib/clipboard.ts`); the owner also sees "Asking to join" with [Say yes] [Say no] per person.
  Request line (shown to the owner once, above the list): "Request to join: people ask first, and you say yes or no."
  Empty requests: nothing (hide the heading).
- Owner on a member row: a small "..." with "Make owner" and "Remove from club". Members have no "..." on others.
- **"..." menu** top right. Member: "Leave club". Owner: "Club settings", "New code", "Leave club", "Delete club".
- Confirms (always a dialog with two buttons, the safe one on the left):
  - Leave: "Leave Golden Falcons 7? You can come back with the code." [Stay] [Leave]
  - Owner leaving alone: "You are the only member. Leaving deletes the club." [Stay] [Delete club]
  - Owner leaving with others: no dialog; show "Make someone else owner first." (OWNER_MUST_HAND_OVER)
  - Remove: "Remove Bo? They cannot come back." [Cancel] [Remove]
  - Make owner: "Make Bo the owner? You become a member." [Cancel] [Make owner]
  - Delete: "Delete Golden Falcons 7 for everyone? History and ranking are lost." [Cancel] [Delete]
  - New code: "Make a new code? The old code stops working." [Cancel] [New code]
- Club settings = the same sheet as Create (prefilled) with "Save". Changing to "Anyone" or "By request" needs no confirm.
- Loading: club name from the list and grey tabs. Error: "Could not load this club." + Retry. 403 NOT_IN_CLUB (removed,
  club deleted or never joined): replace the page with "You are not in this club." [Back to clubs].
- One-person club: Tables, Rank (own row) and History work as above; nothing says "empty" more than once. The Start-now
  button makes it playable at once.

## Screen 3: Join a club (`/club/join/:code`)
```
 (emblem) Golden Falcons 7
 by Ann - 3 members
[ Join club ]              <- main (outsider)
```
- Outsider: as sketched. Shows the card from `GET /clubs/code/:code`. Join -> `POST /clubs/code/:code` -> club page.
- Request-mode club reached with its code: still joins at once (API: code joins any mode). No extra text.
- Already a member: opens the club directly. Pending ("Asked") request via the list: the club card shows "Asked", no button.
- Errors: 404 "Club not found. Check the code with your friend." CLUB_FULL "This club is full."
  TOO_MANY_CLUBS as above. Loading: "Looking for the club...". Signed out: sign in, then back here (existing returnUrl).
- Who sees what, summary: **Outsider** (list and join page): emblem, name, owner name, member count, Join or Ask. Never
  members, tables, rank, history. **Pending request**: "Asked" on the card; no club page (the API gives 403). **Member**: page
  with tabs; Leave. **Owner**: member extras above.

## Screen 4: Weekly (`/weekly`)
```
<- Weekly
 Ends in 3 d
 You: #7 - 22 points - 3 games        (not played yet: "You have not played this week.")
[ Play ]                              <- main; "Continue" when `running`
 Your best 3 games count. 1st 10, 2nd 6, 3rd 3, 4th 1.
 TOP 20
  1 Noor      30
  2 Karim     24
 ...
  7 You       22   (highlighted)
 Last week's champion: Noor
```
- Main action: **Play** -> `POST /weekly/play` -> table opens and **Start now** is on the waiting screen. Under the button
  one line: "You play alone against SamehTheBot and two other bots." (D51)
- If `me` is below 20: show the top 20, then a gap line "..." and your row.
- Empty board: "Be the first this week." Champion line hidden when `champions` is empty; several: "Last week's champions: A, B".
- Loading: grey rows. Error: "Could not load Weekly." + Retry; Play error 429: "Too many games started. Try again later."
- Leaving a weekly game early gives 1 point: confirm text in the game's Leave dialog: "Leave now? This game counts as 4th (1 point)." [Stay] [Leave]. (PM-QUESTION 1)
- One page, no tabs, no history, no countdown ticking each second (minutes are enough).

## Waiting room: "Start now with bots"
Shown only to the person who opened the table (`can_start`) while the table is waiting, below the seat list, as the main
green button; the existing text stays above it:
```
 Waiting for players...  Seats fill with bots in 0:42
[ Start now with bots ]
```
Pressing it calls `POST /rooms/:id/start`, then the button shows "Starting..." and is disabled. Others at the table do
not see the button; they see "Waiting for the host." (non-host) after 5 s. Errors: NOT_HOST "Only the host can start."
GAME_STARTED: just go on to the table. For Weekly and one-person clubs the line above reads "Bots fill the empty seats."

## API gaps (not blocking, listed so nobody guesses)
- No game detail endpoint: History rows are not tappable. No pagination, no search by name in the public list (50 max).
- No "Asked" list for the person asking beyond `mine: "Asked"`; no cancel of my own request. (Suggest: Ask is withdrawable.)
- `ClubPage` has no per-member "joined" date or last-played; member rows show only the name.
- Emblem and word lists (ids -> text, icons) are client-owned: someone must define 12 emblems and the word list (PM).
- `WeeklyPage.me` rank 25+ has no neighbours; fine as designed. No "games left" field: derive from `me.games` (3 max count).

## Fixes for the earlier review (for later; wording final unless PM objects)
7. **Bid panel**: heading above the numbers "How many tricks will you win?"; under the suits "Pick trump, or the sun for none";
   buttons "Pass" and "Bid". Dash box: title "Dash Call?", under it one line "Win no tricks at all this round." Buttons Yes / No.
8. **Legal cards**: while it is your turn and you must follow a suit, the label reads "YOUR TURN - play a heart" (suit name
   in the led suit's colour; if you cannot follow: "YOUR TURN - play any card"). Legal cards sit 8px higher. Illegal cards: opacity
   0.35 with a solid dark overlay (no see-through art). Tapping an illegal card: shake it and show "You must follow hearts." for 2 s.
9. **Small text**: score widget header 12px, rows 13px, labels 11px min; the seat countdown sits beside the name, not over it.
10. **Dash Call box over the right-hand player (375px)**: the box is 65% wide and centred at the same height as the side
   seats, covering the right player's name. Move all pop-ups (Dash, bid, estimation) up so their bottom edge is at least 8px
   above the side seats' name line, and cap width at 100% minus 2x56px so both side seats stay visible; if it still does not fit
   at 375x667, shrink the box padding, not the buttons (buttons stay 44px high).
