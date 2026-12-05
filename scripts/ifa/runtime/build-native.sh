#!/usr/bin/env bash
# Build llama.cpp for THIS server's CPU, in a NEW directory next to the existing install. It does not replace, restart or
# modify the running service or its binary. You then benchmark the new binary against the old one (see docs/IFA_TUNING.md) and
# adopt it only if it is measurably faster. Worth doing only if inspect-llama.sh shows the CPU has instruction sets
# (avx2 / avx512 / fma / amx) that the current binary's startup line reports as off.
#
#   sudo bash scripts/ifa/runtime/build-native.sh --ref <release tag or commit>          # dry run: prints the plan
#   sudo bash scripts/ifa/runtime/build-native.sh --ref <release tag or commit> --yes    # build
# Pin --ref to the same release as the running binary (ask `llama-server --version`) or a reviewed newer tag. There is no
# default on purpose: building "latest" would change behaviour you have not reviewed. Needs git, cmake, g++ and network access to
# github.com; the build uses low priority and (CPUs - 1) jobs so production keeps running while it compiles.
set -euo pipefail
REF=""; YES=0; PREFIX="${IFA_NATIVE_PREFIX:-/opt/ifa/llama-native}"
while [ $# -gt 0 ]; do case "$1" in --ref) REF="$2"; shift 2;; --yes) YES=1; shift;; *) echo "unknown option: $1" >&2; exit 2;; esac; done
[ -n "$REF" ] || { echo "pass --ref <tag|commit> (pinned on purpose)" >&2; exit 2; }
JOBS=$(( $(nproc) > 1 ? $(nproc) - 1 : 1 )); DEST="$PREFIX-$(date +%Y%m%d)-${REF//[^A-Za-z0-9._-]/_}"
echo "Plan: clone ggml-org/llama.cpp @ $REF -> build with GGML_NATIVE=ON (-march=native) using $JOBS jobs at nice 19 -> $DEST"
echo "CPU features the build will target:"; grep -m1 '^flags' /proc/cpuinfo | tr ' ' '\n' | grep -E '^(avx2|avx512[a-z_0-9]*|avx_vnni|amx[a-z_0-9]*|fma|f16c)$' | sort -u | tr '\n' ' '; echo
for tool in git cmake g++; do command -v "$tool" >/dev/null || { echo "missing: $tool" >&2; exit 1; }; done
[ "$YES" = 1 ] || { echo "Dry run: nothing built. Add --yes to build."; exit 0; }
[ ! -e "$DEST" ] || { echo "$DEST already exists" >&2; exit 1; }
SRC="$(mktemp -d)"; trap 'rm -rf "$SRC"' EXIT
git clone --quiet https://github.com/ggml-org/llama.cpp "$SRC/llama.cpp"; git -C "$SRC/llama.cpp" checkout --quiet "$REF"
echo "Building commit $(git -C "$SRC/llama.cpp" rev-parse --short HEAD) ..."
nice -n 19 cmake -S "$SRC/llama.cpp" -B "$SRC/build" -DCMAKE_BUILD_TYPE=Release -DGGML_NATIVE=ON -DLLAMA_CURL=OFF -DCMAKE_INSTALL_PREFIX="$DEST" >/dev/null
nice -n 19 cmake --build "$SRC/build" --config Release -j "$JOBS" --target llama-server llama-bench
install -d "$DEST/bin"; install -m 0755 "$SRC/build/bin/llama-server" "$SRC/build/bin/llama-bench" "$DEST/bin/"
find "$SRC/build" -name '*.so*' -exec cp -a {} "$DEST/bin/" \; 2>/dev/null || true
echo "Built: $DEST/bin/llama-server  ($("$DEST/bin/llama-server" --version 2>&1 | head -1))"
echo "Production was not touched. Next: compare it with the current binary using the same flags:"
echo "  python3 scripts/ifa/runtime/tune-llama.py --maintenance --baseline-only --binary /opt/ifa/llama/bin/llama-server --model /opt/ifa/models/active.gguf --out /tmp/old.json"
echo "  python3 scripts/ifa/runtime/tune-llama.py --maintenance --baseline-only --binary $DEST/bin/llama-server --model /opt/ifa/models/active.gguf --out /tmp/new.json"
