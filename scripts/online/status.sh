#!/usr/bin/env bash
# Health of every process recorded by up.sh, plus Redis 7.
. "$(dirname "${BASH_SOURCE[0]}")/common.sh"
bad=0
shopt -s nullglob
for f in "$PIDS"/server-* "$PIDS"/vite-*; do
  case "$f" in *.msys) continue ;; esac
  name="$(basename "$f")"; pid="$(cat "$f")"; port="${name#*-}"
  if ! pid_alive "$pid"; then echo "RED    $name  pid $pid not running"; bad=1; continue; fi
  if ! pid_is_ours "$pid" "$port"; then echo "RED    $name  pid $pid is not our image"; bad=1; continue; fi
  case "$name" in
    server-*) h="$(curl -s -m 3 "http://127.0.0.1:$port/health" | tr -d '\r')"
              [ "$h" = "OK" ] && echo "GREEN  $name  pid $pid  /health OK" || { echo "RED    $name  pid $pid  /health '$h'"; bad=1; } ;;
    vite-*)   c="$(curl -s -m 3 -o /dev/null -w '%{http_code}' "http://localhost:$port/")"
              [ "$c" = "200" ] && echo "GREEN  $name  pid $pid  GET / 200" || { echo "RED    $name  pid $pid  GET / $c"; bad=1; } ;;
  esac
done
if [ "$("$DOCKER" ps --format '{{.Names}}' 2>/dev/null | tr -d '\r' | grep -cx "$REDIS_NAME")" = 1 ]; then
  RV="$(rcli INFO server 2>/dev/null | tr -d '\r' | sed -n 's/^redis_version://p')"
  [ "$(rcli ping 2>/dev/null | tr -d '\r')" = "PONG" ] && echo "GREEN  redis  $REDIS_NAME $RV on :$REDIS_PORT" || { echo "RED    redis  no PONG"; bad=1; }
else
  echo "RED    redis  $REDIS_NAME not running"; bad=1
fi
exit $bad
