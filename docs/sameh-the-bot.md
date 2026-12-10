# SamehTheBot — handover

Seat name: **SamehTheBot**. One local small model plays seat 0. Seats 1–3 are the
existing Expert bot (`game_core::ai::decide`). This is a `game-core` example, not a
server occupant and not a frontend player. Game rules stay in `game-core`. Do not
reimplement bidding, estimates, or trick play in TypeScript.

Read this file before seating him in a test. The standing policy is **count bias +1**.
Do not copy `count_bias=2` out of an auto-saved playbook. That setting was measured
and it is worse.

## What he is

A match runner calls a local OpenAI-compatible chat server, then applies an action
the engine already accepts. The model does not choose freely.

On every decision the runner:

1. Computes one legal action from the playbook below (`instructed`).
2. Sends a short prompt whose last instruction is that exact line (`CONTINUE`,
   `DASH`, `CALL …`, `PASS`, `CONFIRM`, `RAISE n`, `ESTIMATE n`, or `PLAY AS`).
3. Parses the model's last line. A reply that is not a legal action is retried once.
4. If the parsed action is not the playbook action, the runner **plays the playbook
   action** and counts a correction.

So a match score is the playbook's score. Obedience (how often the model copied the
line) is reported separately. On the best match the model copied the line 98.6% of
the time. Treat a low obedience number as a prompt failure, not as a new strategy.

The chat call is HTTP via the `ureq` dev-dependency. No API key is used. The model
weights are not in this repo.

## Files

| Path | Role |
|---|---|
| `game-core/examples/sameh_the_bot.rs` | The runner. Policy, prompts, traces, report. |
| `game-core/examples/sameh_playbook.txt` | Standing orders for a future bot. The runner overwrites this file at the end of a run. Restore it from this document if a run replaced it. |
| `scripts/sameh-the-bot/traces.jsonl` | Append-only round log. Mixed policies. Do not average the whole file. |
| `scripts/sameh-the-bot/results.txt` | Report from the last run only. |
| `game-core/Cargo.toml` | `ureq` is a dev-dependency so the example can POST to the model. |

`scripts/sameh-the-bot/probe.txt` and `probe-log.txt` are local latency notes.
They are not part of the bot.

## How a decision is computed

Count uses `game_core::ai::eval::evaluate_hand` (the same counter as Expert):

- 1 per ace.
- 1 per king only when that suit also has its ace, or has 3 or more cards.
- Queens, jacks, and a long suit with no ace and no king add nothing.
- Trump length: if the trump suit has 5 or more cards and an ace or a king, add
  `n - 4`.
- One ruff per void side suit, capped by trump length. Honours + length + ruffs
  cannot exceed the number of trump cards.
- NoTrump: aces and counting kings only.

Then:

| Phase | Action |
|---|---|
| Dash | `DASH` only with no ace, no king, and no suit of 5 or more. Otherwise `CONTINUE`. |
| Auction | Best trump from `best_trump`. Pass when the count is under 4. Otherwise call that trump at that number, or the nearest legal call of that trump. |
| Confirm | `RAISE` by exactly 1 only when the count for the bid's trump is already higher than the bid. Otherwise `CONFIRM`. Never climb the bid. |
| Estimate | `rule_count + COUNT_BIAS`, clamped to 0..=13, snapped to the nearest **plain** estimate. Super Calls are rejected. On round 18, if this seat is behind the best other score, add 1 more. |
| Play, still short of the promise | Lead a master trump, else a side-suit master, else a low side card. Follow with the cheapest card that wins the trick, else the lowest card. |
| Play, promise already met | On lead, the lowest card that is **not** a master (a higher card of that suit is still unseen). On follow, the cheapest card that loses. If every legal card wins, the lowest. A Dash seat dumps the highest non-winning non-trump. |

`beats_trick` is true for every card when the trick is empty. The "promise already
met, and I am leading" path must not use it. An earlier duck fix did that and
changed nothing.

`COUNT_BIAS` is a process static (`AtomicI8`), default 0. If `SAMEH_BIAS` is unset
and the trace file already has misses, the runner starts at **1**. After each game,
`distill` looks at that game only. If mean `(tricks − promise)` is ≤ −0.75 it
subtracts 1 from the bias; if ≥ +0.75 it adds 1. Clamped to −2..=2. Those lesson
lines are prepended to the system prompt for the next game. They do not change the
card that is played unless the bias number changes, because the runner still
substitutes the playbook action.

## Model server (not in the repo)

Measured with Qwen 2.5 3B Instruct, Q4_K_M, served by llama.cpp `b13132` on Vulkan.

- Weights, on this machine only: `%LOCALAPPDATA%\sameh-the-bot\qwen2.5-3b-instruct-q4_k_m.gguf` (2,104,932,768 bytes).
- Official file: `https://huggingface.co/Qwen/Qwen2.5-3B-Instruct-GGUF/resolve/main/qwen2.5-3b-instruct-q4_k_m.gguf`
- Binary used: `llama-server.exe` from `llama-b13132-bin-win-vulkan-x64.zip`. The tag `v1.1.1` has no Windows binaries.
- Start:

```text
llama-server.exe -m qwen2.5-3b-instruct-q4_k_m.gguf -ngl 99 -c 4096 -t 8 --host 127.0.0.1 --port 8089 -np 1
```

Health: `GET http://127.0.0.1:8089/health` → 200. Chat: `POST http://127.0.0.1:8089/v1/chat/completions`.
The runner waits up to 120 seconds for health, then panics. Temperature 0, `max_tokens` 24.
A warm reply is about 90–100 ms. The first prompt after a cold start is several seconds.

Any other OpenAI-compatible server works if it is pointed at with `SAMEH_LLM_URL`.
Do not send the game to a hosted API from this example unless the operator has a key
and has agreed to that. This handover used no API key.

Cargo on this machine is not `%USERPROFILE%\.cargo\bin\cargo.exe`. Use:

```text
%USERPROFILE%\.rustup\toolchains\stable-x86_64-pc-windows-msvc\bin\cargo.exe
```

## Run

From the repo root, with the model server already up:

```text
set SAMEH_GAMES=10
set SAMEH_ATTEMPTS=1
set SAMEH_OFFSET=0
set SAMEH_BIAS=1
cargo run -p game-core --example sameh_the_bot
```

Rebuild after every edit to the example. A stale `target\debug\examples\sameh_the_bot.exe`
replays the previous binary and looks like a logic change did nothing.

| Variable | Default | Meaning |
|---|---|---|
| `SAMEH_GAMES` | 10 | Games in this attempt. |
| `SAMEH_ATTEMPTS` | 12 | Repeats. Stops early only if every game in the attempt is a win. |
| `SAMEH_OFFSET` | 0 | First game id. Ids `0–9` are the original deals. `10–14` are the later five. |
| `SAMEH_BIAS` | 1 when traces already contain a miss, else 0 | Added to the raw count before the estimate is snapped. **Use 1.** |
| `SAMEH_LLM_URL` | `http://127.0.0.1:8089/v1/chat/completions` | Chat endpoint. |
| `SAMEH_LLM_MODEL` | `qwen2.5-3b-instruct` | `model` field in the JSON body. |
| `SAMEH_TRACES` | `scripts/sameh-the-bot/traces.jsonl` | Append. The runner does not truncate. |
| `SAMEH_PLAYBOOK` | `game-core/examples/sameh_playbook.txt` | Overwritten at the end of each attempt. |
| `SAMEH_REPORT` | `scripts/sameh-the-bot/results.txt` | Last attempt's report only. |

Deal seed for game `g`, round `r`: 32 zero bytes, `g` as little-endian `u64` in the
first 8, byte 8 = `r`, byte 9 = `0x53`. Expert's own RNG is
`ChaCha20Rng::seed_from_u64(0x5A3E0000 ^ g)`. Same id, same cards, same Expert plays.

## Traces

One JSON object per line: `attempt`, `game`, `round`, `hand` (ASCII, `AS` `TH` …),
`trump`, `actions`, `role` (`Caller`, `With`, `Estimator`, `Dash`, or `Void`),
`promise`, `tricks`, `made`, `voided`, `points`.

Every process starts `attempt` at 1, so the file mixes policies. Filter by game id
and by where you know the bias, not by `attempt`. Games `0–9` were replayed under
bias 0, bias +1, and bias +2. Games `10–14` are the five-game run that started at
bias +1 and moved to +2 after game 12.

## Measured results

Seeds `0–9`, bias **+1**, loser-duck and non-master lead. This is the result to cite.

- Wins **5 / 10** (games 2, 6, 7, 8, 9). Mean score **+163.5**. Mean Expert seat **+56.9**.
- Exact estimates **63 / 145 = 43.4%**. Mean `|tricks − bid|` **0.81**.
- As caller, made **41.4%** of 58. Dashes declared 4, scored 3, made 3. Dash rule **129 / 129**.
- Copied the instructed line **2296 / 2328 (98.6%)**. Corrections 32. Fallbacks 0.
- Scores: g0 −30 vs 15/318/77 loss; g1 −1 vs 117/18/116 loss; g2 215 vs 7/−37/89 win; g3 88 vs 98/−86/138 loss; g4 116 vs 205/−102/91 loss; g5 136 vs 114/−48/379 loss; g6 221 vs 130/−25/106 win; g7 192 vs −1/−62/−51 win; g8 303 vs 62/−93/158 win; g9 395 vs −5/−42/22 win.

Why not 10 / 10: the five losses were opponent spikes (318, 117, 138, 205, 379).
Scoring is not zero-sum. A higher mean can still lose a table.

Other settings on the same seeds `0–9`:

| Bias | Wins | Mean score | Exact |
|---|---|---|---|
| 0 (raw `evaluate_hand`) | 1 / 10 | +103.7 | 43 / 145 = 29.7% |
| **+1** | **5 / 10** | **+163.5** | **43.4%** |
| +2 | 3 / 10 | +99.6 | 35.2% |

Bias 0 signed error `(tricks − promise)` was **+1.04** on 145 estimates
(histogram 0:43, +1:44, +2:35, +3:11, +4:2, +6:1, −1:8, −2:1). That is why the
standing order adds one trick and stops there.

The first prompt, which asked the model for a bare action index, is not this bot.
It won 0 / 10, mean −309, and dashed 129 / 130 hands. Do not put a grammar or an
index menu back.

Games `10–14` (new deals, instructions rewritten after every game, start bias +1):
**0 / 5 wins**, mean **+98.4** vs Expert seats **+106.9**, exact **28 / 70 = 40%**.
Scores: 60, 177, 32, 88, 135, all losses. After game 12 the one-game distill saw a
shortfall and raised the bias to **+2** for games 13 and 14. That is the same
setting that already lost on seeds `0–9`. Leave `SAMEH_BIAS=1` for a comparable test.
Do not let one game move the standing policy.

## How to include him in a future test

1. Start the model server and check `http://127.0.0.1:8089/health`.
2. Run the example with `SAMEH_BIAS=1`, `SAMEH_ATTEMPTS=1`, and a fresh `SAMEH_OFFSET`
   if the deals must not repeat `0–9` or `10–14`.
3. Quote wins, mean score, exact rate, dash-rule rate, and obedience from that
   process's stdout. Do not quote `results.txt` from an older run, and do not
   average `traces.jsonl` across the file.
4. He is not wired into the Axum room, the soak harness, or the browser. A table
   test that needs him has to call this example, or seat the same functions behind
   a new occupant. Empty server seats are still `SeatOccupant::Bot` (Expert), and
   the UI label for those seats is the string `Bot`.
5. `cargo test --workspace` does not run this example. It needs the model process.
   `ureq` is only a dev-dependency, so a normal library build does not link it.

## Do not

- Start another 12-attempt loop on seeds `0–9` at bias +1. It replays the same five wins.
- Use bias +2.
- File the bot's misses as product bugs unless someone asks.
- Commit a `.env`, a weight file, or an API key. None of those belong here.
