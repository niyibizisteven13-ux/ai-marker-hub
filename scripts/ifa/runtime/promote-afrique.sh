#!/usr/bin/env bash
# Run as root during a maintenance window; never called by a web request.
set -Eeuo pipefail
umask 077
[[ $EUID == 0 && $# == 1 ]] || { echo "Usage: sudo bash promote-afrique.sh /root/reviewed-approval.json"; exit 1; }
APPROVAL=$(realpath "$1")
[[ -f "$APPROVAL" && "$(stat -c '%u' "$APPROVAL")" == 0 && -z "$(find "$APPROVAL" -perm /022 -print)" ]] || { echo 'Require root-owned approval file'; exit 1; }
exec 9>/run/lock/ifa-promotion.lock
flock -n 9 || { echo 'Another promotion active'; exit 1; }
read -r RUN SHA BASE_SHA REMOTE < <(python3 - "$APPROVAL" <<'PY'
import json,re,sys
a=json.load(open(sys.argv[1]))
assert a["approved"] is True and a["nativeReviewPassed"] is True and a["baseCompatibilityVerified"] is True
assert a["base"]=="McGill-NLP/AfriqueQwen3.5-4B-50Langs-Instruct-v1"
assert re.fullmatch(r"[a-f0-9-]{36}",a["runId"])
for k in ("sha256","baseGgufSha256"):assert re.fullmatch(r"[a-f0-9]{64}",a[k])
assert re.fullmatch(r"[A-Za-z0-9_-]{1,48}",a["driveRemote"])
print(a["runId"],a["sha256"],a["baseGgufSha256"],a["driveRemote"])
PY
)
[[ -n "$RUN" && -n "$SHA" && -n "$BASE_SHA" && -n "$REMOTE" ]]
command -v rclone >/dev/null
systemctl is-active --quiet ifa-afrique
systemctl is-active --quiet nexus
BASE=/opt/ifa/models/AfriqueQwen3.5-4B-50Langs-Instruct-20260917.Q4_K_M.gguf
printf '%s  %s\n' "$BASE_SHA" "$BASE" | sha256sum -c -
ROOT=/opt/ifa/approved-adapters
install -d -m 755 "$ROOT"
TARGET="$ROOT/$RUN.gguf"
NEW_MODEL="ifa-afrique-4b-${RUN:0:8}"
TMP=$(mktemp -d /root/ifa-promote.XXXXXX)
ENV=/opt/nexus/.env
DROP=/etc/systemd/system/ifa-afrique.service.d/90-reviewed-adapter.conf
FRAGMENT=$(systemctl show -p FragmentPath --value ifa-afrique)
[[ -f "$FRAGMENT" && -f "$ENV" ]]
rclone copyto "$REMOTE:IFA/connected/$RUN/adapter.gguf" "$TMP/adapter.gguf"
printf '%s  %s\n' "$SHA" "$TMP/adapter.gguf" | sha256sum -c -
[[ "$(head -c4 "$TMP/adapter.gguf")" == GGUF ]]
if [[ -e "$TARGET" ]]; then printf '%s  %s\n' "$SHA" "$TARGET" | sha256sum -c -; else install -m 644 "$TMP/adapter.gguf" "$TARGET"; fi
# Build override from the original root-owned service, not untrusted Drive data.
python3 - "$FRAGMENT" "$BASE" "$TARGET" "$NEW_MODEL" > "$TMP/override" <<'PY'
import pathlib,shlex,sys
unit,base,adapter,alias=sys.argv[1:]
lines=[s.removeprefix("ExecStart=") for s in pathlib.Path(unit).read_text().splitlines() if s.startswith("ExecStart=")]
assert len(lines)==1
args=shlex.split(lines[0])
assert args[args.index("-m")+1]==base
assert "--lora" not in args
args[args.index("--alias")+1]=alias
args.extend(["--lora",adapter])
assert all(not any(c.isspace() or c in '"\'%$;\\' for c in x) for x in args)
print("[Service]\nExecStart=\nExecStart="+" ".join(args))
PY
cp -p "$ENV" "$TMP/nexus.env"
if [[ -f "$DROP" ]]; then cp -p "$DROP" "$TMP/old.conf"; fi
SUCCESS=0
rollback(){
 if [[ $SUCCESS == 1 ]]; then return; fi
 echo "Promotion failed; restoring previous model and application config."
 if [[ -f "$TMP/old.conf" ]]; then install -m 644 "$TMP/old.conf" "$DROP"; else rm -f "$DROP"; fi
 cp -p "$TMP/nexus.env" "$ENV"
 systemctl daemon-reload
 systemctl restart ifa-afrique || true
 systemctl restart nexus || true
 echo "Review logs and backup: $TMP"
}
trap rollback EXIT
trap 'exit 130' INT TERM
install -d -m 755 "$(dirname "$DROP")"
install -m 644 "$TMP/override" "$DROP"
systemctl daemon-reload
systemctl restart ifa-afrique
for i in $(seq 1 90); do
 if curl -fsS --max-time 3 http://127.0.0.1:18080/health >/dev/null; then break; fi
 sleep 2
done
curl -fsS http://127.0.0.1:18080/v1/models | python3 -c 'import json,sys;assert any(x["id"]==sys.argv[1] for x in json.load(sys.stdin)["data"])' "$NEW_MODEL"
python3 - "$NEW_MODEL" <<'PY'
import json,sys,urllib.request
model=sys.argv[1]
body={"model":model,"messages":[{"role":"system","content":"Uri IFA, umufasha wakozwe na Bwenge. Witwa IFA."},{"role":"user","content":"Muraho! Witwa nde?"}],"max_tokens":64,"stream":True}
req=urllib.request.Request("http://127.0.0.1:18080/v1/chat/completions",data=json.dumps(body).encode(),headers={"Content-Type":"application/json"})
answer="";done=False
with urllib.request.urlopen(req,timeout=180) as r:
    for line in r:
        if not line.startswith(b"data: "):continue
        data=line[6:].strip()
        if data==b"[DONE]":done=True;break
        for c in json.loads(data).get("choices",[]):answer+=c.get("delta",{}).get("content") or ""
assert done and answer.strip()
print("Streaming smoke test:",answer)
PY
sed -i '/^IFA_LOCAL_MODEL_ID=/d' "$ENV"
printf '\nIFA_LOCAL_MODEL_ID=%s\n' "$NEW_MODEL" >> "$ENV"
systemctl restart nexus
sleep 5
systemctl is-active --quiet nexus
systemctl is-active --quiet ifa-afrique
curl -fsSL --max-time 30 https://bwenge.space/IFA >/dev/null
SUCCESS=1
echo "Activated approved model $NEW_MODEL. Previous configuration is preserved at $TMP."
