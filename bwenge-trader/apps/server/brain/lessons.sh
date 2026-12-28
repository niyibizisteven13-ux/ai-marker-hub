#!/usr/bin/env bash
# Everything the training needs, from nothing: bash lessons.sh <work folder>. Downloads the candles, then writes the lessons. Safe to run again.
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; ROOT="$(cd "$HERE/../../.." && pwd)"; W="$1"; mkdir -p "$W/data" "$W/lessons" "$W/tool"
[ -f "$W/lessons/done" ] && { echo "Lessons are ready."; exit 0; }
[ -f "$W/data/done" ] || { python3 "$HERE/candles.py" "$W/data"; touch "$W/data/done"; }
command -v node >/dev/null || { apt-get update -qq; apt-get install -y -qq nodejs npm; }
(cd "$W/tool" && npm init -y >/dev/null && npm install --silent --no-fund --no-audit esbuild@0.25)
"$W/tool/node_modules/.bin/esbuild" "$HERE/lessons.ts" --bundle --platform=node --format=esm --alias:@bwenge/engine="$ROOT/packages/engine/src/index.ts" --outfile="$W/lessons.mjs" --log-level=warning
node "$W/lessons.mjs" "$W/data" "$W/lessons"; touch "$W/lessons/done"
