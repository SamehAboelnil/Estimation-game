#!/usr/bin/env bash
# Runs one ONLINE1 scenario and applies the post-run checks (a)-(e). Results go to
# .online/results/<name>-<ts>.json and .log. Needs the stack: up.sh --fast --port 8091 (quick-*, e2e-server)
# and/or up.sh (real-*).
# Usage: scenarios.sh quick-4sims | quick-mix | real-4sims | real-mix | e2e-server
set -u
. "$(dirname "${BASH_SOURCE[0]}")/common.sh"
NAME="${1:-}"
TS="$(date +%Y%m%d-%H%M%S)"
OUT="$RESULTS/$NAME-$TS"
SIM="$BIN/simbots.exe"
TOKEN="$(metrics_token)"
QUICK_FLAGS=(--pace 0.15 --turn-seconds 5 --drop 0.02 --leave 0.1)
MIX_FLAGS=("${QUICK_FLAGS[@]}" --long-drop 0.1)

case "$NAME" in
  quick-4sims|quick-mix|e2e-server) PORT="$FAST_PORT" ;;
  real-4sims|real-mix) PORT="$NORMAL_PORT" ;;
  *) die "unknown scenario '$NAME' (quick-4sims quick-mix real-4sims real-mix e2e-server)" ;;
esac
URL="http://127.0.0.1:$PORT"
SLOG="$LOGS/server-$PORT.log"
curl -s -m 3 "$URL/health" | grep -q OK || die "no server on :$PORT; run scripts/online/up.sh $([ "$PORT" = "$FAST_PORT" ] && echo '--fast --port 8091 --no-frontend')"
[ -x "$SIM" ] || die "$SIM missing; run up.sh"

# A failed scrape is an error, never "nothing happened".
scrape() { curl -sf -m 5 -H "Authorization: Bearer $TOKEN" "$URL/metrics" > "$1" || die "metrics scrape of $URL failed"; }
log_keys() { rcli --scan --pattern 'room:*:log' | tr -d '\r' | sort; }

# A dedicated (fast) server must be idle: a room left over from an earlier scenario (e.g. the e2e
# browser game) would finish during this run and skew the started/finished deltas.
if [ "$PORT" = "$FAST_PORT" ]; then
  for _ in $(seq 1 60); do
    ACTIVE="$(curl -sf -m 5 -H "Authorization: Bearer $TOKEN" "$URL/metrics" | awk '/^game_rooms_active/ {print $2}')" || die "metrics scrape of $URL failed"
    ACTIVE="${ACTIVE:-0}"   # the gauge is absent until the first room exists (fresh server); the scrape itself succeeded
    [ "$ACTIVE" = "0" ] && break
    sleep 5
  done
  [ "$ACTIVE" = "0" ] || die "server :$PORT still has $ACTIVE active room(s) after 5 min; wait for them or restart it"
fi
OFFSET="$(wc -c < "$SLOG")"
scrape "$OUT.metrics-before"
log_keys > "$OUT.keys-before"
info "$NAME: started $(date +%T); output $OUT.*"

# Sample the autopilot gauge (seats not under their player's control: Away or taken over by the bot).
SAMPLE="$OUT.autopilot"
: > "$SAMPLE"
( while true; do curl -s -m 5 -H "Authorization: Bearer $TOKEN" "$URL/metrics" | awk '/^game_autopilot_seats/ {print $2}' >> "$SAMPLE"; sleep 3; done ) &
SAMPLER=$!
trap 'kill $SAMPLER 2>/dev/null' EXIT INT TERM

EXIT=0
JSONS=()
run_sim() { # run_sim <tag> <args...>: stdout JSON -> $OUT.<tag>.json, stderr -> $OUT.<tag>.log
  local tag="$1"; shift
  "$SIM" "$@" > "$OUT.$tag.json" 2> "$OUT.$tag.log"
}

case "$NAME" in
  quick-4sims)
    run_sim a run --games 10 --sims 4 --parallel 5 "${QUICK_FLAGS[@]}" --base-url "$URL" --metrics-token "$TOKEN" --seed 11 || EXIT=1
    JSONS+=("$OUT.a.json") ;;
  quick-mix)
    run_sim a run --games 10 --sims 2 --parallel 5 "${MIX_FLAGS[@]}" --base-url "$URL" --metrics-token "$TOKEN" --seed 21 || EXIT=1
    run_sim b run --games 10 --sims 1 --parallel 5 "${MIX_FLAGS[@]}" --base-url "$URL" --metrics-token "$TOKEN" --seed 31 || EXIT=1
    run_sim c run --games 10 --sims 3 --parallel 5 "${MIX_FLAGS[@]}" --base-url "$URL" --metrics-token "$TOKEN" --seed 71 || EXIT=1
    JSONS+=("$OUT.a.json" "$OUT.b.json" "$OUT.c.json") ;;
  real-4sims|real-mix)
    # Both real scenarios are meant to run at the same time (see ONLINE1 T3); disjoint simbot accounts.
    "$SIM" ensure-accounts --count 8 --base-url "$URL" >/dev/null || die "cannot prepare simbot accounts"
    "$SIM" grant-beta --sims >/dev/null || die "grant-beta failed"
    if [ "$NAME" = real-4sims ]; then
      run_sim a run --games 1 --sims 4 --join quick --turn-seconds 10 --drop 0.02 --long-drop 0.5 --first-account 0 --base-url "$URL" --seed 41 || EXIT=1
      JSONS+=("$OUT.a.json")
    else
      run_sim a run --games 1 --sims 2 --turn-seconds 10 --first-account 4 --base-url "$URL" --seed 51 &
      P1=$!
      run_sim b run --games 1 --sims 1 --turn-seconds 10 --first-account 6 --base-url "$URL" --seed 61 &
      P2=$!
      wait $P1 || EXIT=1
      wait $P2 || EXIT=1
      JSONS+=("$OUT.a.json" "$OUT.b.json")
    fi ;;
  e2e-server)
    ( cd "$ROOT/frontend" && E2E_TRANSPORT=server E2E_SERVER_URL="$URL" npm run e2e -- --output "$(cygpath -m "$OUT.pw")" ) > "$OUT.e2e.log" 2>&1 || EXIT=1 ;;
esac

kill $SAMPLER 2>/dev/null
# Post-run facts
sleep 2
scrape "$OUT.metrics-after"
log_keys > "$OUT.keys-after"
PANICS="$(tail -c +"$((OFFSET + 1))" "$SLOG" | grep -c 'panicked at')"
LOGERR="$(tail -c +"$((OFFSET + 1))" "$SLOG" | grep -ci 'action log')"
tail -c +"$((OFFSET + 1))" "$SLOG" > "$OUT.server-excerpt.log"
if [ "$NAME" = e2e-server ]; then
  NEWKEYS="$(comm -13 "$OUT.keys-before" "$OUT.keys-after")"
  ROOMS_N=0
else
  # AD50: parallel scenarios share one Redis, so count only this run's own rooms (from the simbots output).
  ROOMS="$(node -e 'for (const f of process.argv.slice(1)) { try { for (const r of JSON.parse(require("fs").readFileSync(f, "utf8")).rooms ?? []) console.log(r) } catch {} }' "${JSONS[@]}")"
  ROOMS_N="$(echo "$ROOMS" | grep -c .)"
  NEWKEYS=""
  for r in $ROOMS; do
    [ "$(rcli EXISTS "room:$r:log" | tr -d '\r')" = "1" ] && NEWKEYS="$NEWKEYS room:$r:log"
  done
  NEWKEYS="$(echo $NEWKEYS | tr ' ' '\n' | grep .)"
fi
KEYS_DELTA="$(echo "$NEWKEYS" | grep -c .)"
XLEN=0
if [ "$KEYS_DELTA" -gt 0 ]; then XLEN="$(rcli XLEN "$(echo "$NEWKEYS" | head -1)" | tr -d '\r')"; fi

AUTOPILOT_MAX="$(sort -g "$SAMPLE" | tail -n1)"; AUTOPILOT_MAX="${AUTOPILOT_MAX:-0}"
# Dump this run's action logs so the report can check seat takeover (Away -> bot -> player back).
mkdir -p "$OUT.logs"
for k in $NEWKEYS; do rcli XRANGE "$k" - + | tr -d '\r' > "$OUT.logs/${k//:/_}.txt"; done
KIND=sim; [ "$NAME" = e2e-server ] && KIND=e2e
node "$ROOT/scripts/online/scenario-report.mjs" "$NAME" "$OUT.json" "$OUT.metrics-before" "$OUT.metrics-after" \
  kind=$KIND exit=$EXIT panics="$PANICS" log_errors="$LOGERR" keys_delta="$KEYS_DELTA" rooms_n="$ROOMS_N" xlen="$XLEN" autopilot_max="$AUTOPILOT_MAX" logs="$(cygpath -m "$OUT.logs")" require_takeover="$(case "$NAME" in quick-4sims|quick-mix|real-4sims) echo 1 ;; *) echo 0 ;; esac)" require_leave="$([ "$NAME" = quick-4sims ] && echo 1 || echo 0)" -- "${JSONS[@]}"
RC=$?
rm -rf "$OUT.logs" "$OUT.autopilot"
rm -f "$OUT.metrics-before" "$OUT.metrics-after" "$OUT.keys-before" "$OUT.keys-after"
exit $RC
