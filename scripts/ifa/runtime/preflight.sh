#!/usr/bin/env bash
set -euo pipefail
# Read-only capacity assessment. The minimum is a conservative pilot threshold,
# not proof that co-hosting will be safe under production load.
available_kib=$(awk '/^MemAvailable:/{print $2}' /proc/meminfo)
disk_kib=$(df -Pk /opt | awk 'END {print $4}')
printf 'Available RAM: %s MiB\n' "$((available_kib / 1024))"
printf 'Available disk under /opt: %s MiB\n' "$((disk_kib / 1024))"
printf 'Logical CPUs: %s\n' "$(getconf _NPROCESSORS_ONLN)"
if (( available_kib < 4 * 1024 * 1024 )); then
  echo 'STOP: less than 4 GiB currently available. Do not co-host IFA on this VPS.' >&2
  exit 1
fi
if (( disk_kib < 6 * 1024 * 1024 )); then
  echo 'STOP: less than 6 GiB free under /opt.' >&2
  exit 1
fi
if (( $(getconf _NPROCESSORS_ONLN) < 2 )); then
  echo 'STOP: fewer than two logical CPUs.' >&2
  exit 1
fi
if ss -H -ltn 'sport = :18080' | grep -q .; then
  echo 'STOP: port 18080 is already occupied; inspect the existing worker/tunnel.' >&2
  exit 1
fi
echo 'Initial capacity check passed. Monitor production latency and memory during the pilot.'
