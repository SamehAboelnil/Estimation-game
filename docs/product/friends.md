# Friends — Phase 1 product spec (owner: PM; user request 2026-12-11, D59/D60)

Status today: nothing. No friend list, presence or invite-to-person code in `server/src`, migrations
0001-0010+, or `frontend/src` (clubs and invite links exist; they invite to a place, not a person).
Goal: add people you know, see if they are free, invite them to your table. Small on purpose.

## Stories
1. I add a friend by exact username, after a game, or with my personal link.
2. They accept or decline; I can remove or block anyone at any time.
3. I see my friends as Online, Playing or Offline.
4. From my waiting room I tap Invite on an online friend and they get a banner with Join.
5. I can appear offline and I can refuse invites.

## Rules
- Account required (guests and offline play: "Sign in to add friends").
- **Add**: (a) type the exact username (case-insensitive; no browse, no partial search, so strangers cannot
  be enumerated); (b) "Add friend" next to a human seat on the final standings (only people who sat at your
  game; bots have no button); (c) personal link `/friend/<code>`: 8-char code like club codes, "Reset link"
  invalidates the old one. Result is always a request, never an instant friendship (opening someone's link is a request).
- **Requests**: shown as a count dot on the Friends entry; Accept / Decline. Decline is silent (sender sees
  "Sent" forever until it expires after 14 days). Max 20 outgoing pending, 10 requests per hour, 100 friends.
  Requesting someone who already requested you accepts both.
- **Remove**: friendship ends both sides silently. **Block**: removes the friendship, hides me from them, and they
  can neither request nor invite; no notice; unblock in Settings. A blocked person who searches my name sees
  "Request sent" (no leak).
- **Status** (friends only, nobody else): Online = app open (server heartbeat within 2 min); Playing = seated at a
  started game ("Playing", no room or table details); Offline. No last-seen time, no game details.
  Privacy defaults: status visible to friends; one Settings switch "Appear offline"; one switch "Allow game
  invites" (on). Non-friends see nothing, ever. SamehTheBot and bots are never friends.
- **Invite to game**: only from a waiting room you are seated in with a free seat; Invite lists online,
  non-Playing friends. The friend gets an in-app banner "Layla invites you - Join / Not now" lasting 5 min or until the
  seat fills; Join seats them (private rooms accept it as an invitation, no code). Offline friends are not invited by
  push in Phase 1 (they can get the share link, see Invite sharing in D60). Max 10 invites per 10 minutes; one pending
  invite per friend and room. "Not now" is silent. Clubs and weekly games cannot be invited to (club tables are club-only).
- **Deleted/purged accounts** vanish from lists and requests (D29). Display name = username (same moderation level as
  today); no chat, no free text beyond the existing D22 phrases; no notes.
- Avatar and username show in the list (avatars.md). Empty state: "No friends yet - invite someone with your link".

## Phase 1 / Later
Phase 1: stories 1-5 above, requests/limits, block, presence, invite banner, Friends screen from Home (one
list, Requests at top). Later: push notification invites, "recent players" list, join-a-friend's-open-table button,
friends leaderboard, club invite from friend list, last seen, friend nicknames, in-app messages. Not doing: public
search, follower model, friends of friends.

## Acceptance tests
1. A requests "layla" by name; B sees a dot, Accept -> both lists show each other; Decline -> A still sees "Sent".
2. Unknown username and blocked-by username both answer "Request sent" (same time, same text).
3. B blocks A: A's requests and invites are silently dropped; A sees B as nothing; B removed from A's list.
4. Final standings: "Add friend" only beside humans who played; none beside bots or yourself.
5. Personal link: opening it as C creates a request; after Reset the old link says "Link not found".
6. Presence: B opens the app -> A sees Online within 2 min; B seated in a started game -> Playing; B "Appear offline" -> Offline.
7. Invite: A in waiting room taps Invite on online B -> banner; Join seats B; with seat full the banner vanishes;
   with "Allow game invites" off B is not listed for A.
8. Limits: the 11th request in an hour -> "Try again later"; 21st pending -> blocked; 101st friend -> "Friend list full".
9. Deleted account C disappears from A's list; pending requests with C are dropped.
10. Two tabs: accepting in one updates the other within one poll.

## Open questions
- PE: presence transport (heartbeat REST vs a WebSocket lobby channel), invite delivery (poll vs push over lobby WS).
- User (U7): is a username search by exact name acceptable for privacy? Default: yes.
