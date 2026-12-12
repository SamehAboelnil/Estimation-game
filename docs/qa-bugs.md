# QA bugs to fix

Date: 2026-12-10. Found by playing one offline round at `http://localhost:5173/offline`
(dash, call 5♠, confirm, estimates, first trick). The engine accepted that path.
These are display bugs. Do not change scoring or `game-core` for them.

Rules for the hand and the table stay in `docs/decisions.md` and `docs/rules.md`.

## 1. Hand is sorted the wrong way

**Seen:** cards ran hearts, then spades, then diamonds, then clubs, low card first in each suit (3♥ before K♥, 2♠ before A♠).

**Expected:** spades, hearts, clubs, diamonds. Ace first inside each suit.

**Where:** `frontend/src/lib/cardSort.ts`. `sortHand` already sorts that way. `serverHandToSorted` calls `sortCardData`, which sorts hearts → spades → diamonds → clubs, two up to ace. `TableShell` renders `serverHandToSorted`.

**Fix:** make the function the table uses follow `sortHand`. Update `cardSort` tests.

## 2. Your seat sits on the left opponent

**Seen:** the names Bot and You share one face. The settings gear covers that seat’s score chips.

**Expected:** four seats, one face each. The local player is the bottom seat, clear of the hand and of the left opponent.

**Where:** `SLOT_CLASS` in `frontend/src/components/TableShell.tsx`. Index 0 (local) is `bottom` + `left`. Index 3 (left opponent) is also on the left. On a normal window they overlap.

**Fix:** place the local avatar at bottom center, above the hand, and keep the left opponent in the left slot. Check at the width of the offline table, not only a wide desktop.

## 3. The across player covers the bid keys

**Seen:** during the auction and on “You won! Confirm or raise?”, the top avatar sits on the number grid. The 3 key was under the face.

**Expected:** the bid panel, dash panel, and confirm panel are fully clickable. Avatars stay outside the panel.

**Where:** `TableShell` draws avatars and `{children}` (the panel) in the same layer. The avatar comes out on top of the panel.

**Fix:** keep the panel above the avatars, or move the top avatar so it does not intersect the panel. Confirm by clicking every number from 4 up.

## 4. Every avatar is a broken image

**Seen:** each seat shows the broken-image icon.

**Expected:** a default portrait when the player has no picture.

**Where:** `frontend/src/components/game/PlayerAvatar.tsx` renders `ImageWithFallback` with `src={avatarUrl || ""}`. Callers never pass `avatarUrl`, so the source is empty and the error image shows.

**Fix:** use a built-in default image (or initials) when `avatarUrl` is missing. Do not request an empty URL.

## 5. LAST TRICK shows four card backs before anyone plays

**Seen:** on the deal, dash, and auction screens the LAST TRICK box looks like a finished trick of face-down cards.

**Expected:** an empty box until a trick has been won. After a trick, show those four cards face up. Verified after the first trick: A♠ 4♠ 3♠ 5♠ was correct.

**Where:** `TableShell.tsx`, the `lastTrick` branch. When `lastTrick` is null it maps four `faceDown` `PlayingCard`s.

**Fix:** when there is no completed trick, show an empty placeholder, not card backs.

## 6. The outer cards of the hand are cut off

**Seen:** the leftmost and rightmost cards of the 13-card hand are sliced off the screen.

**Expected:** every card is reachable. The rightmost card is fully visible. Overlap is heavy enough that 13 cards fit the width.

**Where:** `TableShell` sets `overflow-hidden` on the table and lays the hand out with `marginLeft: clamp(-20px, -2.5vw, -12px)`. That overlap is too small, so the row is wider than the table and gets clipped.

**Fix:** increase the overlap until all 13 cards fit, and do not clip a playable card. Check by playing the leftmost and rightmost card.

## Lower severity, same pass

- **PASS looks disabled while it is legal.** In `BiddingTable.tsx` an enabled PASS uses `#333` / `#a1a1aa`, the same grey as a dead control. CALL is the only button that looks available. A legal PASS must look clickable.
- **The gear and the info button do nothing.** `TableShell` renders both with no `onClick`. Remove them until they have a destination.
- **PASS badges stay on during the play.** `playersFromView` in `frontend/src/lib/tableHelpers.ts` sets `bidState: 'passed'` whenever `info.passed` is true, including after the auction. During tricks the badge covers the avatar. Clear the PASS badge once the phase is `Playing` (keep the bid and tricks).

## Check

Reload `/offline` and play one round:

1. Hand order is spades, hearts, clubs, diamonds, ace on the left of each suit.
2. You, and the three bots, are four separate faces.
3. Every bid number that is enabled can be clicked, including those near the top avatar.
4. Avatars are not broken images.
5. LAST TRICK is empty until the first trick ends, then shows that trick face up.
6. The leftmost and rightmost cards can be played.
7. PASS is visibly enabled on your auction turn. The gear and info icons are gone. PASS badges are gone once cards are being played.
