# Progress (owner: facilitator; source for the hourly updates)

Updated 2026-12-11 10:47. Percentages are estimates from counted items.

## 1. Done, by phase

| Phase | % | Done |
|---|---|---|
| R0 build (M0-M6) | 100 | Rules engine, Expert bot, server, online play, frontend, fairness checks; GitHub issues #1-#14 |
| Online tests (ONLINE1) | 95 | All automated combinations pass; left: the user's own game |
| SamehTheBot (SAMEH1) | 100 | Smart bot, in every game with bots online and offline, game history; optional LLM not built |
| UX pass | 100 | Phone Home, waiting room, bidding, play hints, Profile |
| Player test scenarios | 24 | Scenarios 1-6 of 25 in `docs/product/test-scenarios.md` |
| Clubs, first version | 90 | Built, reviewed, committed; left: player tests and their fixes |
| Weekly tournament, first version | 90 | Built, reviewed, committed; left: player tests and their fixes |
| Avatars | 0 | Requested 2026-12-11, not started |

## 2. Left, in order

1. Finish the club and weekly player tests; fix what they find. Club games and ranking pass; weekly 3 of 4 pass, the fourth (70 s away) is being rerun at normal speed. Still open: the sign-in flake (one 1280 run).
2. Update the test server to the latest build; the user's own game with bots.
3. Avatars: create and customise, learn from competitors, avatars for bots (PM + UX first, then PE, engineers).
4. Scenarios 7-25 (20-25 overlap the club and weekly tests).
5. Before a public beta: verify OAuth ID-token signatures; rate-limit `/auth/register`.
6. Later: club seasons, club tournaments, club admins, live brackets.
7. User-owned: 20 human games (R0 gate), brand name.

## Waiting on the user

- Tapping an illegal card shows both AVOID and "You must follow hearts." Show only the hint on your own tap? (recommended)
