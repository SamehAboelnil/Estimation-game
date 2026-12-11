# Staff admin portal — product spec (owner: PM; D65, amended by D66)

A private web page for the few people who run Thirteen. Players never see it. It is not in Home, Profile or any menu, and it is not part of the iPhone or Android app: staff open it in a browser (a phone browser must work too). Club "admins" (D48, D51) are a different, later feature.

It answers four questions: who is on now, who is this account, what happened in a finished game, and what did staff do.

## Who is staff

- Staff are named by the operator (an allow-list outside the game). The owner is the first, one more is expected soon. There is no sign-up and no "make me admin" in the game or the portal. Losing access is fixed by the operator editing the list.
- A non-staff person gets the same result as an unknown page.
- Staff are named by the operator, and more can be added without a code change (D67). Staff sign in with their own player account plus a separate staff password (12+ characters, set at a hidden prompt), because game passwords have no length rule and Google sign-in has none. No signing in as someone else.
- Staff cannot suspend or delete a staff account, or themselves. Remove the name from the list first.

## Phase 1a (build first: enough for the closed beta)

**Now**
- Counts: Online (app open), Playing (seated at a started game), Waiting (seated at a table not started), same meaning as Friends (D59). Two more numbers: games finished today and in the last 7 days.
- A list of those people: username, avatar, status (Online, Playing, Waiting, Away), and where (Quick Join, private, club, Weekly).
- "Appear offline" (D59) hides from friends only; staff still see the person. The privacy policy says so.
- Bots are never counted as people. No cards are ever shown. No kick, no close table.

**Users**
- Find an account by exact username or exact email. The list shows username, status (active, suspended, deleted, purged), beta access. Email is shown only after opening the account, never in lists or in the staff log.
- Open account: username, email, joined date, games played, beta access, status, clubs count, and its entries in the staff log. No block list, no friend names (staff do not need who a person blocked; it is private).
- Actions, each needs a short reason and is logged:
  1. Beta access on/off (Quick Join only, D23).
  2. Suspend. The person cannot sign in or take a seat, and their session ends. If in a started game the seat follows D13 (Away, then bot after 60 s; in Weekly this makes the game uncounted by D53). They see only: "This account is suspended. Contact <support address>." Never the reason.
  3. Lift a suspension.
  4. Start deletion, only when the person asked by email (D29 path: deleted now, purged after 30 days). Needed for app-store and data-law deletion requests from someone who cannot sign in.
- Staff can never change a password, email, username, XP, coins or level, or read a password, token or OAuth id. A bad username is handled by suspending; renaming is Later.

**Staff log**
- Every action above: who, when, which account (shown as "Deleted player" once purged), action, reason. Newest first, filter by staff or account, cannot be edited or deleted in the portal. Kept 12 months. Reasons must not contain other people's personal data (hint shown on the form).

**Report a problem**
- Players get a "Report a problem" mailto link (Profile and the "This account is suspended" screen) to the support address. No in-app report form or inbox in Phase 1. This is also the store-required support contact.

## Phase 1b (right after 1a)

**Games** (finished only; live games are on Now)
- List by one player or "Weekly only" or "Voided only": when, duration, kind (Quick Join, private, club, Weekly), four seats with scores, who left early, Void mark. Open a game to see the final scoreboard players saw plus void reason. No card replay.
- Void and undo void, reason required, logged. Void stops Weekly points and club rank on the next read (tournaments acceptance 9). The row, other players' history, XP, coins and games played stay (D24). The player is not told.
- A game already uncounted by the takeover rule (D53) shows "Uncounted by rule"; staff cannot undo that.
- Only a finished game can be voided; voiding twice does nothing.

## Later

Coins, refunds, subscriptions (user-owned money); kick or close a live table; rename a username; second factor for staff sign-in; chat reports and chat history; card replay; broadcast message; charts; in-app report form; taking rewards back after a void; per-staff roles (read-only staff).

## Acceptance

1. A non-staff account opens the portal address: same as an unknown page. Home is unchanged; the app builds have no entry to it.
2. Two people have the app open, one in a started game, one waiting: Now shows Online 2, Playing 1, Waiting 1 with both names; a friend with "Appear offline" is Offline to friends and Online here.
3. Exact-email search finds one account; email is not in any list or in the log; no password, token or OAuth id is anywhere.
4. Beta off: no longer matched by Quick Join; can still create a private game (D23).
5. Suspend an account not in a game: next sign-in shows the one sentence with the support address; lift: sign-in works. During a started game the table does not stop; the seat follows D13.
6. A staff account cannot be suspended or deleted from the portal; the allow-list is not editable there.
7. Every action leaves a log row with staff username, time and reason; none of it is visible to the player.
8. Deletion started by staff leaves the account deleted at once and purged after 30 days (D29); the log then shows "Deleted player".
9. (1b) Void a finished Weekly game: points drop on next read, XP unchanged, row stays; undo brings them back; a takeover-uncounted game cannot be undone.
10. Every page is usable at 375 px width (read and act).
11. Test and `sim_*` accounts are being moved out of live data; the portal does not need to show them. If any remain, they are hidden by default and absent from player boards (D44).
