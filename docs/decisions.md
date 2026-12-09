# Decision log — single source of truth

This file overrides any conflicting text in `CLAUDE.md`. Full product spec:
https://claude.ai/artifact/LthR2dkrUgwmXjvSETPXT6 · Engineering plan:
https://claude.ai/artifact/VzcNuoZ8aZ7ipaiGwtbHZs (the repo copies are
`docs/decisions.md` and `docs/engineering-plan.md`; if they disagree, this file wins).

**Owners.** Product Manager owns D-rules and product scope. Principal Engineer owns
AD-architecture and the plan. The user owns anything marked *user* and any
disagreement the PM and PE cannot settle. New decisions are appended with an id,
date, owner and one-line rationale. Never edit an existing decision silently;
supersede it with a new entry.

---

## Game rules (canonical)

- 4 players, no partners, 52-card deck, 18 rounds. Rank 2 (low) … A (high).
- Call strength high → low: No Trump (Open) > ♠ > ♥ > ♦ > ♣.
- Highest total after round 18 wins; ties share the win.

### Rounds 1–13

1. **Deal and preview.** 13 cards each, sorted ♠ ♥ ♣ ♦ high→low. 10 s preview (UI only).
2. **Dash Call.** From the opener, in play order, each player chooses Dash Call (win zero
   tricks) or Continue. Max 2 per round. Dashers skip auction and estimation.
3. **Auction.** From the opener, in play order among non-dashers: call (4–13 + suit) that
   beats the current call, or pass. Beats = higher number, or equal number and stronger
   suit. A pass is final unless a raise reopens the auction. Ends when one caller remains.
4. **Confirm or raise** (D2). Leader confirms or raises the number (suit locked). A raise
   clears every pass and reopens the auction to all non-dashers. Repeat until Confirm.
5. **All pass** → void round (D3, D11).
6. **Estimation.** Trump fixed. Every other non-dasher, in play order from the caller,
   estimates 0..=caller's number. Equal to the caller's number = **With** (scoring label
   only, not a team). A 0 is a normal estimate (D9). Last estimator may not make the
   total 13; automatic Risk (D6).
7. **Play.** Caller leads. Must follow suit; otherwise any card. Emit Avoid when a player
   cannot follow. Highest trump wins, else highest of led suit; No Trump = highest of led
   suit. Trick winner leads.
8. **Score** after 13 tricks.

### Rounds 14–18 (color rounds)

- Preset trump: 14 No Trump, 15 ♠, 16 ♥, 17 ♦, 18 ♣.
- No Dash Call, no auction, never void. All 4 estimate 0–13 in play order from the opener;
  total ≠ 13; automatic Risk for the last estimator.
- Super Call / caller: D10.

### Scoring (D1) — multiplied by the round multiplier (D11)

| Outcome | Points |
|---|---|
| Made it exactly (any non-Dash player) | +(10 + tricks won) |
| Caller or With, made it | +10 more |
| Only non-Dash player who made it (D12) | +10 more |
| Last estimator on Risk, made it | +10 per Risk level |
| Missed (any non-Dash player) | −(tricks over or under) |
| Caller or With, missed | −10 more |
| Only non-Dash player who missed (D12) | −10 more |
| Last estimator on Risk, missed | −10 per Risk level |
| Dash Call made (0 tricks) | +25 if Over, +33 if Under |
| Dash Call missed | −25 if Over, −33 if Under |

Over = total of all estimates (caller's number included) > 13; Under = < 13.

Worked examples (×1): Caller 5♠ estimates A5 B3 C2 D4 (14), tricks A5 B4 C1 D3 →
A +35, B −1, C −1, D −1. Caller A6, B With 6, C 0, D 2, tricks A6 B6 C1 D0 → A +26,
B +26, C −1, D −2. Dash Call in an Under round, made → +33.

---

## Decisions

| ID | Owner | Decision |
|---|---|---|
| D1 | user | Jawaker score table above is the only table. No ×2 for 8+, no flat ±23. |
| D2 | user | Confirm/raise kept as a house rule. Timer expiry = Confirm. |
| D3 | user | All pass → void round: no play, no score; D11 applies. |
| D4 | user | Original brand. Codename `BRAND` constant until a trademark search (before R1). No "Pocket Estimation" text, style or assets. |
| D5 | PM | Seat 0 = host; seat index increases in play order (counterclockwise = turn passes to the right). Round 1 opener = seat 1. Later rounds: previous round's caller. After a void round: the seat after that round's opener. |
| D6 | user | Risk is automatic for the last estimator when \|total − 13\| ≥ 2. Level = floor(\|total − 13\| / 2), max 3. |
| D7 | PM | Sa'aydeh = every non-Dash player missed. Round scores 0 for everyone (Dash included); D11 applies. |
| D8 | PE | All rules, validation and scoring live in `game-core`. Clients render server state only. `frontend/src/lib/scoring.ts` is deleted (M5). |
| D9 | user | A 0 estimated after trump is known is a normal estimate (made = +10, missed = −tricks taken), not a Dash Call, and does not count toward the 2-Dash cap. |
| D10 | PM | Color rounds: only an estimate of 8+ may name a new trump. Caller = highest estimate (ties: earlier seat in play order from the opener) and leads. If the caller made a Super Call, that trump applies; otherwise the preset trump. |
| D11 | PM | Void or Sa'aydeh scores 0 and arms the next round that actually scores: ×2, or ×4 if already armed; never above ×4. A scored round uses the multiplier then resets to ×1. Color rounds cannot be void. A multiplier armed at round 18 is lost. |
| D12 | PM | Sole winner / sole loser are counted among non-Dash players only. |
| D13 | PM | Timeout = safe action, never the bot: Dash→Continue, auction→Pass, confirm→Confirm, estimate→lowest legal estimate that does not make 13, play→lowest legal card. A disconnected seat gets safe actions for its first 60 s away, then the Expert bot. The human keeps the result. |
| D14 | PM | Rating (R1, not R0): bot tables and offline games don't move rating; tie = draw; a dropped player keeps the result. |

## Architecture decisions (owner: Principal Engineer)

| ID | Decision |
|---|---|
| AD1 | `game-core` is a pure reducer: `Game::new(cfg, seed)`, `apply(seat, Action) -> Result<Vec<Event>, GameError>`, `legal_actions(seat)`, `view(seat) -> PlayerView`, `safe_action(seat)`. No I/O, no clock, no `thread_rng`. |
| AD2 | `PlayerView` contains only the seat's own hand; others' hands are counts. `Game` is never sent to clients. Bots only see a `PlayerView`. |
| AD3 | Server: one tokio task (actor) per room owning `Game`, seats, connections and the decision timer. The global map holds only `room_id → Sender`. |
| AD4 | Wire types generated from Rust with `ts-rs` into `frontend/src/types/generated/`; CI fails on drift. |
| AD5 | Per-round 32-byte seed from `OsRng`; engine shuffles with `ChaCha20Rng`; bots use their own seeded stream. Same seed + actions = same game. |
| AD6 | Offline: `game-core` compiled to WASM behind a `GameTransport` interface (M5, out of current scope). |

## Open questions

| ID | Owner | Question | Needed by |
|---|---|---|---|
| Q4 | PM | Mini and Micro lengths (10 / 5 rounds are placeholders) | R2 |
| Q5 | user | Final brand name | R1 |
| Q7 | user | Silver/Gold subscription entitlements | R2 |
| Q8 | PE | 4-player rating model | R1 |

## Log of decisions made during the build

<!-- Append: | ID | date | owner | decision | rationale | -->
| ID | Date | Owner | Decision | Rationale |
|---|---|---|---|---|
