#!/usr/bin/env bash
# Apply tuned llama-server flags to ifa-afrique.service through a systemd drop-in, with a backup, a health check and an
# automatic rollback. Dry run by default: it prints what it would do and changes nothing until you pass --yes.
#
#   sudo bash scripts/ifa/runtime/apply-tuning.sh --args "-t 4 -tb 4 -fa on"            # dry run
#   sudo bash scripts/ifa/runtime/apply-tuning.sh --args "-t 4 -tb 4 -fa on" --yes      # apply
#   sudo bash scripts/ifa/runtime/apply-tuning.sh --rollback                            # undo the last apply
#
# Only the tuning flags you pass replace the current ones (-t -tb -b -ub -fa -ctk -ctv -np -c --mlock --no-mmap -cb -md
# --draft-max --draft-min -sps/--slot-prompt-similarity). The model path, port, alias and every other flag stay as they are. The restart reloads the model
# (tens of seconds); during that time IFA reports "offline" and Bwenge does NOT fall back to a paid model. Do it at a quiet hour.
set -euo pipefail
SERVICE="${IFA_SERVICE:-ifa-afrique}"; ENDPOINT="${IFA_ENDPOINT:-http://127.0.0.1:18080}"
DROPIN_DIR="/etc/systemd/system/${SERVICE}.service.d"; DROPIN="$DROPIN_DIR/20-ifa-tuning.conf"
BACKUPS="${IFA_BACKUPS:-/var/backups/ifa}"
MODE=apply; ARGS=""; YES=0
while [ $# -gt 0 ]; do case "$1" in
  --args) ARGS="$2"; shift 2;; --yes) YES=1; shift;; --rollback) MODE=rollback; shift;;
  *) echo "unknown option: $1" >&2; exit 2;; esac; done
[ "$(id -u)" = 0 ] || { echo "run as root (sudo)" >&2; exit 1; }

healthy() {  # server up, expected alias loaded, and a tiny real completion works
  local alias; alias="$(systemctl show "$SERVICE" -p ExecStart | grep -oE -- '--alias[ =][^ ;]+' | head -1 | sed -E 's/^--alias[ =]//')"
  for _ in $(seq 1 120); do
    if curl -fs -m 3 "$ENDPOINT/health" >/dev/null 2>&1; then
      curl -fs -m 5 "$ENDPOINT/v1/models" | grep -q "${alias:-ifa-afrique-4b}" || return 1
      curl -fs -m 120 "$ENDPOINT/completion" -H 'Content-Type: application/json' -d '{"prompt":"Muraho","n_predict":8,"temperature":0}' | grep -q '"content"' && return 0 || return 1
    fi; sleep 2
  done; return 1
}
restore() {  # $1 = backup dir
  rm -f "$DROPIN"; [ -f "$1/20-ifa-tuning.conf" ] && install -D -m 0644 "$1/20-ifa-tuning.conf" "$DROPIN"
  systemctl daemon-reload; systemctl restart "$SERVICE"
}

if [ "$MODE" = rollback ]; then
  last="$(ls -1dt "$BACKUPS"/*/ 2>/dev/null | head -1)"; [ -n "$last" ] || { echo "no backup found in $BACKUPS" >&2; exit 1; }
  echo "Restoring the configuration saved in $last"; restore "$last"
  healthy && echo "Rolled back. $SERVICE is healthy." || { echo "ROLLED BACK BUT NOT HEALTHY: check journalctl -u $SERVICE" >&2; exit 1; }
  exit 0
fi

[ -n "$ARGS" ] || { echo "pass --args \"<flags>\"" >&2; exit 2; }
CURRENT="$(systemctl show "$SERVICE" -p ExecStart | grep -oE 'argv\[\]=[^;]+' | head -1 | sed 's/^argv\[\]=//')"
[ -n "$CURRENT" ] || { echo "could not read the current ExecStart of $SERVICE" >&2; exit 1; }
NEW="$(python3 "$(dirname "$0")/merge-flags.py" "$CURRENT" "$ARGS")"
echo "Current : $CURRENT"; echo "Proposed: $NEW"
[ "$YES" = 1 ] || { echo; echo "Dry run: nothing changed. Re-run with --yes to apply."; exit 0; }

STAMP="$(date +%Y%m%d-%H%M%S)"; B="$BACKUPS/$STAMP"; mkdir -p "$B"
systemctl cat "$SERVICE" > "$B/unit-as-loaded.txt"; [ -f "$DROPIN" ] && cp -p "$DROPIN" "$B/20-ifa-tuning.conf" || true
install -d "$DROPIN_DIR"; printf '[Service]\nExecStart=\nExecStart=%s\n' "$NEW" > "$DROPIN"
echo "Backup saved to $B; restarting $SERVICE ..."
systemctl daemon-reload; systemctl restart "$SERVICE"
if healthy; then echo "OK: $SERVICE is healthy with the new flags. Undo any time with: sudo bash $0 --rollback"
else echo "NOT HEALTHY after the change: rolling back automatically" >&2; restore "$B"
  healthy && echo "Rolled back; $SERVICE is healthy again on the previous flags." >&2 || echo "ROLLBACK ALSO UNHEALTHY: check journalctl -u $SERVICE" >&2; exit 1; fi
