# Where we are: the checklist

Updated 2026-12-12, after the table UI polish (portraits, result popup, motion).
`[x]` = finished and committed. `[ ]` = not finished.
Items are ticked as each one is committed, so this file shows the true state if work stops.
Credit is limited until Sunday, so "Left" is in priority order.

Play it: http://localhost:5180 (page at 8da3664, server at 3281c92). Branch `feat/r0-m0-m4`, nothing pushed.

## Done (by phase)

- [x] R0 core game, bots, server, online play (100%)
- [x] SamehTheBot (100%)
- [x] Clubs and weekly tournament, first versions (100%)
- [x] Your play feedback: waiting room, Invite, Leave, Avoid, score, King/Kouz (100%)
- [x] Avatars (100%)
- [x] GitHub issues #1-#44: all valid ones fixed, except the items under "QA round 2" (95%)
- [x] Friends: add, link, online status, game invites (100%)
- [x] Phones: installs from the browser, resumes after sleep, notches and Back button, app and hosting files (100% of what this PC can do)
- [x] Admin portal: product plan and build design, sign-in safety (15%)

## Left, in order

### 1. Interrupted work
- [x] Sign-in safety (admin A1): Google check and sign-in limits done
- [x] Friends F3: invite friends in the waiting room, add friends after a game

### 2. New GitHub issues (#45-#49, all valid)
- [x] #46 buying an item you own still takes coins
- [x] #47 Google sign-in errors and linking
- [x] #48 password checks can stall the server when Redis is down
- [x] #49 a player's coins are public
- [x] #45 show whose Dash Call turn it is (the engine order is right)

### 3. QA round 2 comments
- [x] #10, #22, #15 small windows (1127x509): score panel, card preview, phrases over Leave
- [x] #17 Manage Account buttons that do nothing
- [x] #39, #41 were already fixed; QA probably saw an old cached page
- [x] Close the fixed issues on GitHub (47 closed, 2 open)
- [ ] #18, #40 delete old test data (needs the owner's yes)

### 4. Update the test server with all of the above
- [x] Rebuild and restart (done at 3281c92)

### 5. Phones (docs/milestones/MOBILE1.md)
- [x] P1 address, P2 resume and sound, P4 installable web app
- [x] P3 notches and Back button
- [x] P5 app shell files, ready for Android and iPhone tools
- [x] P6 hosting files (not deployed; the server image is not test-built yet)
- [x] Working Delete Account button in Profile (the app stores require it)

### 6. Admin portal (docs/milestones/ADMIN1.md)
- [ ] A2 suspension  - [ ] A3 port, sign-in, log  - [ ] A4 API  - [ ] A5 pages
- [ ] B1, B2 cancel finished games

### 7. Later
- [ ] Player test scenarios 7-25 (6 of 25 done)
- [ ] Club seasons and club tournaments

## Waiting on the owner
- [x] GitHub sign-in
- [ ] OK to delete test data (backup first)
- [ ] Open Quick Join to every account on the test server?
- [ ] Replace the exposed Google secret
- [ ] Play a full game; 20 human test games; brand, web address, support email, store accounts

## Table UI polish (committed on `feat/r0-m0-m4`)

Shipped in the frontend only. Game logic was not changed.

- Open seats show the drawn silhouette, pulsing, with WAITING under it. A person or a bot replaces it with their real portrait, which slides in.
- Game over is a popup on the felt table: who won, where you finished, each portrait, medal, and score. Rows arrive one after another. The round result uses the same popup, so the table stays up.
- A played card drops into its pot slot. Seat arrival and the result card animate in. Those animations stay off when the system asks for reduced motion.
- DASH, AVOID, AWAY, and LAST TRICK are at least 12px. "deciding…" sits above the avatar, clear of the score chip.

Files: `frontend/src/components/GameRouter.tsx`, `PlayingTable.tsx`, `TableShell.tsx`,
`game/GameEndScoreboard.tsx`, `game/PlayerAvatar.tsx`, `game/RoundEndScoreboard.tsx`,
`config/tableText.ts`, `index.css`, and the PlayerAvatar and Scoreboards tests.
Checked on an offline game at http://localhost:5173/offline (deal and Dash Call). The final popup
and an online waiting room were not played through; the UI tests for them passed.

## How to resume
Read this file, then `docs/decisions.md`. The table UI polish above is on `feat/r0-m0-m4`.
Engineers review each other (D64); the principal engineer only settles disagreements.
Uncommitted files: `git status`.
