#!/usr/bin/env bash
# Runs the real add-on code against a pretend broker. usage: run.sh test   |   run.sh live http://127.0.0.1:5180 fdx_... [real]
set -euo pipefail; here="$(cd "$(dirname "$0")" && pwd)"; out="${TMPDIR:-/tmp}/fidx-mt5-$$"; mkdir -p "$out"; trap 'rm -rf "$out"' EXIT
python3 "$here/build.py" "$here/../../apps/web/public/Fidxtrade.mq5" "$here/main.cpp" "$out/a.cpp"
g++ -std=c++17 -w -fpermissive -I"$here" "$out/a.cpp" -o "$out/a"; "$out/a" "$@"
