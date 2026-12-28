#!/usr/bin/env bash
# Writes the lessons again, after the rules, the tools or the answers have changed:  bash make.sh <folder with SYMBOL.json 5 minute candles>
set -euo pipefail
HERE="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"; APP="$(cd "$HERE/../.." && pwd)"; ROOT="$(cd "$APP/../.." && pwd)"; T="$(mktemp -d)"; trap 'rm -rf "$T"' EXIT
"$APP/node_modules/.bin/esbuild" "$HERE/lessons.ts" --bundle --platform=node --format=esm --alias:@bwenge/engine="$ROOT/packages/engine/src/index.ts" --alias:@bwenge/data="$ROOT/packages/data/src/index.ts" --alias:@bwenge/core="$ROOT/packages/app-core/src/index.ts" --outfile="$T/lessons.mjs" --log-level=error
SRC="$APP/src" node "$T/lessons.mjs" "$1" "$T/lessons.jsonl"; gzip -9nc "$T/lessons.jsonl" > "$HERE/lessons.jsonl.gz"; ls -la "$HERE/lessons.jsonl.gz"
