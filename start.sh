#!/bin/sh
# Serves this folder and opens it. Browsers refuse to load 3D models from a double-clicked file.
cd "$(dirname "$0")" || exit 1
PORT="${1:-8081}"
(sleep 1; xdg-open "http://localhost:$PORT") &
exec python3 -m http.server "$PORT" --bind 127.0.0.1
