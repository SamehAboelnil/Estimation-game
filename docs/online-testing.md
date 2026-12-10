# Online testing guide (local / LAN)

Play the real client against the real server on your PC (or your home network), with test bots
filling seats. All commands are for **Git Bash**, run from the repo root. (A bare `bash` in
PowerShell may start WSL; open "Git Bash" instead.)

**About the bots.** Players named `sim_<firstname>` (`sim_layla`, `sim_omar`, ...) are **test
bots**, not people. Do not present them as human players when you report or demo. They never move
rating or leaderboards, and they only exist in this test setup (D43, D44). They chat with the six
preset phrases only (no free text); add `--no-phrases` to silence them.

## Prerequisites
- Docker Desktop running (the stack starts a Redis 7 container, `thirteen-redis7`, on port 6380).
- Rust toolchain and Node already installed (first start builds the server; later starts are fast).
- Your existing Redis (6379), server (8080) and dev page (5173) are never touched.

## Start, status, stop
```bash
scripts/online/up.sh            # normal timings: server :8090, game page http://localhost:5180
scripts/online/up.sh --lan      # same, reachable from other devices (see LAN below)
scripts/online/status.sh        # green/red for server, page and Redis
scripts/online/down.sh --all    # stop what up.sh started (add --redis to stop Redis 7 too)
```
`up.sh --fast --port 8091 --no-frontend` starts a second, fast-timing server for quick bot runs.
Logs: `.online/logs/server-8090.log` and `.online/logs/vite-5180.log`.

## Create an account
Open `http://localhost:5180`, register, sign in. Your account is real (stored in Postgres).

## Play with bots
**A. You create the room, bots join.** Online New Game -> Private -> Start Game. Read the invite
code on screen (the simbots need it), then within 60 s (after that the server fills empty seats with its own bots):
```bash
.online/bin/simbots.exe join --code ABC-123 --count 2     # use the code you see
```
**B. Bots create the room, you join.**
```bash
.online/bin/simbots.exe host --count 3     # prints "INVITE <code> ROOM <id>", then plays
```
The app has no box to type a code (R0): open the join link `http://localhost:5180/join/<ROOM id>`
using the ROOM id from the INVITE line (sign in first; you are redirected back). You are the next player.
**C. Quick Join with bots.** Quick Join needs beta access:
```bash
.online/bin/simbots.exe grant-beta --email you@example.com
.online/bin/simbots.exe run --games 1 --sims 3 --join quick
```
Then press Quick Join in the app. Useful flags: `--turn-seconds 5|10|15|30`, `--pace 0.5`
(faster thinking), `--sit-out 0.1` (more timeouts), `--drop 0.05` (more disconnects),
`--leave 0.3` (bots leave mid-game).

## LAN play
```bash
scripts/online/up.sh --lan          # prints http://<your-ip>:5180 (override with --ip A.B.C.D)
```
Friends on the same Wi-Fi open that address. Windows will ask to allow `node.exe` and
`server.exe`: allow them on **Private networks only**. The scripts never change firewall rules.
**Known limitation:** on a plain `http://<ip>` page the copy button copies through a fallback; if
it shows "Select the code", select the code on screen and copy it by hand.

## Verify deal
After a scored round, open **Verify deal** on the round-end scoreboard. Expect **three green
ticks**. Note the round number and what you saw. Please do this in at least one round per game.

## Where things are
- Server log: `.online/logs/server-<port>.log`; page log: `.online/logs/vite-5180.log`.
- Bot output: the terminal you ran `simbots` in (a JSON summary at the end; `sim_*` names).
- Scenario results: `.online/results/`. Bot accounts: `.online/simbots.json` (test data).

## What to report
Use this template (one per problem):
```
Time (HH:MM:SS, your clock):
Room id / invite code:
Round and phase:
What I saw:
What I expected:
Screenshot: (attach)
Server log lines around that time (.online/logs/server-8090.log):
```

## What is not a bug
- A move made for a player who ran out of time is the server's *safe action* (D13); bots
  sometimes sit out on purpose to trigger it.
- After 60 s away a seat is played by the Expert bot; an "Away" badge shows before that (D34).
- Players named `sim_*` are test bots.
- A table that fills with bots after 60 s of waiting is normal (bot-fill).

## SamehTheBot's game history (optional)
Every online game with a bot seat has SamehTheBot (D45). To keep his finished games, start the server
with `SAMEH_HISTORY_FILE` set to an **absolute** path, e.g. `C:/Users/<you>/.../scripts/sameh-the-bot/history/app-games.jsonl` (the server runs with `server/` as its working directory, AD46, so a relative path would land in the wrong place; one JSON line per finished
18-round game; abandoned games are not written). The line holds his own cards and actions and public
round results by seat number; no other player's cards, names, ids, room id or seed. Read it on the
`/sameh` page of the dev app. **Do not set it for simbot or soak runs**: their games would fill his history with test games. Set it on that one command (`SAMEH_HISTORY_FILE=C:/... scripts/online/up.sh`), never with `export`: `up.sh` passes the shell's environment on, so a later simbot run in the same shell would inherit it.
