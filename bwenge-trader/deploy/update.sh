#!/usr/bin/env bash
# Updates the trader site to the newest version, and proves it. Run it ON the server:
#     bash bwenge-trader/deploy/update.sh          the site, and Lite if it is installed
#     bash bwenge-trader/deploy/update.sh lite     the same, and installs Lite
# The first time, when this file is not there yet:
#     curl -fsSL https://raw.githubusercontent.com/niyibizisteven13-ux/ai-marker-hub/main/bwenge-trader/deploy/update.sh -o /tmp/fidx-update.sh
#     REPO=/opt/nexus bash /tmp/fidx-update.sh lite
# It never deletes your changes. If a file here is in the way it stops and names it, and the site keeps running as it was.
set -euo pipefail
cd "${REPO:-$(dirname "${BASH_SOURCE[0]}")/../..}"; [ -d bwenge-trader ] || { echo "This is not the repository."; exit 1; }
say() { printf '\n== %s\n' "$*"; }
main() {
  say "Getting the newest version"
  local branch; branch="$(git symbolic-ref --short -q HEAD || true)"; [ "$branch" = main ] || { echo "The server is on '${branch:-no branch}', not on main. Run:  git checkout main"; exit 1; }
  git fetch -q origin main; echo "Here: $(git log -1 --format='%h %s')"; echo "New:  $(git log -1 --format='%h %s' origin/main)"
  if ! git merge-base --is-ancestor HEAD origin/main; then echo "This server has commits of its own that are not on main:"; git log --oneline origin/main..HEAD; echo "Nothing was changed. Send this text to whoever looks after the code."; exit 1; fi
  # Files changed on both sides block the update. The lockfile is rewritten by npm on its own, so it is put aside; anything else is yours to decide.
  local both; both="$(comm -12 <({ git diff --name-only HEAD; git ls-files --others --exclude-standard; } | sort -u) <(git diff --name-only HEAD origin/main | sort -u))"
  if [ -n "$both" ] && [ "$both" != package-lock.json ]; then echo "These files were changed here and in the new version:"; echo "$both"; echo "Nothing was changed. Send this text to whoever looks after the code."; exit 1; fi
  if [ "$both" = package-lock.json ]; then git stash push -q -m "server package-lock before trader update" -- package-lock.json; echo "package-lock.json from here was put aside (git stash list)."; fi
  git merge -q --ff-only origin/main
  bash bwenge-trader/deploy/setup-vps.sh
  if [ "${1:-}" = lite ] || systemctl is-enabled -q fidx-lite 2>/dev/null; then bash bwenge-trader/deploy/setup-lite.sh || echo "Lite was not installed: see above. The site itself is updated."; fi
  say "Is it really the new one?"
  local want got="" at; want="$(git rev-parse --short=9 HEAD)"; for _ in $(seq 20); do got="$(curl -fsS --max-time 5 http://127.0.0.1:5180/healthz 2>/dev/null || true)"; case "$got" in *"$want"*) break;; esac; sleep 2; done
  case "$got" in *"$want"*) echo "Yes: $got";; *) echo "NO. The files are new but the running site is not. It says: ${got:-nothing}"; echo "What runs on its port:"; (ss -ltnp 2>/dev/null || true) | grep ':5180' || echo "nothing"; echo "Send this text to whoever looks after the code."; exit 1;; esac
  at="$(sed -n 's/^PUBLIC_URL=//p' bwenge-trader/.env 2>/dev/null | tail -1 || true)"; if [ -n "$at" ]; then case "$(curl -fsS --max-time 15 "$at/healthz" 2>/dev/null || true)" in *"$want"*) echo "And $at serves it.";; *) echo "But $at does not serve this copy yet. Another copy or proxy is answering there.";; esac; fi
}
main "$@"; exit # read whole before it starts, because the update replaces this file
