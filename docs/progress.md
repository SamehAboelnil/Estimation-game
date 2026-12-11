# Progress (owner: facilitator; source for the hourly updates)

Updated 2026-12-11 20:55. Percentages are estimates from counted items.

## 1. Done, by phase

| Phase | % | Done |
|---|---|---|
| R0 build (M0-M6) | 100 | Rules engine, Expert bot, server, online play, frontend, fairness checks; GitHub issues #1-#14 |
| SamehTheBot (SAMEH1) | 100 | In every game with bots online and offline, game history |
| UX pass, first | 100 | Phone Home, waiting room, bidding, play hints, Profile |
| Clubs, first version | 100 | Built, player tests pass; new issues counted below |
| Weekly tournament, first version | 100 | Built, player tests pass; new issues counted below |
| Online tests (ONLINE1) | 95 | Left: the user's own game (Verify deal) |
| User's play feedback | 40 | Quick Join/Leave fixed, not committed; Avoid and King/Kouz in core, untested; left: marks on the table, one Invite button, bot-fill times |
| Avatars | 40 | Design done; drawings and picker part built |
| Phone readiness (MOBILE1 P1-P6) | 35 | P1 approved, P2 three fixes left, P4 half built |
| Friends | 20 | Server half written, untested |
| Player test scenarios | 24 | 6 of 25 |
| GitHub issues #15-#44 | 0 | 30 new, all look valid |

Nothing since commit 3acf2a6 is committed. Test server runs 3acf2a6.

## 2. Left, in order

1. Commit the interrupted work (peer review first, D64).
2. Issues #15-#44: clubs/weekly (14) started; next the table and Home ones (#15-#17, #19, #20, #22, #39, #41, #44), test data (#18, #40). Covered by work in progress: #21, #24 (bot fill), #23 (Invite), #28 (avatars), #43 (Friends).
3. Avatars on every screen, King/Kouz marks, Invite button, bot-fill times.
4. Friends. 5. Phone readiness P3, P5, P6. 6. Scenarios 7-25.
7. Before a public beta: OAuth ID-token signatures; `/auth/register` rate limit.
8. Later: club seasons, club tournaments.
9. User-owned: 20 human games, brand name, public web address, store accounts, GitHub login to close issues, the exposed Google secret.
