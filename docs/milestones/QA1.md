# QA1 — Table display fixes (GitHub issues #1–#9)

Base: `52211f9` (M6 accepted). Source: QA report `docs/qa-bugs.md` (issues #1–#9), triaged in AD44.
Frontend only. **No change to `game-core`, `game-wasm`, the server or the wire types.**
Provided components (AD41) stay untouched: `PlayingCard`, `PlayerAvatar`, `HomeScreen`, `GameSetup`,
`game/GameTable.tsx`, `ui/`, and `game/figma/ImageWithFallback.tsx`. Every fix below is in our code
(`TableShell`, `BiddingTable`, `InviteTable`, `lib/*`), so no provided file needs an edit.

Gates after every task (from `frontend/`):
`npx vitest run && npx tsc --noEmit && npm run lint` (baseline: 32 files, 210 tests, all green).
After T3 and at the end also: `E2E_TRANSPORT=local npm run e2e` (both specs green, 3 consecutive runs).

Order: T1 → T2 → T3 → T4. T3 builds on T2's `TableShell` edits.

## Triage summary

| # | Verdict | Root cause (file) |
|---|---|---|
| 1 | Confirmed | `serverHandToSorted` uses `sortCardData` (♥♠♦♣, 2→A), not CLAUDE.md ♠♥♣♦ A→2 (`lib/cardSort.ts`); the unit test encodes the wrong order |
| 2 | Confirmed | `SLOT_CLASS[0]` and `[3]` both anchor left; vertical gap depends on height and closes below ~700 px; gear sits on the local seat at sm/md |
| 3 | Confirmed (auction, dash) | centre panels are static boxes; absolutely positioned avatars paint above them. Confirm/estimation modals are `zIndex: 50` and already above; the avatar only shows through their 65 % translucent backdrop |
| 4 | Confirmed | no caller passes `avatarUrl`; `src=""` → `ImageWithFallback` error icon (`TableShell`, `InviteTable`) |
| 5 | Confirmed | `lastTrick === null` branch draws four face-down cards (`TableShell`) |
| 6 | Confirmed | 13 × 104 px cards with a 12–20 px overlap = 1,112 px at ≥ 800 px wide, 1,208 px at 375 px; root is `overflow-hidden`. Also violates CLAUDE.md "~24 px visible per card". Supersedes AD42(b) |
| 7 | Confirmed (cosmetic) | enabled PASS `#333/#a1a1aa` ≈ disabled CALL `#1a1a1a/#444` (`BiddingTable`) |
| 8 | Confirmed | gear and ⓘ in `TableShell` have no handler. Remove both (supersedes AD42(c)); `game/GameTable.tsx` keeps its copy (AD41, unused) |
| 9 | Confirmed | `SeatInfo.passed` stays true after the auction; `playersFromView` gives `passed` precedence in every phase (`lib/tableHelpers.ts`) |

---

## QA1-T1 — Hand sort order (#1) · ~1 h

Files: `frontend/src/lib/cardSort.ts`, `frontend/src/tests/cardSort.test.ts`, `frontend/src/tests/PlayingTable.test.tsx` (or a TableShell test).

- One order in the codebase: `sortHand` (♠ ♥ ♣ ♦, Ace → Two).
- `serverHandToSorted(cards: Card[]): CardData[]` becomes `sortHand(cards).map(serverCardToCardData)`.
- Delete `sortCardData`, `CARD_SUIT_ORDER`, `CARD_RANK_ORDER` (no production caller; `game/GameTable.tsx`
  only imports `serverHandToSorted`, whose signature is unchanged).

Tests (rewrite `cardSort.test.ts` against `sortHand` and `serverHandToSorted`):
- suits come out Spades, Hearts, Clubs, Diamonds; colours alternate black/red/black/red;
- within a suit Ace first, Two last (`K♥` before `3♥`, `A♠` before `2♠` — the QA example);
- a full shuffled 13-card hand sorts to the expected id list; input array not mutated;
- render test: `my-hand` children's `data-testid`s are in sorted order for an unsorted `view.hand`.

## QA1-T2 — Table chrome: layers, last trick, avatars, dead buttons (#3 #4 #5 #8) · ~2 h

Files: `frontend/src/components/TableShell.tsx`, `frontend/src/components/InviteTable.tsx`,
new `frontend/src/lib/avatars.ts`, tests in `frontend/src/tests/` (new `TableShell.test.tsx`).

**Layers (#3).** One stacking order inside `TableShell`, named in a constant object at the top of the file:
felt 0 · seats 10 · centre panel 20 · extras 20 (as today) · overlay 30 · chat (own `z-20`).
- Each seat slot div gets `z-10`.
- Wrap `{children}` in
  `<div data-testid="table-center" className="absolute inset-0 z-20 flex items-center justify-center pointer-events-none [&>*]:pointer-events-auto">`.
  The pot in `PlayingTable` is `absolute left/top 50%` and still centres (same box as the parent);
  `BiddingTable`/`DashCallTable` panels are flex-centred as today. Pass-through keeps avatars under
  empty centre space clickable (none are today, but no dead zones).
- Wrap `{overlay}` in `<div data-testid="table-overlay" className="absolute inset-0 z-30 pointer-events-none [&>*]:pointer-events-auto">`
  so the bottom 35 % (hand) stays interactive (CLAUDE.md overlay rule). The modals keep their own
  `zIndex: 50` inside it; do not edit them.

**Last trick (#5).** When `lastTrick` is null/undefined, render
`<div data-testid="last-trick-empty">` with four `w-14 h-20` dashed outlines (same footprint as small
cards, so the box does not jump), no `PlayingCard`. With a trick: unchanged (four face-up
`last-trick-card`).

**Default avatar (#4).** `lib/avatars.ts`:
```ts
/** Built-in portrait used when a seat has no picture; a data: URI, so it never hits the network. */
export const DEFAULT_AVATAR_URL: string // 'data:image/svg+xml;utf8,…' simple neutral head-and-shoulders on a dark tile
```
`TableShell` and `InviteTable` pass `avatarUrl={DEFAULT_AVATAR_URL}` to every `PlayerAvatar`
(R0 has no per-user pictures; `avatar_config` rendering is out of scope). Do not edit `PlayerAvatar`.

**Dead buttons (#8).** Delete the gear and ⓘ `<button>`s and the `Settings`/`Info` imports from
`TableShell`. Leave `game/GameTable.tsx` alone (AD41). Rules stay reachable from Home → Settings.

Tests (`TableShell.test.tsx`, rendered with `tableStore` fixtures from `tests/fixtures/views`):
- no `lastTrick` → `last-trick-empty` present, zero `last-trick-card`, zero face-down card backs in the box;
  with a `CompletedTrick` → four `last-trick-card`, no `last-trick-empty`;
- every seat `img` has `src === DEFAULT_AVATAR_URL` (non-empty) — also for `InviteTable`;
- no `lucide-settings` / `lucide-info` svg in the table;
- `table-center` has `z-20` and `table-overlay` has `z-30`, seat slots `z-10` (class assertions; the
  real hit test is the T3 e2e).

## QA1-T3 — Hand fits the table; local seat on its own (#6 #2) · ~3 h

Files: `frontend/src/components/TableShell.tsx`, new `frontend/src/lib/handLayout.ts`,
new `frontend/src/hooks/useElementWidth.ts`, `frontend/e2e/helpers.ts`, new `frontend/e2e/layout.spec.ts`,
tests `frontend/src/tests/handLayout.test.ts`.

**Hand step (#6).** CLAUDE.md fan: heavy overlap (~24 px visible), rightmost card in full.
```ts
// lib/handLayout.ts
export const HAND_CARD_PX = 104        // PlayingCard full width (w-[6.5rem])
export const HAND_STEP_MAX_PX = 28     // visible strip per card when there is room
export const HAND_STEP_MIN_PX = 14     // never thinner (rank index still readable)
export const LOCAL_SEAT_RESERVE_PX = 150 // width kept for the local seat beside the hand (band >= 640 px)
/** Horizontal step between card left edges so `count` cards fit in `availablePx`. Pure. */
export function handStepPx(count: number, availablePx: number): number
// count <= 1 → 0; else clamp(floor((availablePx - HAND_CARD_PX) / (count - 1)), MIN, MAX)
/** Space the hand may use in a band of `bandPx` (subtracts the seat reserve at >= 640 px and 16 px padding). */
export function handAvailablePx(bandPx: number): number
```
- `useElementWidth(ref): number` — `ResizeObserver` on the hand band; falls back to
  `el.clientWidth || window.innerWidth` when `ResizeObserver` is missing (jsdom) or width is 0.
- In `TableShell`, `marginLeft` for card `i > 0` = `-(HAND_CARD_PX - step)` px. Keep z-index `i` (last card
  on top, shown in full), keep rotate/translateY and the dimming. Remove the `clamp(...)` margin.
- 13 cards: 440 px at the max step; fits 375 px (step ≈ 21) with the seat above the hand.

**Local seat (#2).** Render the viewer's seat outside the `SLOT_CLASS` loop, as the first flex child of
the bottom band (the band that holds the hand or the "CARDS DEALT…" text):
- `sm` and up: beside the hand on the left (`flex items-end justify-center gap-2`, seat `shrink-0`);
- below `sm`: the same node, `absolute left-1/2 -translate-x-1/2 bottom-[calc(100%+4px)] sm:static sm:translate-x-0`
  (band is `relative`) → bottom-centre just above the hand. One DOM node, CSS only, same
  `data-testid="seat-{n}"`, same props (ring, seconds, Avoid, PhraseBubble) as the other seats, `z-10`.
- `SLOT_CLASS` keeps indices 1–3 unchanged (right, across, left). The waiting table (no hand) uses the same band.

Unit tests (`handLayout.test.ts`): `handStepPx(13, 360)` = 21, `(13, 200)` = 14 (min), `(13, 1280)` = 28 (max);
`step × 12 + 104 ≤ available` whenever the min step is not hit; `count` 0/1 → 0; `handAvailablePx(639)` vs `(640)` reserve switch.

**E2E** (`frontend/e2e`, local transport):
- `helpers.ts`: `clickHandCard(page, testId)` — scans a grid of points in the card's bounding box, picks the
  first where `document.elementFromPoint` lies inside that card, `page.mouse.click`s it; throws if none.
  `playRoundToScoreboard` uses it for hand cards (centre clicks would hit the next card now). Optional
  arg `pick: 'alternate'` chooses leftmost playable, then rightmost playable, alternately.
  `assertHittable(page, testId)` — `elementFromPoint` at the element's centre is the element or a descendant.
- New `layout.spec.ts`, `/offline`, run at viewports **375×667** and **1280×650**, one round each with
  `pick: 'alternate'`. Assert:
  1. hand order: `hand-card-{Suit}-{Rank}` ids sorted ♠ ♥ ♣ ♦, Ace→Two (#1);
  2. the four `seat-*` boxes are pairwise disjoint; the local seat box does not intersect `my-hand` (#2);
  3. at the first own auction turn, every enabled `bid-num-*`, `bid-pass` passes `assertHittable`;
     same for `dash-yes`/`dash-no` on the dash turn (#3);
  4. every seat `img` has a non-empty `src` and `naturalWidth > 0` (#4);
  5. `last-trick-empty` visible and no `last-trick-card` until the first `TrickWon`; then 4 `last-trick-card` (#5);
  6. at deal, every card has a reachable point inside the viewport; the last card's box is fully inside (#6);
  7. no `svg.lucide-settings`/`svg.lucide-info` on the table (#8);
  8. while `playing-table` is visible, no `PASS` text inside it (#9; after T4).
- `game.spec.ts` (1280×720, local and server) must still pass unchanged apart from the helper.

## QA1-T4 — PASS button and PASS badge (#7 #9) · ~1 h

Files: `frontend/src/components/BiddingTable.tsx`, `frontend/src/lib/tableHelpers.ts`,
`frontend/src/tests/BiddingTable.test.tsx`, `frontend/src/tests/tableHelpers.test.ts`.

**#7.** Enabled PASS reads as a live secondary button: background `#52525b`, text `#fff`, border
`1px solid #a1a1aa`. Disabled PASS uses the disabled-CALL look (`#1a1a1a` / `#444`, `not-allowed`).
Put the two style objects in a constant; CALL unchanged.

**#9** (default pending PM-Q1). In `playersFromView`, a seat shows `passed` only while
`view.phase.type` is `Auction` or `Confirm`. From `Estimation` on: caller → `winner`; a seat with an
estimate or call → `bid`; otherwise `waiting`. Bid number, tricks and score unchanged.

Tests: PASS enabled vs disabled styles differ (`color`, `background`) and enabled ≠ disabled CALL;
`playersFromView` returns `passed` in Auction and Confirm, not in Estimation (no estimate yet → `waiting`;
with estimate → `bid`) and not in Playing; the `tricks/estimate` values are kept.

---

## Risks

- **Layer change regresses a click target** (centre wrapper is `pointer-events-none`). Mitigation:
  direct children re-enable pointer events; e2e hit tests in T3; check the phrase picker and
  Verify-deal dialog by hand once (they live outside `TableShell` or in `extras`).
- **Heavier overlap at desktop** is a visible change (84 px → 28 px strip). It follows the binding
  CLAUDE.md fan rule; if the user prefers wider strips on desktop, only `HAND_STEP_MAX_PX` changes.
- **Local seat moves** away from the position copied from the provided `GameTable` layout. `GameTable`
  itself is untouched (AD41); `TableShell` is our component (AD36). Facilitator: tell the user in the
  release note.
- E2E flake from a re-rendering hand: `clickHandCard` retries through the existing loop.

## Out of scope

Per-user avatar pictures / `avatar_config` rendering; a rules overlay in the table (R1, AD42(c));
bid-badge suit for non-callers after the auction (PM-Q2); any `PlayerAvatar` or `GameTable` edit;
landscape phone layouts.
