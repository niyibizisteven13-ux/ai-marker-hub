#!/usr/bin/env bash
# READ-ONLY inspection of the llama.cpp deployment behind ifa-afrique.service. Changes nothing, restarts nothing,
# prints no environment variables or secrets. Run on the production server as root (or a user who can read the unit):
#   sudo bash scripts/ifa/runtime/inspect-llama.sh | tee /tmp/ifa-inspect.txt
set -uo pipefail
SERVICE="${IFA_SERVICE:-ifa-afrique}"
ENDPOINT="${IFA_ENDPOINT:-http://127.0.0.1:18080}"
section() { printf '\n== %s ==\n' "$1"; }

section "Host"
uname -srm; . /etc/os-release 2>/dev/null && echo "$PRETTY_NAME"
lscpu | grep -E "Model name|Architecture|^CPU\(s\)|Thread\(s\) per core|Core\(s\) per socket|Socket|NUMA node\(s\)|L2 cache|L3 cache|Hypervisor|Virtualization type" || true
echo "CPU flags relevant to llama.cpp:"
grep -m1 '^flags' /proc/cpuinfo | tr ' ' '\n' | grep -E '^(avx|avx2|avx512[a-z_0-9]*|avx_vnni|amx[a-z_0-9]*|fma|f16c|bmi2|sse4_2|neon|asimd[a-z]*|sve[a-z0-9]*)$' | sort -u | tr '\n' ' '; echo
free -m | sed -n 1,2p
echo "CPU governor: $(cat /sys/devices/system/cpu/cpu0/cpufreq/scaling_governor 2>/dev/null || echo 'not exposed (virtualised)')"
echo "Transparent hugepages: $(cat /sys/kernel/mm/transparent_hugepage/enabled 2>/dev/null || echo unknown)"
echo "Load average: $(cut -d' ' -f1-3 /proc/loadavg)"

section "Service ($SERVICE)"
systemctl is-active "$SERVICE" 2>&1 || true
systemctl show "$SERVICE" -p FragmentPath,MainPID,ActiveEnterTimestamp,CPUQuotaPerSecUSec,AllowedCPUs,CPUAffinity,Nice,MemoryHigh,MemoryMax,MemoryCurrent,TasksMax,LimitMEMLOCK,Restart 2>&1
echo "--- unit file (Environment lines hidden) ---"
systemctl cat "$SERVICE" 2>&1 | grep -viE '^\s*Environment(File)?=|KEY|TOKEN|SECRET|PASSWORD' | sed 's/^/  /'

section "llama.cpp binary"
BIN="$(systemctl show "$SERVICE" -p ExecStart 2>/dev/null | grep -oE 'path=[^ ;]+' | head -1 | cut -d= -f2)"
BIN="${BIN:-/opt/ifa/llama/bin/llama-server}"
echo "binary: $BIN"; ls -l "$BIN" 2>&1
"$BIN" --version 2>&1 | head -5
echo "--- shared libraries ---"; ldd "$BIN" 2>&1 | grep -iE "ggml|llama|gomp|blas|not found" | sed 's/^/  /'
echo "--- flags this build supports (from --help) ---"
HELP="$("$BIN" --help 2>&1)"
for f in "--flash-attn" "--cache-type-k" "--cache-type-v" "--threads-batch" "--ubatch-size" "--cont-batching" "--parallel" "--mlock" "--no-mmap" "--model-draft" "--draft" "--ctx-checkpoints" "--cache-reuse" "--slot-prompt-similarity" "--metrics" "--slots" "--no-warmup" "--ctx-shift" "--numa" "--cpu-mask" "--prio"; do
  if grep -q -- "$f" <<<"$HELP"; then echo "  supported:   $f"; else echo "  NOT in help: $f"; fi
done

section "Build features seen at startup (journal)"
echo "The line below shows which CPU instruction sets this binary was compiled to use."
echo "If your CPU lists avx2/avx512/fma above but they read 0 here, a native rebuild is worth benchmarking."
journalctl -u "$SERVICE" --no-pager -n 400 2>/dev/null | grep -E "system_info|n_threads|AVX|build:|flash|KV self size|llama_kv|model size|n_ctx|n_batch|n_ubatch|n_slots|slot.*n_ctx" | tail -14 | cut -c1-260

section "Model"
MODEL="$(systemctl show "$SERVICE" -p ExecStart 2>/dev/null | grep -oE '(-m|--model)[ =][^ ;]+' | head -1 | sed -E 's/^(-m|--model)[ =]//')"
MODEL="${MODEL:-/opt/ifa/models/active.gguf}"
echo "model file: $MODEL"; ls -l "$MODEL" 2>&1
echo "(file checksum not computed here; verify against the trusted source before any model change)"

section "Running server (HTTP, no prompts sent)"
for path in /health /v1/models /props /slots; do
  printf '%s -> ' "$path"; curl -s -m 5 "$ENDPOINT$path" 2>&1 | head -c 700; echo
done
echo "Process memory:"; PID="$(systemctl show "$SERVICE" -p MainPID --value 2>/dev/null)"; [ -n "${PID:-}" ] && [ "$PID" != 0 ] && grep -E "VmRSS|VmSwap|Threads" "/proc/$PID/status" 2>&1
echo
echo "Done. Nothing was changed."
