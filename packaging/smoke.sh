#!/bin/sh
set -eu
export HOME="$(mktemp -d)"
export PORT=43217
export VOLUME_ROOT="$HOME/files"
mkdir -p "$VOLUME_ROOT/Example"
nextexplorer >"$HOME/server.log" 2>&1 &
pid=$!
trap 'kill "$pid" 2>/dev/null || true; wait "$pid" || true' EXIT
for attempt in $(seq 1 40); do
  if curl -fsS "http://127.0.0.1:$PORT/readyz" 2>/dev/null; then
    curl -fsS "http://127.0.0.1:$PORT/" | grep -q 'id="app"'
    curl -fsS "http://127.0.0.1:$PORT/api/auth/status" | grep -Eq '"requiresSetup": *true'
    test -s "$HOME/.local/state/nextexplorer/app.db"
    exit 0
  fi
  kill -0 "$pid" 2>/dev/null || break
  sleep .5
done
cat "$HOME/server.log"
exit 1
