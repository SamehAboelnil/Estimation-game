# Player test scenarios not yet covered (owner: PM; engineers run them)

Already covered: `docs/online-testing.md` (bots, LAN, verify deal, bot-fill, Away badge) and
`frontend/e2e/` (round 1 to round 2 in local/server mode, reload mid-game at round start, session/refresh
token cases #12, layout and waiting-room bands at fixed sizes). Below only what is missing. Tags:
**A** automated-now (write the test), **M** manual, **F** needs-feature. Worst risk first.
Format: steps -> expected.

1. **Two tabs, one room (M, automatable with two Playwright pages).** Sign in as P, join a table, open the
   game URL in a second tab, act in tab 2, then try to act in tab 1. -> Newest tab is live; old tab shows a
   clear "playing in another window" state; no double action, seat never lost, no error loop (AD50b).
2. **Refresh mid-own-turn (A, extend game.spec).** Reload during your Estimate turn with 6 s left. -> Table
   returns without login in under 3 s; the ring continues from the real remaining time (not reset to full);
   the action is accepted; hand is still sorted.
3. **Connection loss during own turn, back after 20 s and after 70 s (M; simbots `--drop` covers bots only).**
   Disable network in DevTools at your turn. -> Others see "Away" (D34), your safe action fires at bot pace
   (D26). At 20 s: you resume at the next decision. At 70 s: seat is Expert (D13), your name stays, you
   regain control at once on return (AD27), final result is yours.
4. **Rejoin after the game ended (M, F small).** Finish a game, close tab, reopen `/game` or the old join
   link. -> Per D50: no error screen, notice "This game has ended" and a Home button; you are not re-seated;
   remembered room cleared; no XP awarded twice (exactly one `games` row).
5. **Slow network, 500 ms latency + 2% loss (M).** Play a round; double-click a card; tap Pass twice.
   -> One play only; illegal-card message appears once; ring ends within 1 s of the server deadline; no
   frozen spinner after packet loss.
6. **SamehTheBot seating (A for server, M for UI).** Solo creator -> table [you, SamehTheBot, Bot 3, Bot 4]
   in waiting room, score widget, scoreboards and final standings; four humans -> none; a human leaves ->
   their seat keeps their name, Expert plays (D45).
7. **SamehTheBot never stalls (A, soak).** 50 solo games at normal timings. -> Every decision <= bot pace
   plus 1 s; zero stalls; offline game too (offline history entry written, D46).
8. **Leave then return (M).** Press Leave in round 5, open the old join link. -> "You left this game"
   (D27), no re-seat, Home works; XP is the 10 floor.
9. **Join links in bad states (M).** Open a link to: full room, started room, finished room, nonexistent id,
   while signed out. -> Each shows a specific plain message and a Home button; signed out returns to the
   link after login; never a blank page.
10. **Last-seat race (A).** Two accounts POST join for the last seat at the same instant. -> One 200, one
    "table full"; exactly four seats; both UIs consistent.
11. **Token expiry in a long game (A/M).** Sit idle (`--sit-out`) 20 min in a 30 s-turn game, then act. ->
    Socket reconnects with fresh token (AD48); no logout, no frozen table.
12. **Server restart mid-game (M).** `down.sh` then `up.sh` during round 6. -> Not restorable until R1; the
    player sees "This game was interrupted" within 15 s and can go Home; no endless reconnect banner on Home.
13. **Account deleted while others play (A for purge, M for UI).** Delete account, run purge. -> Gone from
    `/leaderboard`; their old game shows "Deleted player"; other players' history unaffected (D29).
14. **`sim_*` and fake data in a public build (M, likely bug).** Open `/leaderboard` and Home. -> No `sim_*`
    accounts (D44; the query does not exclude them today) and no hardcoded "GHORILLA / Join Next
    Championship" panels. File as a bug before the R0 sessions.
15. **Small screens (M; extends layout.spec).** 320x568, 360x640, phone landscape 667x375, iPad 768 portrait:
    play to Estimation and Play. -> Whole hand visible, PASS/CALL reachable, overlay covers only the top 65%,
    nothing needs page scroll, seat labels with 20-char names do not overlap.
16. **Language / RTL (F; interim M).** No i18n or `dir` handling exists. Interim: usernames in Arabic, mixed
    Arabic-Latin, 20 chars -> truncated cleanly in seats, scoreboard and phrase bubbles. Feature test later:
    Arabic UI -> mirrored layout, card order unchanged (cards are never mirrored), numbers readable.
17. **Phrase flood (A server, M UI).** Tap 10 phrases in 3 s. -> One bubble per 3 s (D22/D35); no UI jam.
18. **Void and multiplier display (A core, M UI).** Force round 5 void, round 6 scored (D11/D16). -> "Round
    void" for 5 s, then ×2 shown on round 6 scoreboard and round 7 back to ×1; Verify deal works on the void round (D37).
19. **Each timeout kind (A, soak `--sit-out`).** Let the timer run out in Dash, Auction, Confirm, Estimate,
    Play. -> D13 safe action each time (Continue, Pass, Confirm, lowest legal estimate not 13, lowest legal card).
20. **Club: one-person club (F).** Create club, start table alone, finish. -> History "vs bots", rank 0 games,
    hint to invite (clubs.md tests 1-2).
21. **Club: membership edges (F).** Reset code; blocked user retries; non-member joins a club table by REST;
    owner leaves with members; owner's account deleted. -> clubs.md tests 3, 6, 7, 8, 9.
22. **Club: two humans + bots (F).** A and B play with 2 bots; B leaves in round 9. -> Rank points 3/2 for a
    full game, B 0 for the left game; bots never in the table.
23. **Tournament: week points (F).** Solo player plays 5 event games. -> Best 3 counted, board matches
    tournaments.md tests 1-2; Home card matches the board.
24. **Tournament: window edge and leave (F).** Game finishing after Monday 01:00 UTC does not count; leaving
    early scores 1 point; Quick Join / club games never count (tests 4-6).
25. **Tournament: moderation (F).** Void a game by DB; deleted and `sim_*` users absent; tied players show "T-n".

First five to run: 1, 2, 3, 4, 6.
