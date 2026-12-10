#!/usr/bin/env bash
# Stops what up.sh started. Only PIDs recorded in .online/pids whose image still matches are killed.
# Usage: down.sh [--all | --port N] [--redis]
set -u
. "$(dirname "${BASH_SOURCE[0]}")/common.sh"

ALL=0; PORT=""; REDIS=0
while [ $# -gt 0 ]; do
  case "$1" in
    --all) ALL=1 ;;
    --port) PORT="$2"; shift ;;
    --redis) REDIS=1 ;;
    *) die "unknown option $1" ;;
  esac
  shift
done
[ "$ALL" = 1 ] || [ -n "$PORT" ] || [ "$REDIS" = 1 ] || die "use --all, --port N and/or --redis"

stop_pidfile() {
  local f="$1" name pid vport
  name="$(basename "$f")"; pid="$(cat "$f")"
  vport="${name#vite-}"
  if ! pid_alive "$pid"; then info "$name: pid $pid is not running"; rm -f "$f"; return; fi
  if pid_is_ours "$pid" "$vport"; then
    taskkill //PID "$pid" //T //F >/dev/null 2>&1 && info "$name: stopped pid $pid" || info "$name: taskkill failed for $pid"
    rm -f "$f"
  else
    info "$name: pid $pid is not one of ours any more; left alone (stale file removed)"
    rm -f "$f"
  fi
}

shopt -s nullglob
for f in "$PIDS"/server-* "$PIDS"/vite-*; do
  case "$f" in *.msys) continue ;; esac
  if [ "$ALL" = 1 ]; then stop_pidfile "$f"
  elif [ -n "$PORT" ]; then case "$f" in *"-$PORT") stop_pidfile "$f" ;; esac; fi
done
if [ "$REDIS" = 1 ]; then
  "$DOCKER" stop "$REDIS_NAME" >/dev/null 2>&1 && info "$REDIS_NAME stopped" || info "$REDIS_NAME was not running"
fi
