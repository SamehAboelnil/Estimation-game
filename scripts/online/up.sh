#!/usr/bin/env bash
# Starts the online test stack: Redis 7 (Docker), the server (8090 normal / 8091 --fast) and vite (5180).
# Usage: up.sh [--fast] [--port N] [--lan [--ip A.B.C.D]] [--no-frontend] [--vite-port N]
set -u
. "$(dirname "${BASH_SOURCE[0]}")/common.sh"

FAST=0; PORT=""; LAN=0; IP=""; FRONTEND=1; VITE_PORT="$VITE_PORT_DEFAULT"
while [ $# -gt 0 ]; do
  case "$1" in
    --fast) FAST=1 ;;
    --port) PORT="$2"; shift ;;
    --lan) LAN=1 ;;
    --ip) IP="$2"; shift ;;
    --no-frontend) FRONTEND=0 ;;
    --vite-port) VITE_PORT="$2"; shift ;;
    *) die "unknown option $1" ;;
  esac
  shift
done
[ -n "$PORT" ] || { [ "$FAST" = 1 ] && PORT="$FAST_PORT" || PORT="$NORMAL_PORT"; }

# 1. Preflight
[ -x "$DOCKER" ] || die "docker.exe not found at $DOCKER (start Docker Desktop)"
"$DOCKER" info >/dev/null 2>&1 || die "Docker is not running; start Docker Desktop and retry"
port_in_use "$PORT" && die "server port $PORT is already in use (run scripts/online/status.sh or down.sh)"
if [ "$FRONTEND" = 1 ]; then port_in_use "$VITE_PORT" && die "vite port $VITE_PORT is already in use"; fi
HOST="127.0.0.1"
if [ "$LAN" = 1 ]; then
  [ -n "$IP" ] || IP="$(lan_ip)" || die "no private IPv4 found; pass --ip A.B.C.D"
  HOST="$IP"
fi

# 2. Build (debug only) into a separate target dir, so a running target/debug/server.exe is never touched
info "building server and soak (target/online)"
( cd "$ROOT" && CARGO_TARGET_DIR=target/online cargo build -p server -p soak ) || die "cargo build failed"
for b in server soak simbots; do
  copy_bin "$ROOT/target/online/debug/$b.exe" "$BIN/$b.exe"
done

# 3. Redis 7
if "$DOCKER" ps -a --format '{{.Names}}' | tr -d '\r' | grep -qx "$REDIS_NAME"; then
  "$DOCKER" start "$REDIS_NAME" >/dev/null || die "cannot start $REDIS_NAME"
else
  port_in_use "$REDIS_PORT" && die "port $REDIS_PORT is in use by something else"
  "$DOCKER" run -d --name "$REDIS_NAME" -p "127.0.0.1:$REDIS_PORT:6379" redis:7-alpine >/dev/null || die "cannot run $REDIS_NAME"
fi
for _ in $(seq 1 30); do [ "$(rcli ping 2>/dev/null | tr -d '\r')" = "PONG" ] && break; sleep 1; done
[ "$(rcli ping 2>/dev/null | tr -d '\r')" = "PONG" ] || die "Redis did not answer PING"
RV="$(rcli INFO server | tr -d '\r' | sed -n 's/^redis_version://p')"
[ "${RV%%.*}" -ge 7 ] 2>/dev/null || die "Redis version is '$RV', need >= 7"
info "Redis $RV on 127.0.0.1:$REDIS_PORT"

# 4. Server (cwd server/ so dotenvy finds server/.env; our values are process env and win)
TOKEN="$(metrics_token)"
SLOG="$LOGS/server-$PORT.log"
: > "$SLOG.tmp" && rm -f "$SLOG.tmp"
(
  cd "$ROOT/server" || exit 1
  export PORT="$PORT" REDIS_URL="redis://127.0.0.1:$REDIS_PORT" METRICS_TOKEN="$TOKEN" RUST_BACKTRACE=1 RUST_LOG="server=info,tower_http=warn"
  # Test stack only: many test accounts come from this one computer.
  export REGISTER_LIMIT_PER_HOUR=100000 LOGIN_LIMIT_PER_EMAIL=100000 LOGIN_LIMIT_PER_IP=100000
  # The public Google client id the page uses (never the secret); server/.env may set its own.
  [ -n "${GOOGLE_CLIENT_ID:-}" ] || GOOGLE_CLIENT_ID="$(sed -n 's/^VITE_GOOGLE_CLIENT_ID=//p' "$ROOT/frontend/.env.local" 2>/dev/null | tr -d '\r"' | tail -1)"
  [ -n "$GOOGLE_CLIENT_ID" ] && export GOOGLE_CLIENT_ID
  if [ "$FAST" = 1 ]; then export ROOM_TIMINGS=fast; else unset ROOM_TIMINGS; fi
  nohup "$BIN/server.exe" >>"$SLOG" 2>&1 &
  echo $! > "$PIDS/server-$PORT.msys"
)
sleep 1
MPID="$(cat "$PIDS/server-$PORT.msys")"; rm -f "$PIDS/server-$PORT.msys"
WPID="$(cat /proc/$MPID/winpid 2>/dev/null)" || die "server did not start; see $SLOG"
echo "$WPID" > "$PIDS/server-$PORT"
wait_http "http://127.0.0.1:$PORT/health" 60 OK || die "server /health not OK within 60 s; see $SLOG"
info "server on :$PORT (pid $WPID, $([ "$FAST" = 1 ] && echo fast || echo normal) timings)"

# 5. Frontend (the WASM package is built by `npm run wasm`, normally a predev hook)
[ "$FRONTEND" = 1 ] && [ ! -f "$ROOT/frontend/src/wasm/pkg/game_wasm.js" ] && { info "building WASM"; ( cd "$ROOT/frontend" && npm run wasm ) || die "npm run wasm failed"; }
if [ "$FRONTEND" = 1 ]; then
  VLOG="$LOGS/vite-$VITE_PORT.log"
  (
    cd "$ROOT/frontend" || exit 1
    export VITE_PROXY_TARGET="http://$HOST:$PORT"
    ARGS=(--port "$VITE_PORT" --strictPort)
    [ "$LAN" = 1 ] && ARGS+=(--host 0.0.0.0)
    nohup node node_modules/vite/bin/vite.js "${ARGS[@]}" >>"$VLOG" 2>&1 &
    echo $! > "$PIDS/vite-$VITE_PORT.msys"
  )
  sleep 1
  VM="$(cat "$PIDS/vite-$VITE_PORT.msys")"; rm -f "$PIDS/vite-$VITE_PORT.msys"
  VW="$(cat /proc/$VM/winpid 2>/dev/null)" || die "vite did not start; see $VLOG"
  echo "$VW" > "$PIDS/vite-$VITE_PORT"
  wait_http "http://localhost:$VITE_PORT/" 60 || die "vite not answering within 60 s; see $VLOG"
  info "vite on :$VITE_PORT (pid $VW)"
fi

# 6. Summary
echo
echo "Online test stack is up."
[ "$FRONTEND" = 1 ] && echo "  Game (this PC):  http://localhost:$VITE_PORT"
[ "$FRONTEND" = 1 ] && [ "$LAN" = 1 ] && echo "  Game (LAN):      http://$HOST:$VITE_PORT   (allow node/server in the Windows firewall on Private networks)"
echo "  Server API:      http://127.0.0.1:$PORT"
echo "  Logs:            $SLOG"
[ "$FRONTEND" = 1 ] && echo "                   $LOGS/vite-$VITE_PORT.log"
echo "  Metrics:         curl -s -H \"Authorization: Bearer \$(cat .online/metrics_token)\" http://127.0.0.1:$PORT/metrics"
echo "  Stop:            scripts/online/down.sh --all [--redis]"
