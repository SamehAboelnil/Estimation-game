# SamehTheBot: handover

Seat name: **SamehTheBot**. He plays seat 0 in a `game-core` example; seats 1-3 are the Expert
bot (`game_core::ai::decide`). Rules and scoring always come from `game-core`.

Policy versions (written into the history):

| Version | What picks the move |
|---|---|
| `playbook-v1` | Fixed playbook, count bias +1, no in-match drift. The old bot. The LLM never mattered: the runner overrode it. Kept as the baseline and as the default move search must beat. |
| `search-v2` | Sampled-rollout search for dash, auction, confirm, estimate and every card. An optional local LLM breaks near-ties. |

## search-v2 in one paragraph

For a decision the bot samples hidden hands consistent with what seat 0 can see (own hand, cards
played, suits other seats showed void, hand sizes), pulls the samples toward hands that explain
the opponents' public dash/auction/estimate actions (Metropolis swaps; the opponents are modelled
as Expert), replays the round's public action log through the real `Game` engine, applies each
candidate action, and rolls the round out with `ai::decide` for all four seats. A candidate's value
is the mean of seat 0's real round points (`score_round`; in round 18 an optional win bonus, 0 by
default). The playbook move is kept unless another option beats it by more than `switch_margin`
(2 points). Candidates: dash/continue; calls near each trump's count plus Pass; confirm and
raise +1/+2; plain estimates within -2..+3 of the count; distinct legal cards (cards with no
unseen card between them are merged, at most 6). Super Calls are still never made. If only one
legal action exists it is played without search (decider `forced`).

### Honesty and the leak audit

The policy (`game_core::ai::sameh`) is a pure function of
`(&PlayerView, &[(Seat, Action)] round log, &Params)`. It cannot reach the real `Game`: the runner
passes only the view and the log. Its random numbers are a ChaCha stream seeded by an FNV hash of
the view (with `deal_commitment` cleared, because it derives from the deal seed) and the log. It
never sees the deal seed, the runner's Expert RNG (`0x5A3E0000 ^ deal`) or the noise RNG; rollouts
build their own RNG from the hash. Tests (`cargo test -p game-core --example sameh_the_bot`):

- `decision_ignores_hidden_hands`: games identical from seat 0's view with other seats' hidden
  cards swapped give the same view and the same options, values and choice (dash, auction,
  estimate, play).
- `seed_ignores_deal_commitment_and_depends_on_view`.
- `sampled_hidden_cards_respect_counts_voids_and_unseen`, `replaying_the_log_over_true_hands_reproduces_the_view`.

One internal shortcut: `search::shell()` builds the "round about to be dealt" game with the `pub(crate)` constructor `Game::sameh_shell` (round, opener, multiplier, scores). The policy has no I/O, threads, clock or environment access; the LLM
prompt and reply parser (`llm_prompt`, `llm_choice`) are pure, HTTP is in `sameh/llm.rs`, and the
environment variables are read only in the runner.

### LLM role

After search, options within `llm_margin` (3 points) of the chosen one (at most three) are shown to
the model as A/B/C with their expected points. A valid one-letter answer is played (decider `llm`);
anything else leaves search's choice. Every move in `rounds.jsonl` records its decider (`forced`,
`search`, `llm`, `fallback`, `playbook`) and whether the LLM changed the choice. `SAMEH_LLM=off`
turns the model off (the default policy then never makes an HTTP call).

Measured (40 paired held-out deals 5200-5239): the LLM neither helped nor hurt detectably. See
the results below. It is a bounded tie-break, not a source of strength.

## Files

| Path | Role |
|---|---|
| `game-core/examples/sameh_the_bot.rs` | Runner (matches, opponents, history, stats). |
| `game-core/src/ai/sameh/mod.rs` | `decide(view, log, params)`, `Params`, `Move`, `POLICY = "search-v2"`. Budget <= 0 is the playbook. Pure. |
| `game-core/src/ai/sameh/{search,policy,playbook,fmt}.rs` | Sampling, replay, rollouts, candidates; `near_ties`, `llm_prompt`, `llm_choice`; playbook-v1; text forms. Pure, library code (D1). |
| `game-core/examples/sameh/llm.rs` | HTTP to the local model. |
| `game-core/examples/sameh/history.rs` | `games.jsonl`, `rounds.jsonl`, `HISTORY.md` writer. |
| `game-core/examples/sameh/stats.rs` | Intervals and the paired comparison. |
| `scripts/sameh-the-bot/history/` | `games.jsonl`, `rounds.jsonl` (append-only), `HISTORY.md` (generated), plus the old `baseline-games-15-17.*`. |
| `scripts/sameh-the-bot/tuning/` | Tuning grid on deals 1000-1199 (`TUNING.md`, per-game tsv). |
| `scripts/sameh-the-bot/eval/` | Held-out, robustness, ablation, budget and LLM runs, `run-extra.sh`. |
| `scripts/sameh-the-bot/traces.jsonl`, `results.txt`, `game-core/examples/sameh_playbook.txt` | Old playbook-era files. No longer written. |

## Run

Model server (only for the LLM): llama.cpp `llama-server.exe -m qwen2.5-3b-instruct-q4_k_m.gguf
-ngl 99 -c 4096 -t 8 --host 127.0.0.1 --port 8089 -np 1`; health at `/health`. Weights are not in the
repo (`%LOCALAPPDATA%\sameh-the-bot\`). No API key and nothing leaves the machine.

Use an optimised dev profile; the team rule is no `--release`:

```text
set CARGO_PROFILE_DEV_OPT_LEVEL=2
set CARGO_TARGET_DIR=C:\Users\Sameh\sameh-target
cargo run -p game-core --example sameh_the_bot
```

| Variable | Default | Meaning |
|---|---|---|
| `SAMEH_POLICY` | `search` | `playbook` runs `playbook-v1`. |
| `SAMEH_LLM` | `on` | `off` disables the model (search only). Playbook never uses it. |
| `SAMEH_OFFSET`, `SAMEH_GAMES`, `SAMEH_STEP` | 0, 10, 1 | Deal ids offset, offset+step, ... |
| `SAMEH_THREADS` | 1 | Parallel games (forced to 1 with the LLM). |
| `SAMEH_RECORD` | 1 | `0` skips the history files (use for measurement runs). |
| `SAMEH_HISTORY_DIR` | `scripts/sameh-the-bot/history` | History location. |
| `SAMEH_OUT` | none | Per-game tsv for `SAMEH_COMPARE`. |
| `SAMEH_COMPARE=a.tsv,b.tsv` | none | Paired report of B against A, then exit. |
| `SAMEH_REGEN` | none | Rebuild `HISTORY.md` and exit. |
| `SAMEH_OPP` | `expert` | `playbook` (3x playbook-v1) or `noisy` (Expert, 15% random plays, 25% estimates +-1). |
| `SAMEH_PHASES` | all five | Comma list of phases that may search; others use the playbook (ablation). |
| `SAMEH_BUDGET` | 1.0 | Scales the sampled worlds (work budget). |
| `SAMEH_SAMPLES_PLAY/BID`, `SAMEH_SWITCH`, `SAMEH_LLM_MARGIN`, `SAMEH_MAXC`, `SAMEH_WINBONUS`, `SAMEH_INFER_BID/PLAY` | see `Params::default` | Tuning knobs. |
| `SAMEH_TIMING` | none | Print median/p95/worst decision time per phase. |
| `SAMEH_LLM_URL`, `SAMEH_LLM_MODEL` | local Qwen | Chat endpoint. |

Deal seed for deal `g`, round `r`: 32 zero bytes, `g` little-endian in the first 8, byte 8 = `r`,
byte 9 = `0x53`. The Expert seats use `ChaCha20Rng::seed_from_u64(0x5A3E0000 ^ g)`.
`playbook-v1` with the model off reproduces the old baseline exactly (deals 15-17: 316, -122, 341).

## Learning is evidence-based, nothing drifts

The old `distill` that moved the count bias after every game is removed; the count bias is the
constant +1 of `playbook-v1`. Parameters change only by a measured tuning run on deals 1000-1199
(`scripts/sameh-the-bot/tuning/TUNING.md`), and a new policy version name is used when they do.
"Improvement over time" is the per-policy-version record at the top of `HISTORY.md`. Deals
1000-1199 are tuning deals; 5000-5199 were run once, after the parameters were frozen, and must
not be used to tune. 6000-6099 and 5200-5239 are other held-out sets (robustness, ablation,
budget; LLM test).

## Measured results (seat 0 vs three Expert bots unless stated; paired on the same deals)

Held-out deals 5000-5199, one run after freezing parameters, LLM off:

| | Win rate (95% CI) | Mean score | Exact estimates | Caller made |
|---|---|---|---|---|
| `playbook-v1` | 34.2% (28.0-41.1) | 91.5 | 38.6% | 29.3% |
| `search-v2` | 96.0% (92.3-98.0) | 381.8 | 79.4% | 85.2% |

Paired: +290.3 points per game (CI +271.4 to +309.1), win rate +61.8 points (CI +54.5 to +69.0);
search won 128 deals the playbook lost, the playbook won 4 that search lost.

Deals 6000-6099 (never tuned on), paired against `playbook-v1` in the same setting:

| Setting | Playbook win / mean | search-v2 win / mean | Paired score gain (95% CI) |
|---|---|---|---|
| Opponents Expert | 33% / 95.1 | 89% / 350.3 | +255.2 (+225.8, +284.6) |
| Opponents 3x `playbook-v1` | 26% / 68.0 | 86% / 299.2 | +231.2 (+199.9, +262.4) |
| Opponents noisy Expert | 36% / 106.9 | 94% / 347.2 | +240.3 (+212.1, +268.6) |

The search still models the opponents as Expert in all three rows. Exact-estimate rate: 79.5%,
71.6%, 74.5%.

Ablation (same 100 deals, opponents Expert, gain over `playbook-v1` mean 95.1):

| Search used for | Win | Mean | Gain (95% CI) | Exact |
|---|---|---|---|---|
| everything | 89% | 350.3 | +255.2 | 79.5% |
| card play only | 96% | 325.3 | +230.2 (+204.2, +256.2) | 72.9% |
| dash, auction, confirm, estimate only | 66% | 219.0 | +123.9 (+93.9, +153.8) | 57.1% |
| estimates only | 45% | 133.5 | +38.4 (+21.1, +55.7) | 48.7% |
| dash, auction, confirm only | 49% | 170.9 | +75.8 (+48.4, +103.1) | 47.6% |

Most of the gain is card play (steering the trick count to the promise); bids and estimates add
about +25 on top of that and move the exact rate from 72.9% to 79.5%. The ablations assume the
other half is still the playbook, so they do not add up.

Budget (worlds scaled by `SAMEH_BUDGET`, single thread, opt-level 2 dev build; strength on deals
6000-6099 vs `playbook-v1`; time over 10 games, searched decisions only):

| Budget | Win | Mean | Exact | Median / p95 / worst ms: play | estimate | auction |
|---|---|---|---|---|---|---|
| 1 | 89% | 350.3 | 79.5% | 8.3 / 21.6 / 82.8 | 32.9 / 40.7 / 46.4 | 27.7 / 56.2 / 67.5 |
| 1/4 | 89% | 332.7 | 76.4% | 2.1 / 5.5 / 7.6 | 8.5 / 10.7 / 13.0 | 7.0 / 13.1 / 15.4 |
| 1/16 | 79.5% | 269.0 | 65.1% | 0.55 / 1.5 / 2.9 | 2.1 / 2.7 / 3.6 | 1.8 / 4.3 / 4.3 |

Full budget is 48 play / 64 bid worlds. Budget 1/4 is not significantly weaker than full
(-17.6 mean, CI -42.6 to +7.3); 1/16 is (-81.3). Dash and confirm cost between those. Times are
native; WASM will be slower by a factor to be measured.

LLM on vs off, 40 paired held-out deals 5200-5239 (search-v2 both):

| | Win | Mean | Exact |
|---|---|---|---|
| LLM off | 92.5% | 370.7 | 80.7% |
| LLM on | 95.0% | 388.3 | 82.2% |

Paired +17.6 points (CI -16.2 to +51.5), win rate +2.5 (CI -2.4 to +7.4). Not distinguishable
from zero. The model was consulted on 3,628 of about 6,200 searched decisions (most are
equal-value card choices), always replied with a valid letter, changed the search choice 1,482
times, mean 72 ms. Cost: 5.5 minutes for 40 games against 6 seconds without it.

Recorded games with the LLM on (all in `history/`):

| Deal | playbook-v1 (old) | search-v2 + LLM |
|---|---|---|
| 15 | 316 vs 111/79/35 win | 452 vs -10/-84/46 win |
| 16 | -122 vs 183/72/-137 loss | 485 vs 195/93/-158 win |
| 17 | 341 vs 93/-131/66 win | 284 vs -91/-127/96 win |
| 20 | n/a | 333 vs -45/109/104 win |
| 21 | n/a | 551 vs -148/-104/94 win |
| 22 | n/a | 563 vs 99/-40/-187 win |

Tuning is in `scripts/sameh-the-bot/tuning/TUNING.md`: chosen parameters are 48/64 worlds,
infer 30/10 steps, switch margin 2, 6 candidates, win bonus 0.

## Limits

- The search assumes seats 1-3 play like the Expert bot. Against the Expert it is exact; the
  robustness runs above show the lead survives weaker and noisier opponents, but nothing was
  measured against humans or against a different strong policy.
- Estimates are plain only (no Super Call); the Dash decision is searched but its separate effect was not measured.
- Held-out samples are 100-200 deals; most single-parameter differences are inside the noise.
- Do not average `traces.jsonl` (old, mixed policies) and do not tune on 5000-5239 or 6000-6099.

## In the library (D1)

The policy lives in `game_core::ai::sameh` (`decide`, `Params::with_budget`, `POLICY`); the example
imports it. After moving it and replacing the `usize` sampling with `u32`, deals 6000-6099 were
rerun once (LLM off, Expert opponents): win 89%, mean 350.3, exact 79.5%, identical game by game to
the earlier run (the `u32` change had already been in the binary that produced the first 6000-6099
numbers, so this checks the move, not a new sampling). Deals 5000-5199 were not touched.
