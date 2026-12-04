#!/usr/bin/env bash
set -euo pipefail
here=$(cd -- "$(dirname -- "${BASH_SOURCE[0]}")" && pwd)
if [[ "${1:-}" != "--install" ]]; then
  echo 'Read-only preflight; no system changes. To install after reviewing capacity: sudo bash install-service.sh --install'
  exec bash "$here/preflight.sh"
fi
if [[ $EUID != 0 ]]; then echo 'Use sudo for the explicit installation step.' >&2; exit 1; fi
if systemctl is-active --quiet ifa-inference.service; then echo 'IFA service already active; no changes made.'; exit 1; fi
bash "$here/preflight.sh"
for path in /opt/ifa /opt/ifa/llama /opt/ifa/llama/bin /opt/ifa/models; do
  [[ -d "$path" && "$(stat -c '%u' "$path")" == 0 ]] || { echo "Missing root-owned directory: $path" >&2; exit 1; }
  if [[ -n "$(find "$path" -maxdepth 0 -perm /022 -print)" ]]; then echo "Unsafe writable directory: $path" >&2; exit 1; fi
done
for path in /opt/ifa/llama/bin/llama-server /opt/ifa/models/active.gguf; do
  [[ -f "$path" && "$(stat -Lc '%u' "$path")" == 0 ]] || { echo "Missing root-owned file: $path" >&2; exit 1; }
  [[ -z "$(find -L "$path" -maxdepth 0 -perm /022 -print)" ]] || { echo "Unsafe writable file: $path" >&2; exit 1; }
done
[[ -x /opt/ifa/llama/bin/llama-server ]] || { echo 'llama-server not executable' >&2; exit 1; }
install -m 0644 "$here/ifa-inference.service" /etc/systemd/system/ifa-inference.service
systemctl daemon-reload
if ! systemctl enable --now ifa-inference.service; then systemctl disable --now ifa-inference.service || true; exit 1; fi
for attempt in $(seq 1 30); do
  if curl --fail --silent --max-time 3 http://127.0.0.1:18080/health | grep -Eq '"status"[[:space:]]*:[[:space:]]*"ok"'; then
    if curl --fail --silent --max-time 3 http://127.0.0.1:18080/v1/models | python3 -c 'import json,sys; sys.exit(0 if any(x.get("id")=="ifa-mini-qwen-baseline" for x in json.load(sys.stdin).get("data",[])) else 1)'; then
      echo 'IFA baseline responding locally; separately enable the application flag and verify admin chat.'
      exit 0
    fi
  fi
  sleep 2
done
echo 'Model did not become ready. Disabling service to protect production.' >&2
systemctl disable --now ifa-inference.service
exit 1
