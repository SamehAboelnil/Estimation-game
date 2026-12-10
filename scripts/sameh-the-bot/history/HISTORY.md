# SamehTheBot history

Generated from `games.jsonl` and `rounds.jsonl` (append-only). Do not edit by hand.
Cards: S spades, H hearts, D diamonds, C clubs, T ten. Move tags: `s` search, `l` LLM, `f` forced, `b` fallback, `p` playbook, none = fixed rule.
Imported rows (policy `playbook-v1`, games 15-17) come from `baseline-games-15-17.md`, which has their rounds.

## Record by policy version

| Policy | Games | Wins | Ties | Win rate | Mean score | Mean opponent | Exact estimates | Caller made |
|---|---|---|---|---|---|---|---|---|
| playbook-v1 | 3 | 2 | 0 | 67% | 178.3 | 41.2 | n/a (0/0) | n/a (0/0) |
| search-v2 | 6 | 6 | 0 | 100% | 444.7 | -8.8 | 82% (51/62) | 91% (30/33) |

## Games in order

| # | Date (UTC) | Deal | Policy | LLM | SamehTheBot | Opponents | Result |
|---|---|---|---|---|---|---|---|
| 1 | 2026-12-10T09:01:00Z | 15 | playbook-v1 | on | 316 | 111, 79, 35 | win |
| 2 | 2026-12-10T09:01:00Z | 16 | playbook-v1 | on | -122 | 183, 72, -137 | loss |
| 3 | 2026-12-10T09:01:00Z | 17 | playbook-v1 | on | 341 | 93, -131, 66 | win |
| 4 | 2026-12-10T09:26:44Z | 15 | search-v2 | on | 452 | -10, -84, 46 | win |
| 5 | 2026-12-10T09:26:51Z | 16 | search-v2 | on | 485 | 195, 93, -158 | win |
| 6 | 2026-12-10T09:26:59Z | 17 | search-v2 | on | 284 | -91, -127, 96 | win |
| 7 | 2026-12-10T09:27:08Z | 20 | search-v2 | on | 333 | -45, 109, 104 | win |
| 8 | 2026-12-10T09:27:15Z | 21 | search-v2 | on | 551 | -148, -104, 94 | win |
| 9 | 2026-12-10T09:27:23Z | 22 | search-v2 | on | 563 | 99, -40, -187 | win |

## Game 20261210T092644Z-d15-search-v2: deal 15, search-v2, LLM on, 452 to -10/-84/46, win

| Round | Hand dealt | Trump | Role | Promised | Won | Points | Running | Moves |
|---|---|---|---|---|---|---|---|---|
| 1 | KS QH TH 8H 7H 3H KC QC JC 8C 5C 8D 5D | Hearts | Dash | 0 | 1 | 0 | 0 | DASH`s` TH`l` KS`f` QH`l` 8D`l` KC`l` 8H`l` 5D`f` QC`l` 7H`s` 5C`l` 8C`f` JC`s` 3H`f` |
| 2 | JS 7S 4S AH 5H KC 8C 2C KD QD 9D 6D 4D | Clubs | Caller | 4 | 4 | 48 | 48 | CONTINUE`s` CALL 4 Clubs`s` CONFIRM`s` 4S`l` 5H`l` 7S`s` JS`f` 8C`l` AH`f` QD`l` KD`l` 2C`s` KC`l` 4D`f` 6D`f` 9D`f` |
| 3 | 6S 3S QH TH 9H 3H 7C 5C QD 8D 7D 6D 4D | Spades | Dash | 0 | 0 | 33 | 81 | DASH`s` 3S`l` QD`s` 7C`l` 5C`f` 9H`l` 6S`f` QH`s` TH`l` 3H`l` 8D`f` 7D`f` 6D`f` 4D`f` |
| 4 | AS KS 3S AH 9H 4H 2H AC JC 3C 6D 4D 2D | Hearts | Caller | 5 | 5 | 35 | 116 | CONTINUE`s` CALL 5 Hearts`s` CONFIRM`s` 2H`l` 4D`l` 4H`s` JC`s` KS`l` AS`l` 2D`l` 3S`f` AC`s` AH`s` 9H`s` 3C`s` 6D`f` |
| 5 | KS JS 7S 6S 3S TH 6H 4H QC TC 3C 6D 5D | NoTrump | Dash | 0 | 1 | -33 | 83 | DASH`s` 4H`l` 6D`f` QC`l` 5D`f` TC`s` TH`s` KS`l` JS`l` 6H`f` 3C`l` 7S`f` 6S`f` 3S`f` |
| 6 | KS 3S 2S AH 8H 5H 3H AC KC JC AD JD 5D | Diamonds | Caller | 5 | 5 | 25 | 108 | CONTINUE`s` CALL 5 Diamonds`l` CONFIRM`s` 5H`l` JC`l` 2S`l` 3H`l` KC`f` AC`l` KS`l` JD`s` AD`s` 3S`l` 8H`s` 5D`f` AH`f` |
| 7 | JS KH QH 3H 2H TC 9C 7C 5C 4C KD 6D 2D | - | Void | - | - | 0 | 108 | CONTINUE`l` PASS`f` |
| 8 | 7S 4S AH QH 8H 3H KC 8C 2C AD 8D 7D 6D | NoTrump | Caller | 4 | 4 | 68 | 176 | CONTINUE`s` CALL 4 NoTrump`s` CONFIRM`s` 8H`l` 7S`l` 3H`s` 8C`s` 6D`s` 2C`s` 4S`f` 7D`s` QH`s` AD`s` AH`l` KC`s` 8D`f` |
| 9 | QS JH 9H 8H 6H 7C 6C 4C KD QD 8D 6D 2D | Spades | Dash | 0 | 0 | 0 | 176 | DASH`s` QS`f` JH`l` 6D`l` 9H`l` KD`l` QD`l` 4C`l` 7C`f` 6C`f` 2D`s` 8D`f` 8H`f` 6H`f` |
| 10 | 3S KH 5H 4H JC 7C 4C 3C AD KD 6D 5D 2D | Diamonds | Caller | 4 | 4 | 68 | 244 | CONTINUE`s` CALL 4 Diamonds`s` CONFIRM`s` 3S`s` KD`s` 4H`l` 3C`l` 2D`l` KH`l` 5D`s` AD`s` 6D`l` 5H`l` JC`l` 4C`f` 7C`f` |
| 11 | KS JS TS 9S QH JH 7H 5H 6C 5C 3C JD 3D | - | Void | - | - | 0 | 244 | CONTINUE`l` PASS`f` |
| 12 | KH QH JH 7H 4H 2H 7C 6C 2C AD QD JD 6D | Spades | Dash | 0 | 0 | 66 | 310 | DASH`l` JH`l` KH`s` 2C`l` AD`s` JD`s` QD`s` 7H`s` 4H`f` 6D`f` 7C`f` 6C`f` QH`f` 2H`f` |
| 13 | JS 9S 5S QH 8H 7H 7C 3C 2C 7D 6D 5D 3D | NoTrump | Dash | 0 | 0 | 33 | 343 | DASH`s` JS`l` QH`l` 7D`s` 7C`l` 8H`f` 3C`f` 9S`l` 5S`f` 6D`f` 7H`f` 2C`f` 5D`f` 3D`f` |
| 14 | KS QS 9S 3S KH QH 7H AC KC TC 6C 5C TD | NoTrump | Caller | 6 | 6 | 26 | 369 | ESTIMATE 6`l` QH`l` 3S`s` 9S`s` AC`l` KS`l` KH`l` KC`l` QS`s` TD`s` TC`l` 7H`l` 5C`f` 6C`f` |
| 15 | AS KS 8S 5S AH TH 9H 5H 2C AD 5D 3D 2D | Spades | Caller | 5 | 5 | 35 | 404 | ESTIMATE 5`s` 5S`l` 2C`f` 5H`l` AH`s` 5D`l` 8S`l` 9H`l` TH`l` AD`s` AS`l` KS`l` 2D`f` 3D`f` |
| 16 | KS TH 9H KC QC 6C 3C AD KD QD 7D 5D 4D | Hearts | Estimator | 3 | 3 | 13 | 417 | ESTIMATE 3`l` KS`f` QC`l` 9H`f` 7D`l` TH`l` 3C`l` QD`s` KC`s` 4D`l` 5D`l` 6C`f` KD`f` AD`f` |
| 17 | AS KS TS 9S 7S 5S 3S 6H 4H 7C AD 4D 3D | Diamonds | Caller | 3 | 3 | 23 | 440 | ESTIMATE 3`s` AD`l` 7C`l` 3D`l` AS`s` 3S`l` 4D`f` 5S`l` 4H`l` 7S`l` 6H`f` 9S`f` TS`f` KS`f` |
| 18 | 6S 2S 9H 8H 2H 9C 7C 6C KD QD JD TD 7D | Clubs | Estimator | 2 | 2 | 12 | 452 | ESTIMATE 2`l` 2S`l` 6S`f` 6C`l` 7D`l` 7C`l` TD`l` 9C`f` 2H`l` JD`f` 8H`l` 9H`f` QD`f` KD`f` |

## Game 20261210T092651Z-d16-search-v2: deal 16, search-v2, LLM on, 485 to 195/93/-158, win

| Round | Hand dealt | Trump | Role | Promised | Won | Points | Running | Moves |
|---|---|---|---|---|---|---|---|---|
| 1 | KS QS 5S 2S AH QH JH KC TC 7C 6C 4C TD | - | Void | - | - | 0 | 0 | DASH`l` |
| 2 | 9S AH KH QH KC TC 6C 4C 2C AD 9D 8D 7D | Clubs | Caller | 7 | 7 | 74 | 74 | CONTINUE`s` CALL 6 Clubs`l` RAISE 7`s` CONFIRM`s` KC`s` 4C`l` AD`s` QH`l` TC`l` AH`s` KH`l` 7D`l` 8D`f` 9D`f` 2C`s` 9S`f` 6C`f` |
| 3 | AS 9S 4S QH 9H 8H 7H 5H AC 7C 5C QD TD | Diamonds | Estimator | 3 | 3 | 13 | 87 | CONTINUE`s` PASS`f` ESTIMATE 3`l` QD`l` TD`f` 9S`l` 4S`l` 5H`l` 5C`l` 7C`l` QH`s` AC`l` AS`s` 7H`f` 8H`f` 9H`f` |
| 4 | 8S 5S AH QH TH 9H 5H 4H TC 6C 4C KD 6D | - | Void | - | - | 0 | 87 | DASH`s` |
| 5 | QS KH 9H 5H KC QC JC 3C 2C AD TD 5D 3D | - | Void | - | - | 0 | 87 | DASH`l` |
| 6 | JS TS KH QH 9H 8H 7H 5H AC QC JC TC 8C | Spades | Estimator | 3 | 3 | 52 | 139 | CONTINUE`s` CALL 5 Clubs`s` PASS`s` ESTIMATE 3`l` TS`f` JS`f` QH`s` TC`s` 5H`l` KH`s` 7H`f` 8H`f` JC`s` AC`l` 9H`s` 8C`f` QC`f` |
| 7 | 9S 2S JH 3H QC JC 2C KD QD JD 7D 3D 2D | Hearts | Dash | 0 | 0 | 33 | 172 | DASH`s` JH`s` QC`s` JC`s` 3H`f` 9S`s` KD`l` 2S`f` 3D`l` 2C`f` 2D`l` QD`l` JD`l` 7D`f` |
| 8 | TS 4S 3S JH 8H TC 7C 6C QD JD 9D 7D 4D | Clubs | Dash | 0 | 0 | 0 | 172 | DASH`s` TC`l` JH`l` 8H`f` QD`l` TS`l` 4D`s` JD`l` 4S`f` 9D`s` 7D`f` 7C`f` 3S`f` 6C`f` |
| 9 | TS 9S 8S 7S 9H 7H 5H AC 9C 8C KD QD 7D | Diamonds | Estimator | 3 | 3 | 26 | 198 | CONTINUE`s` PASS`f` ESTIMATE 3`l` QD`l` 5H`l` 7H`l` 7S`f` 8S`f` 9S`f` 7D`s` 9H`f` AC`l` KD`l` TS`s` 8C`f` 9C`f` |
| 10 | KS 7S 5S QH 6H 2H AC 8C 7C 2C JD TD 3D | - | Void | - | - | 0 | 198 | DASH`l` |
| 11 | 7S 4S 3S 2S AH KH 8H KC 8D 7D 6D 4D 2D | - | Void | - | - | 0 | 198 | CONTINUE`s` PASS`f` |
| 12 | 5S 4S 2S JH TH KC QC 8C 7C 4C AD 7D 5D | Clubs | Caller | 4 | 5 | 0 | 198 | CONTINUE`s` CALL 4 Clubs`s` CONFIRM`s` AD`s` QC`s` TH`f` 5D`f` 2S`l` 4S`f` JH`f` KC`l` 4C`s` 7D`s` 5S`f` 7C`f` 8C`f` |
| 13 | 3S TH 9H 5H 4H 2H 7C 6C 4C JD 4D 3D 2D | Spades | Dash | 0 | 0 | 0 | 198 | DASH`s` 3S`f` 4C`l` 7C`f` TH`s` 9H`l` 5H`s` 2D`l` 2H`l` 4D`s` 6C`f` 4H`l` 3D`f` JD`f` |
| 14 | AS KS 9S 6S AH QH 9H 3H KC 9C 3C 9D 2D | NoTrump | Caller | 5 | 5 | 180 | 378 | ESTIMATE 5`s` 6S`s` 9H`s` 3C`l` 2D`s` 9D`f` 3H`s` KS`s` AS`l` 9S`s` AH`s` 9C`s` QH`l` KC`f` |
| 15 | KS JS TS 4S TH 3H JC 9C 3C KD QD 7D 3D | Spades | Caller | 4 | 4 | 24 | 402 | ESTIMATE 4`l` QD`l` TH`l` 4S`l` 3C`l` 9C`s` JC`f` 3H`f` KD`s` 7D`l` 3D`f` TS`f` KS`f` JS`f` |
| 16 | AS KS 9S KH TH 9H 7H KC 5C 3C KD 8D 7D | Hearts | Caller | 5 | 5 | 35 | 437 | ESTIMATE 5`s` KC`l` KD`s` 9H`l` 9S`s` KS`l` AS`l` TH`l` 7H`s` 7D`f` 3C`f` 5C`f` 8D`f` KH`f` |
| 17 | AS TS 4S JH 8H 6H TC 6C 5C KD TD 9D 5D | Diamonds | Caller | 4 | 4 | 24 | 461 | ESTIMATE 4`l` JH`l` TC`l` 5C`f` 4S`s` 6C`f` TS`l` KD`l` 5D`l` AS`f` 9D`l` 8H`l` TD`s` 6H`f` |
| 18 | 9S 5S 4S AH TH 5H QC 8C 5C 3C KD JD TD | Clubs | Caller | 4 | 4 | 24 | 485 | ESTIMATE 4`s` TH`l` 3C`l` 5C`l` 4S`l` 9S`l` TD`l` 5S`f` AH`s` 8C`l` QC`l` KD`s` 5H`s` JD`f` |

## Game 20261210T092659Z-d17-search-v2: deal 17, search-v2, LLM on, 284 to -91/-127/96, win

| Round | Hand dealt | Trump | Role | Promised | Won | Points | Running | Moves |
|---|---|---|---|---|---|---|---|---|
| 1 | TS 8H 5H 4H KC JC 9C 6C 9D 8D 4D 3D 2D | Diamonds | Dash | 0 | 0 | 33 | 33 | DASH`s` 9D`l` 8D`l` 4D`f` 3D`f` 2D`f` TS`f` 4H`l` 6C`s` 8H`l` 9C`s` 5H`f` KC`f` JC`f` |
| 2 | AS QS 9S 4S 2S 7H 9C 5C AD JD TD 7D 3D | - | Void | - | - | 0 | 33 | DASH`s` |
| 3 | AS QS 7S 4S 4H QC TC 7C 6C 4C AD 5D 3D | Hearts | Estimator | 3 | 3 | 26 | 59 | CONTINUE`s` PASS`f` ESTIMATE 3`s` 4H`f` 3D`l` 7S`l` 5D`s` 4S`s` 4C`l` QS`s` 6C`l` 7C`l` QC`s` AD`l` TC`s` AS`f` |
| 4 | QS JS 3S KH 8H 6H 5H JC 6C KD 8D 7D 6D | Clubs | Estimator | 3 | 2 | 0 | 59 | CONTINUE`l` PASS`f` ESTIMATE 3`s` JC`l` 6C`f` 5H`l` 8H`l` 6D`l` KH`s` 7D`l` 3S`s` JS`f` QS`s` 6H`f` 8D`l` KD`f` |
| 5 | JS TS 9S 8S 4S 3S QC 7C 5C AD KD 5D 2D | Clubs | Dash | 0 | 1 | -66 | -7 | DASH`s` QC`s` AD`s` 5D`l` 7C`f` 2D`s` KD`s` 3S`s` 4S`l` JS`s` TS`s` 5C`f` 8S`f` 9S`f` |
| 6 | KS TS 2S 8H 7H AC KC QC 8C 3C QD 5D 4D | Hearts | Caller | 4 | 4 | 34 | 27 | CONTINUE`l` CALL 4 Hearts`l` CONFIRM`s` 4D`s` 3C`l` 5D`l` QD`f` 7H`f` TS`l` 8H`l` QC`l` AC`l` KC`l` 2S`s` KS`f` 8C`f` |
| 7 | KS QS 9S 7S JH 7H AC KC 7C 6C 5C AD QD | NoTrump | Caller | 5 | 5 | 35 | 62 | CONTINUE`s` CALL 5 Diamonds`l` CALL 5 NoTrump`s` CONFIRM`l` JH`l` QD`s` QS`l` 7H`f` 5C`l` KC`s` AC`l` KS`l` 7S`l` 9S`s` 6C`s` 7C`s` AD`f` |
| 8 | KS TS 9S 8S 4S AH JC 7C 5C 3C QD 4D 3D | Spades | Caller | 4 | 4 | 24 | 86 | CONTINUE`s` CALL 4 Spades`s` CONFIRM`s` AH`l` JC`l` KS`s` 3D`l` 4D`s` QD`f` 4S`l` 5C`l` 8S`s` 3C`l` 7C`f` 9S`f` TS`f` |
| 9 | QS TS 7S 6S AH JH 7H 6H 7C 4C 2C TD 9D | Spades | Dash | 0 | 3 | 0 | 86 | DASH`l` TD`f` QS`s` 4C`l` 7C`l` 2C`f` JH`l` 7H`l` 6H`f` TS`s` AH`l` 6S`s` 7S`l` 9D`f` |
| 10 | KS TH 6H 5H 2H JC 9C 2C KD JD TD 9D 8D | - | Void | - | - | 0 | 86 | CONTINUE`s` PASS`f` |
| 11 | 7S 4S 2S 9H 4H 2H JC 7C 4C AD 5D 3D 2D | Hearts | Dash | 0 | 0 | 0 | 86 | DASH`s` JC`s` 7C`s` 2S`l` 7S`l` 2H`l` 3D`s` 4C`f` 9H`s` 4H`f` 5D`s` 4S`f` 2D`l` AD`f` |
| 12 | JS 7S 6S 2S AH QH 4H 3H 9C 7C AD 5D 3D | Diamonds | Estimator | 3 | 3 | 92 | 178 | CONTINUE`s` PASS`f` ESTIMATE 3`s` 2S`s` 9C`l` 3D`l` 7C`f` AH`s` AD`l` QH`s` 3H`f` JS`s` 4H`f` 5D`s` 6S`f` 7S`f` |
| 13 | 8S 5S 3S QH 8H 6H 5H 2H AC KC QC 8D 5D | - | Void | - | - | 0 | 178 | CONTINUE`s` PASS`f` |
| 14 | AS KS 4S 3S QH JH 9H 8H 7H 2H AC KD 5D | NoTrump | Caller | 4 | 4 | 48 | 226 | ESTIMATE 4`s` 5D`s` JH`l` KD`f` AC`f` 7H`s` 3S`s` 2H`l` KS`s` AS`s` QH`s` 4S`s` 8H`f` 9H`f` |
| 15 | AS KS 5S 3H 2H KC JC 8C 7C 5C AD 9D 5D | Spades | Caller | 4 | 4 | 24 | 250 | ESTIMATE 4`l` 5C`l` 7C`l` AD`l` KC`l` 5S`l` 9D`l` 2H`f` 3H`f` 5D`f` KS`l` AS`l` 8C`f` JC`f` |
| 16 | AS KS 9S 5S 4S 4H 7C 6C 3C KD TD 6D 3D | Hearts | Estimator | 2 | 2 | 22 | 272 | ESTIMATE 2`l` KD`l` 3C`l` 6C`f` 9S`l` 4H`f` 4S`l` TD`s` AS`s` 3D`l` 7C`f` 5S`l` KS`l` 6D`f` |
| 17 | TS 8S 7S 4S 3S KH JH 7H 2H 3C JD 7D 3D | Diamonds | Estimator | 2 | 3 | -1 | 271 | ESTIMATE 2`l` TS`l` JH`l` JD`l` 3C`f` 3D`l` 7D`l` 2H`l` 3S`f` KH`l` 7H`l` 4S`f` 7S`f` 8S`f` |
| 18 | JS 9S KH 7H 7C 4C 2C AD KD QD JD 4D 2D | Clubs | Estimator | 3 | 3 | 13 | 284 | ESTIMATE 3`l` 2C`l` JS`l` 7H`l` 9S`f` 4C`l` JD`l` 7C`f` 2D`l` QD`s` KH`l` AD`s` 4D`s` KD`f` |

## Game 20261210T092708Z-d20-search-v2: deal 20, search-v2, LLM on, 333 to -45/109/104, win

| Round | Hand dealt | Trump | Role | Promised | Won | Points | Running | Moves |
|---|---|---|---|---|---|---|---|---|
| 1 | 9S 6S 4S 2S TH 4H 2H 6C 5C 3C TD 6D 5D | - | Void | - | - | 0 | 0 | DASH`s` |
| 2 | QS 8S 5S 5H KC QC JC 7C 5C 3C KD TD 2D | Spades | Dash | 0 | 0 | 66 | 66 | DASH`s` QS`s` 5S`l` 8S`f` KD`l` 5H`f` TD`s` KC`l` QC`l` 2D`f` 3C`l` 5C`l` 7C`s` JC`f` |
| 3 | AS 9S 7S 3S QH 8H 6H 4H 3H KC KD 8D 4D | - | Void | - | - | 0 | 66 | CONTINUE`l` PASS`f` |
| 4 | JS TS 2S JH 9H 6H AC 9C 6C 3C JD 8D 4D | Hearts | Dash | 0 | 1 | 0 | 66 | DASH`s` JS`s` TS`s` 9H`l` JD`s` 9C`l` 6C`l` 8D`l` 3C`s` JH`s` 2S`f` 4D`l` 6H`f` AC`f` |
| 5 | 7S 2S AH KH 9H 8H 7H 3H 2H AC 7C 2C TD | - | Void | - | - | 0 | 66 | DASH`s` |
| 6 | QS 9S 4S QH 8H 7H 4H 2H AC 5C KD 7D 3D | Hearts | With | 5 | 3 | 0 | 66 | CONTINUE`s` PASS`f` ESTIMATE 5`s` 2H`l` 7H`s` 3D`s` 4H`s` 4S`s` 9S`s` AC`s` 7D`l` QS`f` QH`l` 5C`s` KD`f` 8H`f` |
| 7 | KS JS 9S 2S QH TH 9H TC AD QD JD 8D 6D | Hearts | Estimator | 4 | 4 | 96 | 162 | CONTINUE`s` PASS`f` ESTIMATE 4`s` 9H`l` TC`f` 9S`l` JS`s` QH`f` 8D`l` 2S`s` JD`s` TH`s` 6D`s` KS`f` QD`f` AD`f` |
| 8 | 4S 4H 3H 2H AC KC JC 8C 5C 4C 2C 6D 3D | Hearts | Dash | 0 | 0 | 0 | 162 | DASH`s` 4H`f` 3H`f` 2H`f` AC`l` KC`l` 4S`f` 5C`s` 6D`l` 8C`f` 3D`f` JC`f` 4C`f` 2C`f` |
| 9 | QS JS 8S AH JH 9H 4H QC JC TC JD 9D 7D | - | Void | - | - | 0 | 162 | CONTINUE`s` PASS`f` |
| 10 | QS JS 6S 8H 5H KC 6C 4C 2C KD TD 8D 6D | Hearts | Estimator | 3 | 2 | -4 | 158 | CONTINUE`s` PASS`f` ESTIMATE 3`s` 5H`l` 2C`l` 6D`l` JS`l` 8H`f` 6S`s` KD`l` TD`s` KC`s` QS`s` 4C`f` 8D`l` 6C`f` |
| 11 | TS 6S 4S 6H 3H KC QC TC 9C 5C 3C AD 9D | Hearts | Estimator | 2 | 2 | 32 | 190 | CONTINUE`l` PASS`s` ESTIMATE 2`s` 3H`l` 6H`f` AD`l` QC`l` 6S`l` 5C`l` 4S`f` 3C`s` 9C`s` KC`s` TC`s` 9D`f` TS`f` |
| 12 | AS JS 9S 4S KH 6H 2H AC TC 6C AD 8D 4D | Spades | Caller | 5 | 5 | 25 | 215 | CONTINUE`s` CALL 5 Spades`l` CONFIRM`l` 4S`l` KH`s` AS`f` AC`s` 8D`l` TC`s` AD`s` JS`l` 9S`l` 6H`l` 2H`f` 6C`l` 4D`f` |
| 13 | AS QS JS 5S 2S QH 5H AC 7C 6C QD 7D 2D | Spades | Caller | 5 | 5 | 25 | 240 | CONTINUE`l` CALL 4 Spades`l` RAISE 5`s` CONFIRM`s` AS`l` 5H`l` 2S`l` QH`f` 6C`l` JS`l` QS`l` 7C`l` QD`l` 2D`l` 7D`l` 5S`s` AC`f` |
| 14 | QS 7S 6S 5S 4S QH 5H 3H KC JC 5C QD 5D | NoTrump | Caller | 3 | 3 | 23 | 263 | ESTIMATE 3`s` 5D`l` QH`s` JC`l` 5C`s` 4S`s` 5S`s` 3H`l` QD`f` KC`l` QS`s` 5H`s` 6S`f` 7S`f` |
| 15 | 7H 6H 3H 2H AC JC 6C 5C 2C AD TD 7D 5D | Spades | Estimator | 2 | 1 | -1 | 262 | ESTIMATE 2`l` 2H`l` 7D`l` 3H`l` TD`l` 6H`f` 5D`l` AD`f` AC`s` 7H`l` JC`s` 2C`f` 5C`f` 6C`f` |
| 16 | 8S 7S 2S AH 7H 6H 4H 2H KC QC JC 5C 5D | Hearts | Caller | 5 | 5 | 35 | 297 | ESTIMATE 5`s` 4H`l` 5D`f` 2H`l` 7S`l` 8S`l` 6H`s` JC`l` QC`l` AH`l` 5C`l` KC`s` 2S`f` 7H`f` |
| 17 | JS 9S 8S 5S 3S AH QH TH 2H AC 9C 8C 5D | Diamonds | Caller | 3 | 3 | 23 | 320 | ESTIMATE 3`l` 3S`l` AH`s` QH`l` AC`s` TH`l` 5S`l` 8C`f` 9C`f` 8S`s` 5D`f` 9S`l` JS`l` 2H`f` |
| 18 | QS TS 7S 8H 6H 2H KC JC 7C 5C AD JD 2D | Clubs | Estimator | 3 | 3 | 13 | 333 | ESTIMATE 3`l` KC`s` 5C`l` 8H`l` 2D`l` 2H`l` QS`l` 6H`f` 7C`s` JC`l` TS`l` 7S`l` JD`s` AD`f` |

## Game 20261210T092715Z-d21-search-v2: deal 21, search-v2, LLM on, 551 to -148/-104/94, win

| Round | Hand dealt | Trump | Role | Promised | Won | Points | Running | Moves |
|---|---|---|---|---|---|---|---|---|
| 1 | 4S JH 8H AC KC TC 8C 2C KD QD TD 9D 7D | Spades | Estimator | 3 | 1 | 0 | 0 | CONTINUE`s` PASS`l` ESTIMATE 3`l` 4S`f` JH`l` 9D`l` KC`l` TD`l` QD`l` 8C`l` 8H`f` KD`l` 7D`f` 2C`l` TC`l` AC`f` |
| 2 | TS 7S 5S 2S KH 8H 6H TC 8C 6C TD 8D 7D | Diamonds | Dash | 0 | 0 | 66 | 66 | DASH`l` TD`l` 8D`f` 7D`f` KH`l` 6C`l` TS`l` 8C`l` TC`f` 8H`f` 7S`f` 5S`f` 2S`f` 6H`f` |
| 3 | 8S 6S KH 9H 8H 7H 6H 4C 3C KD 6D 3D 2D | Spades | Dash | 0 | 0 | 0 | 66 | DASH`l` 6S`l` 6H`l` 8S`f` KD`l` KH`l` 9H`l` 3D`f` 6D`f` 8H`f` 2D`f` 7H`f` 4C`f` 3C`f` |
| 4 | QS 7S 4S KH 8H 5H QC 9C 8C 3C 2C AD JD | - | Void | - | - | 0 | 66 | CONTINUE`s` PASS`f` |
| 5 | AS 7S 4S 2S AH TH 7H 6H 9C 8C 4C KD 8D | - | Void | - | - | 0 | 66 | CONTINUE`s` PASS`f` |
| 6 | QS 9S KH QH 9H 4H 3H 8C 7C 5C AD 8D 4D | Clubs | Estimator | 3 | 3 | 92 | 158 | CONTINUE`s` PASS`l` ESTIMATE 3`s` 5C`l` 7C`f` 8C`f` 9S`s` QS`f` QH`s` AD`s` KH`s` 4D`s` 9H`l` 3H`l` 8D`f` 4H`f` |
| 7 | KS QS 2S 4H 3H JC TC 7C 2C KD JD 6D 2D | - | Void | - | - | 0 | 158 | CONTINUE`s` PASS`f` |
| 8 | KS 8S 7S 6S QH 8H 4H QC 6C 3C TD 6D 5D | Clubs | Dash | 0 | 0 | 66 | 224 | DASH`s` QC`l` 6C`l` 3C`f` QH`s` 6D`s` KS`s` 8S`f` 8H`l` 4H`f` TD`f` 7S`f` 6S`l` 5D`f` |
| 9 | KS 4S 3S 2S TH 9H 7H 6H AC QD TD 4D 3D | Hearts | Estimator | 4 | 3 | 0 | 224 | CONTINUE`s` PASS`f` ESTIMATE 4`s` 9H`l` 6H`f` QD`s` 2S`s` AC`f` 3D`l` TD`l` KS`s` 4D`l` 7H`s` TH`l` 3S`f` 4S`f` |
| 10 | KS TS 7S 2S 6H 2H KC QC TC 3C AD JD TD | NoTrump | Caller | 4 | 4 | 68 | 292 | CONTINUE`s` CALL 4 NoTrump`s` CONFIRM`s` KS`l` 2H`s` 6H`f` 7S`s` TD`l` JD`s` TS`l` QC`s` AD`s` 2S`s` 3C`l` KC`l` TC`f` |
| 11 | JS 9S 6S 5S 7H 5H 3H QC 6C 5C 8D 7D 6D | NoTrump | Dash | 0 | 0 | 0 | 292 | DASH`s` JS`l` 8D`f` 5S`l` 7D`f` 9S`s` 6S`f` 7H`l` 5H`l` 6C`s` 5C`s` 6D`f` QC`f` 3H`f` |
| 12 | QS JS 7S 4S JH TH 8H 5H 4H KC 3C AD 2D | - | Void | - | - | 0 | 292 | DASH`l` |
| 13 | JS KH 9H 8H 7H 6H 5H 2H JC 3C 9D 8D 3D | Clubs | Dash | 0 | 0 | 0 | 292 | DASH`s` JC`s` 3C`f` JS`f` 9D`s` 8D`s` KH`l` 3D`f` 2H`l` 9H`f` 8H`f` 7H`f` 6H`f` 5H`f` |
| 14 | TS 6S AH JH 9H 2H AC 7C 3C 2C 4D 3D 2D | NoTrump | With | 3 | 3 | 172 | 464 | ESTIMATE 3`s` 2H`s` 2D`f` TS`s` 6S`f` 3D`f` JH`s` AH`l` 9H`s` AC`s` 2C`l` 4D`f` 3C`f` 7C`f` |
| 15 | JS 5S 3S 4H KC JC 9C 7C 4C 3C 2C KD 6D | Spades | With | 3 | 3 | 43 | 507 | ESTIMATE 3`l` 3S`l` 4H`f` 6D`s` JS`s` KC`l` 5S`f` JC`f` KD`s` 2C`f` 3C`f` 4C`f` 7C`f` 9C`f` |
| 16 | 3S 2S AH TH 2H QC 6C 3C 9D 8D 7D 6D 4D | Hearts | Estimator | 2 | 2 | 22 | 529 | ESTIMATE 2`s` 2S`f` 3S`f` 6D`l` 4D`f` 3C`l` 7D`f` 8D`l` TH`l` AH`s` 9D`l` 6C`f` QC`f` 2H`f` |
| 17 | AS KS QS JS 9S 2S KH 2H 2C AD TD 8D 2D | Diamonds | Caller | 4 | 3 | -11 | 518 | ESTIMATE 4`l` 2C`s` KH`l` 2H`f` 2S`s` AD`l` AS`l` TD`l` 8D`l` JS`f` 2D`l` 9S`f` QS`f` KS`f` |
| 18 | KS 3S AH QH 8H 7H QC 5C QD TD 8D 5D 4D | Clubs | Caller | 3 | 3 | 33 | 551 | ESTIMATE 3`l` QC`l` 5C`f` 7H`s` KS`l` QH`l` 8D`l` TD`l` QD`s` AH`l` 8H`s` 3S`l` 4D`f` 5D`f` |

## Game 20261210T092723Z-d22-search-v2: deal 22, search-v2, LLM on, 563 to 99/-40/-187, win

| Round | Hand dealt | Trump | Role | Promised | Won | Points | Running | Moves |
|---|---|---|---|---|---|---|---|---|
| 1 | 7S KH QH JH 8H 6H QC 9C AD KD TD 8D 3D | - | Void | - | - | 0 | 0 | DASH`s` |
| 2 | QS 3S KH TH 9H AC 9C 8C 2C TD 8D 3D 2D | - | Void | - | - | 0 | 0 | CONTINUE`s` PASS`f` |
| 3 | AS KS QS JS 9S 3S 9H 6H 2H 8C 2C 9D 7D | Diamonds | Dash | 0 | 0 | 132 | 132 | DASH`s` 9D`l` 7D`f` 2H`l` 6H`s` AS`l` 8C`s` 2C`f` KS`l` 9S`l` QS`l` 3S`s` JS`l` 9H`f` |
| 4 | 9S 6S 4S 3S AH QH 9H 5H JC 6C 2C KD 4D | NoTrump | Dash | 0 | 0 | 0 | 132 | DASH`l` KD`s` JC`l` 6C`f` QH`s` 9S`l` 5H`s` 4D`f` 9H`s` AH`l` 6S`f` 2C`f` 4S`f` 3S`f` |
| 5 | KS QS 6S 3S 2S 6H QD JD 9D 8D 7D 3D 2D | Clubs | Dash | 0 | 0 | 66 | 198 | DASH`s` 6H`f` 2S`l` 3S`l` KS`s` QS`s` 7D`l` 3D`s` QD`l` 6S`l` JD`f` 9D`f` 8D`f` 2D`f` |
| 6 | KS JS 9S 2S KH 3H 2H 8C 7C AD QD JD 7D | Hearts | Caller | 4 | 3 | -11 | 187 | CONTINUE`s` CALL 4 Hearts`s` CONFIRM`s` KS`l` 2H`s` 7C`f` 8C`f` AD`l` KH`l` JD`l` QD`s` JS`l` 3H`f` 7D`l` 2S`f` 9S`f` |
| 7 | KS 8S 4S AH JH 4H KC TC 6C KD TD 9D 4D | Clubs | Caller | 4 | 4 | 24 | 211 | CONTINUE`s` CALL 4 Clubs`l` CONFIRM`s` 4S`l` KD`s` KS`l` 4H`l` KC`s` 8S`f` 9D`s` 6C`s` TC`s` AH`s` 4D`s` JH`l` TD`f` |
| 8 | 9S 5S 8H 2H 9C 2C AD QD JD 9D 8D 5D 2D | Hearts | Dash | 0 | 0 | 0 | 211 | DASH`s` 9S`l` 5S`f` 8D`l` 8H`l` 2C`l` 9C`f` 2H`f` AD`s` 2D`l` QD`s` JD`s` 9D`f` 5D`f` |
| 9 | KS QS TS 9S 8S 9H 4H 9C 4C 3C 2C TD 9D | Diamonds | Estimator | 2 | 1 | 0 | 211 | CONTINUE`s` PASS`f` ESTIMATE 2`l` 9D`f` 8S`l` 9C`l` 4H`l` TD`f` 9H`f` 9S`l` TS`l` 2C`f` QS`f` KS`s` 3C`f` 4C`f` |
| 10 | QS 7S 6S 5S 8H 6H QC JC 5C JD 9D 4D 3D | Hearts | Dash | 0 | 0 | 0 | 211 | DASH`s` 8H`s` 6H`f` JC`s` QS`l` QC`s` 3D`l` 5C`f` 5S`l` 9D`s` 7S`f` JD`f` 6S`f` 4D`f` |
| 11 | AS QS TS 5H 4H 3H 7C AD 9D 8D 7D 6D 4D | Diamonds | Caller | 5 | 5 | 140 | 351 | CONTINUE`l` CALL 5 Diamonds`s` CONFIRM`s` AD`l` 7C`s` 3H`f` TS`s` 4H`f` 4D`f` QS`s` AS`l` 6D`s` 5H`f` 7D`f` 8D`f` 9D`f` |
| 12 | TS KH 7H 5H AC KC JC 5C 4C 6D 5D 4D 3D | Spades | Estimator | 2 | 2 | 52 | 403 | CONTINUE`s` CALL 4 Diamonds`l` PASS`s` ESTIMATE 2`s` TS`f` KC`s` 3D`f` 4C`s` JC`s` KH`s` AC`s` 5H`l` 4D`f` 7H`f` 5D`f` 6D`l` 5C`f` |
| 13 | AS JS 7H 4H 3H KC TC 7C 6C 5C KD 6D 5D | Diamonds | Estimator | 3 | 3 | 23 | 426 | CONTINUE`s` PASS`s` ESTIMATE 3`l` 5D`l` KC`l` 5C`l` AS`l` 3H`l` 4H`l` KD`l` 6C`l` JS`f` 7H`s` 6D`s` 7C`f` TC`f` |
| 14 | QS 9S 2S AH 3H JC TC 6C 2C AD JD 4D 2D | NoTrump | With | 3 | 3 | 33 | 459 | ESTIMATE 3`l` 9S`l` 2S`s` TC`s` JC`s` 6C`s` AH`s` QS`l` AD`s` 3H`s` 2C`f` JD`l` 2D`f` 4D`f` |
| 15 | 8S 4S 2S AH 2H KC TC 3C JD 9D 7D 6D 2D | Spades | Estimator | 2 | 2 | 22 | 481 | ESTIMATE 2`l` JD`l` 8S`l` 2D`l` AH`l` KC`l` 6D`f` 4S`l` 2S`f` 7D`s` 2H`f` TC`s` 3C`s` 9D`f` |
| 16 | QS 8S 6S 5S KH QH 7H AC 7C 6C QD TD 4D | Hearts | Caller | 4 | 4 | 24 | 505 | ESTIMATE 4`s` AC`s` 5S`l` QD`l` QH`l` 6S`s` TD`l` 8S`s` QS`f` 6C`f` 7H`s` KH`l` 7C`l` 4D`f` |
| 17 | AS JS 6H 4H KC TC 6C 4C KD JD 8D 6D 3D | Diamonds | Caller | 5 | 5 | 35 | 540 | ESTIMATE 5`s` 3D`l` 4H`l` AS`l` JS`l` JD`s` 6C`l` 6H`f` 6D`s` KC`s` KD`s` 8D`s` 4C`f` TC`f` |
| 18 | QS JS TS 8S 5H 3H QC TC 7C AD JD TD 6D | Clubs | Estimator | 3 | 3 | 23 | 563 | ESTIMATE 3`s` TS`l` 8S`l` AD`l` QS`l` 6D`l` QC`l` 3H`l` 5H`f` TC`l` JS`f` JD`l` 7C`s` TD`f` |
