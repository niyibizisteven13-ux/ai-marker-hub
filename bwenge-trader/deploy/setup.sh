#!/usr/bin/env bash
# Sets up what is still missing: the AI, emails, one-tap brokers and your admin sign-in. Run it ON the server:
#     bash bwenge-trader/deploy/setup.sh           asks only for what is missing, Enter skips
#     bash bwenge-trader/deploy/setup.sh check     asks nothing, changes nothing, says what works
# Keys are typed here, hidden, and go only into bwenge-trader/.env. If the site does not start with them, the old file comes back.
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."; SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
$SUDO test -f .env || { echo "The site is not installed yet. Run first:  bash deploy/setup-vps.sh"; exit 1; }
if [ "${1:-}" != check ] && ! systemctl is-active -q fidx-lite 2>/dev/null; then
  read -rp "The free AI is not running. Install it now? It takes a while. (Y/n) " A; case "$A" in n*|N*) ;; *) bash deploy/setup-lite.sh || echo "The free AI was not installed: see above. Going on.";; esac
fi
exec $SUDO "$(command -v node)" scripts/setup.mjs "${1:-}"
