# Principal engineer feedback — R0

Date: 2026-12-10. Branch: `feat/r0-m0-m4`.
Rules stay in `docs/decisions.md`. This note is the review of what was built.
The soak numbers cited here are the ones already recorded in `docs/engineering-plan.md`. They were not re-run for this review.

## Verdict

M0 through M6 are accepted. R0 is not shipped.

Do not start R1 work, and do not refactor the room actor, before the 20 human games. The items under "Before R1" wait until that gate is done.

## Accepted

- `game-core` is the only rules engine: `apply`, `legal_actions`, `view`, `safe_action`. No clock, no `thread_rng`. Golden fixtures and property tests stay the proof.
- A client receives `PlayerView` for one seat: own hand, card counts for the others. Never send `Game`.
- The UI enables actions from `view.legal_actions` only. `frontend/src/lib/scoring.ts` stays deleted. Do not compute points in TypeScript.
- A connected timeout applies `safe_action` (Continue, Pass, Confirm, lowest legal estimate, lowest legal card). The Expert bot takes a seat only after 60 seconds disconnected. The human keeps the result.
- Commit the deal seed, reveal it at round end, audit on the client. Recorded soak: 100 bot-only games and 20 mixed games, zero stalls, zero score disputes.

## Do not claim

- A server restart or deploy does not keep a live game. The Redis action log is written and `replay` works in tests. Production never reads the log. Restoring a room is R1.
- The recorded soak is not a substitute for a person playing. The online Verify-deal click-through is still undone.

## For the human-game sessions

These are user-owned. Engineer support only:

1. Run them against Redis 7. The local Windows Redis is 3.0 and has no streams, so every action logs a failed `XADD`. Games still finish, and those errors will hide a real fault.
2. One of the 20 games must be online. Open Verify deal on a real round and record the result in `docs/engineering-plan.md`.
3. Leave the brand as the `BRAND` codename until Q5 / D4.

## Before R1, not before the beta

1. **Split `server/src/room/actor.rs` before adding restore.** It is about 1,900 lines and owns the lobby, the timer, bots, phrases, and saving the finished game. Room restore from the action log is a new module, not another branch inside `run`.
2. **Keep `LocalHost` a pacing copy only.** Offline play must keep using the WASM `game-core`. Any timing change (bot delay, trick pause, next-round pause, phrase cooldown) lands in both `server/src/room/actor.rs` and `frontend/src/transport/localHost.ts`, with the fake-clock tests updated.
3. **Make `cargo fmt --check` blocking** after one format pass. rustfmt is not installed locally today, so CI allows format drift (AD7).
4. **Fix or delete the repo-root `.env`.** It has a stale `DATABASE_URL`. Server tests read `server/.env`. Do not print either file.

## Leave alone

Rating, Mini, Micro, Couple, the store, ads, and subscriptions stay out of this branch. Silver/Gold entitlements are still Q7. The 4-player rating model is still Q8.
