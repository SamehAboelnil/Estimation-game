#!/usr/bin/env bash
# Shared helpers for the online test stack (AD46). Source this file; run scripts from Git Bash.
# State lives in the gitignored .online/ directory. Nothing here changes firewall rules, and
# nothing kills a process that the scripts did not start (PID files + image check).

ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
ONLINE="$ROOT/.online"
BIN="$ONLINE/bin"
LOGS="$ONLINE/logs"
PIDS="$ONLINE/pids"
RESULTS="$ONLINE/results"
DOCKER="/c/Program Files/Docker/Docker/resources/bin/docker.exe"
REDIS_NAME="thirteen-redis7"
REDIS_PORT=6380
NORMAL_PORT=8090
FAST_PORT=8091
VITE_PORT_DEFAULT=5180
export PATH="$HOME/.cargo/bin:$HOME/.rustup/toolchains/stable-x86_64-pc-windows-msvc/bin:/c/Program Files/Docker/Docker/resources/bin:$PATH"

mkdir -p "$BIN" "$LOGS" "$PIDS" "$RESULTS"

die() { echo "ERROR: $*" >&2; exit 1; }
info() { echo "[online] $*"; }

# True when something listens on TCP port $1.
port_in_use() { netstat -ano | tr -d '\r' | grep -E "[:.]$1[[:space:]].*LISTENING" >/dev/null 2>&1; }

# Windows PID listening on TCP port $1 (first match), or empty.
port_pid() { netstat -ano | tr -d '\r' | grep -E "[:.]$1[[:space:]].*LISTENING" | awk '{print $NF}' | head -1; }

# Prints "ExecutablePath|CommandLine" of Windows PID $1 (empty if it does not exist).
win_proc() {
  powershell.exe -NoProfile -Command "\$p = Get-CimInstance Win32_Process -Filter 'ProcessId=$1'; if (\$p) { \$p.ExecutablePath + '|' + \$p.CommandLine }" 2>/dev/null | tr -d '\r'
}

# 0 when Windows PID $1 is alive.
pid_alive() { tasklist //FI "PID eq $1" //NH 2>/dev/null | grep -q "[0-9]"; }

# 0 when PID $1 is one of ours: an image under .online/bin, or a node.exe running our vite port $2.
pid_is_ours() {
  local info exe cmd bin_win
  info="$(win_proc "$1")"
  [ -n "$info" ] || return 1
  exe="${info%%|*}"; cmd="${info#*|}"
  bin_win="$(cygpath -w "$BIN")"
  exe="$(echo "$exe" | tr 'A-Z' 'a-z')"; bin_win="$(echo "$bin_win" | tr 'A-Z' 'a-z')"
  case "$exe" in "$bin_win"\\*) return 0 ;; esac
  case "$exe" in *\\node.exe) echo "$cmd" | grep -q -- "--port ${2:-$VITE_PORT_DEFAULT}" && return 0 ;; esac
  return 1
}

# Polls URL $1 until HTTP 200 (and body $3 when given) for up to $2 seconds.
wait_http() {
  local url="$1" secs="${2:-60}" want="${3:-}" i body
  for ((i = 0; i < secs; i++)); do
    body="$(curl -s -m 2 -o - -w '\n%{http_code}' "$url" 2>/dev/null | tr -d '\r')" || true
    if [ "$(echo "$body" | tail -1)" = "200" ] && { [ -z "$want" ] || [ "$(echo "$body" | head -1)" = "$want" ]; }; then return 0; fi
    sleep 1
  done
  return 1
}

# First private IPv4 of this machine (192.168.x preferred, then 10.x, then 172.16-31.x).
lan_ip() {
  local all
  all="$(ipconfig | tr -d '\r' | grep -i 'IPv4' | sed 's/.*: *//')"
  echo "$all" | grep -E '^192\.168\.' | head -1 | grep . && return 0
  echo "$all" | grep -E '^10\.' | head -1 | grep . && return 0
  echo "$all" | grep -E '^172\.(1[6-9]|2[0-9]|3[01])\.' | head -1 | grep . && return 0
  return 1
}

# Runs redis-cli inside the Redis 7 container.
rcli() { "$DOCKER" exec "$REDIS_NAME" redis-cli "$@"; }

# The /metrics bearer token (created once); never echo it.
metrics_token() {
  if [ ! -s "$ONLINE/metrics_token" ]; then
    od -An -N16 -tx1 /dev/urandom | tr -d ' \n' > "$ONLINE/metrics_token"
  fi
  cat "$ONLINE/metrics_token"
}

# Copies $1 to $2 unless identical; a locked destination is renamed aside first (Windows allows it).
copy_bin() {
  local src="$1" dst="$2"
  if [ -f "$dst" ] && cmp -s "$src" "$dst"; then return 0; fi
  if ! cp -f "$src" "$dst" 2>/dev/null; then
    mv "$dst" "$dst.old-$(date +%s)" || die "cannot replace $dst"
    cp -f "$src" "$dst" || die "cannot copy $src"
    info "renamed the running $(basename "$dst") aside; the running process is unaffected"
  fi
}
