# Tuning of search-v2 (deals 1000-1199 only)

200 paired deals, seat 0 vs three Expert bots, LLM off. Every row below is "variant minus the
first search configuration" (samples 24 play / 32 bid, switch margin 2.0, no hidden-hand
inference, win bonus 0, 6 card candidates). Raw per-game rows: `tune-*.tsv`. Reproduce with
`SAMEH_COMPARE=tune-default.tsv,tune-<name>.tsv`.

Reference: playbook-v1 on the same deals: win 33.8%, mean 102.5, exact 40.3%, caller made 32.0%
(`tune-playbook.tsv`). First search configuration: win 94.0%, mean 361.1, exact 78.3%, caller
made 82.8% (`tune-default.tsv`).

| Variant | Env | Mean score diff (95% CI) | Win rate diff | Exact |
|---|---|---|---|---|
| switch margin 0 | `SAMEH_SWITCH=0` | +5.5 (-10.6, +21.6) | +0.5 | 78.4% |
| switch margin 5 | `SAMEH_SWITCH=5` | -8.9 (-24.3, +6.5) | +2.5 | 74.4% |
| 12/16 worlds | `SAMEH_SAMPLES_PLAY=12 SAMEH_SAMPLES_BID=16` | -22.1 (-41.3, -2.9) | -2.5 | 74.8% |
| 48/64 worlds | `SAMEH_SAMPLES_PLAY=48 SAMEH_SAMPLES_BID=64` | +6.9 (-9.8, +23.6) | +2.0 | 78.2% |
| infer 30/10 | `SAMEH_INFER_BID=30 SAMEH_INFER_PLAY=10` | +12.1 (-4.6, +28.7) | +1.5 | 78.6% |
| infer 80/30 | `SAMEH_INFER_BID=80 SAMEH_INFER_PLAY=30` | +9.4 (-7.5, +26.3) | +1.0 | 78.6% |
| 10 card candidates | `SAMEH_MAXC=10` | +9.2 (-8.7, +27.0) | +1.0 | 77.4% |
| win bonus 100 (round 18) | `SAMEH_WINBONUS=100` | +0.1 (-0.2, +0.5) | 0.0 | 78.4% |
| **48/64 worlds + infer 30/10** | both | **+16.6 (-0.7, +34.0)** | **+4.0 (+0.1, +7.9)** | 80.1% |

Chosen (the only row whose win-rate interval excludes zero, and the largest mean gain):
`samples_play 48, samples_bid 64, infer_bid 30, infer_play 10, switch_margin 2.0,
max_cands 6, win_bonus 0`. Its tuning-set result: win 98.0%, mean 377.7, exact 80.1%, caller
made 84.9% (`../eval/tune-final-params.tsv`).

What the table does not show: most single changes are inside the noise (a 200-game mean has a
standard error near 8 points). Fewer worlds does hurt. The switch margin, win bonus and
candidate cap were left at their defaults because no value was measurably better.
"Infer" = Metropolis swaps of hidden cards that make the three Experts' public dash, auction and
estimate actions reproducible from the sampled hands (the opponents are modelled as Expert).
