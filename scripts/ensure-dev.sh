#!/usr/bin/env bash
# Starts the Boardly dev server on http://localhost:3000 if it isn't already up.
# Safe to run repeatedly (used by the Claude hook after every edit). Next's dev
# server hot-reloads, so once it's running each change shows up by itself.
cd "$(dirname "$0")/.." || exit 0
PORT="${PORT:-3000}"
# Install packages added since the last install (e.g. after a git pull). If a server is already running on the old
# packages it is restarted, because Next keeps reporting "Module not found" until it is.
if [ ! -f node_modules/.package-lock.json ] || [ package-lock.json -nt node_modules/.package-lock.json ]; then
  npm install --no-audit --no-fund --silent >/dev/null 2>&1
  pkill -f "next dev -p $PORT" 2>/dev/null && sleep 1
fi
if curl -s -o /dev/null --max-time 2 "http://localhost:$PORT/login"; then exit 0; fi
nohup npx next dev -p "$PORT" >/tmp/boardly-dev.log 2>&1 &
disown
for _ in $(seq 1 30); do
  sleep 1
  curl -s -o /dev/null --max-time 2 "http://localhost:$PORT/login" && { echo "Boardly dev server running at http://localhost:$PORT"; exit 0; }
done
echo "Dev server is starting; see /tmp/boardly-dev.log"
exit 0
