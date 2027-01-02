#!/usr/bin/env bash
# Puts Lite, the free small AI, on this server. Run it ON the server, after setup-vps.sh:
#     bash bwenge-trader/deploy/setup-lite.sh
# Safe to run again. It builds llama.cpp for this processor, downloads Qwen3.5 (Apache 2.0) and checks it, runs both as the service fidx-lite,
# which only this machine can reach, and switches Lite on in .env. The first time takes a while.
# MODEL=4b or MODEL=2b picks the size; otherwise 4b, or 2b where the memory is too small for it.
# What it learned in our own training (apps/server/brain/chat) is laid over the model when that file is there. OWN=off leaves it out.
# To switch it off:  bash bwenge-trader/deploy/setup-lite.sh off
set -euo pipefail
cd "$(dirname "${BASH_SOURCE[0]}")/.."; LITE_DIR=/opt/fidx-lite; PORT=8099
SUDO=""; [ "$(id -u)" -ne 0 ] && SUDO="sudo"
say() { printf '\n== %s\n' "$*"; }
[ -f .env ] || { echo "Run setup-vps.sh first."; exit 1; }
restart() { if systemctl list-unit-files bwenge-trader.service 2>/dev/null | grep -q bwenge-trader; then $SUDO systemctl restart bwenge-trader; else echo "Now restart the app yourself: pm2 restart bwenge-trader --update-env"; fi; }
if [ "${1:-}" = "off" ]; then
  $SUDO systemctl disable --now fidx-lite 2>/dev/null || true; $SUDO sed -i 's/^LITE_URL=/# LITE_URL=/' .env; restart
  echo "Lite is off. Its files are still in $LITE_DIR."; exit 0
fi

say "Checking the server"
CPUS=$(nproc); THREADS=$(( CPUS > 1 ? CPUS - 1 : 1 )); FREE=$(awk '/MemAvailable/{printf "%d", $2/1024}' /proc/meminfo)
# What a running Lite holds comes free when it is replaced.
if systemctl is-active -q fidx-lite; then FREE=$((FREE + $(systemctl show fidx-lite -p MemoryCurrent --value | awk '{printf "%d", $1/1048576}'))); fi
$SUDO mkdir -p "$LITE_DIR"; DISK=$(df -Pm "$LITE_DIR" | awk 'NR==2{print $4}'); echo "$CPUS processors, $FREE MB of memory free, $DISK MB of disk free"
if [ -z "${MODEL:-}" ]; then if [ "$FREE" -ge 9500 ]; then MODEL=4b; else MODEL=2b; fi; fi
case "$MODEL" in
  4b) NEED=9500; CAP=9000; SUM=3874209241c9a397e2f62cd3f70f80fd2dfbf0dfccb6838416bdb48a714e8630; FAST=" --spec-type draft-mtp --spec-draft-n-max 3";; # drafts ahead, a quarter faster
  2b) NEED=4200; CAP=4000; FAST=""; SUM=aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223;;
  *) echo "MODEL is 4b or 2b."; exit 1;;
esac
[ "$FREE" -ge "$NEED" ] || { echo "The $MODEL model needs $NEED MB of free memory. Nothing was changed."; exit 1; }
[ -f "$LITE_DIR/$MODEL.gguf" ] || [ "$DISK" -ge 6000 ] || { echo "It needs 6 GB of free disk. Nothing was changed."; exit 1; }
echo "Model: Qwen3.5 $MODEL"

say "The engine (llama.cpp)"
COMMIT=df52187bb1171f24e01729e6302c49a58fa617ac; SRC="$LITE_DIR/source"
if [ "$(cat "$LITE_DIR/engine.txt" 2>/dev/null || true)" != "$COMMIT" ]; then
  if ! { command -v cmake && command -v g++ && command -v make; } >/dev/null; then $SUDO apt-get update -qq; $SUDO apt-get install -y -qq cmake g++ make; fi
  $SUDO mkdir -p "$SRC"; $SUDO chown "$(id -u)" "$SRC"
  git -C "$SRC" init -q; git -C "$SRC" fetch -q --depth 1 https://github.com/ggml-org/llama.cpp "$COMMIT"; git -C "$SRC" checkout -q -f FETCH_HEAD
  cmake -S "$SRC" -B "$SRC/build" -DCMAKE_BUILD_TYPE=Release -DGGML_NATIVE=ON -DBUILD_SHARED_LIBS=OFF -DLLAMA_BUILD_TESTS=OFF -DLLAMA_BUILD_EXAMPLES=OFF -DLLAMA_OPENSSL=OFF >/dev/null
  # One processor stays free, so the site keeps answering meanwhile.
  nice -n 15 cmake --build "$SRC/build" --target llama-server -j "$THREADS"
  $SUDO install -m 755 "$SRC/build/bin/llama-server" "$LITE_DIR/llama-server.new"; $SUDO mv "$LITE_DIR/llama-server.new" "$LITE_DIR/llama-server"; echo "$COMMIT" | $SUDO tee "$LITE_DIR/engine.txt" >/dev/null
else echo "Already built."; fi

say "The model"
if [ ! -f "$LITE_DIR/$MODEL.gguf" ]; then
  TOKEN="$(curl -fsS 'https://auth.docker.io/token?service=registry.docker.io&scope=repository:ai/qwen3.5:pull' | node -e 'let s="";process.stdin.on("data",(d)=>s+=d).on("end",()=>console.log(JSON.parse(s).token))')"
  $SUDO curl -fL --progress-bar -H "Authorization: Bearer $TOKEN" -o "$LITE_DIR/$MODEL.part" "https://registry-1.docker.io/v2/ai/qwen3.5/blobs/sha256:$SUM"
  # A damaged file is never used; the next run writes over it.
  echo "$SUM  $LITE_DIR/$MODEL.part" | sha256sum -c --quiet || { echo "The download is damaged. Run this again."; exit 1; }
  $SUDO mv "$LITE_DIR/$MODEL.part" "$LITE_DIR/$MODEL.gguf"; $SUDO chmod 644 "$LITE_DIR/$MODEL.gguf"
else echo "Already here."; fi

# Our own training: a small file over the model. Used only when it is whole and made for this size.
# At full strength it talks worse, so the .json says how strongly it is laid over the model. The exams chose that number.
LEARNED=""; TRAINED="apps/server/brain/chat/fidx-chat-$MODEL"
if [ "${OWN:-on}" != off ] && [ -f "$TRAINED.gguf" ] && [ -f "$TRAINED.json" ]; then
  WANT="$(node -e 'console.log(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).sha256??"")' "$TRAINED.json")"
  if [ "$(sha256sum "$TRAINED.gguf" | cut -d' ' -f1)" = "$WANT" ]; then $SUDO install -m 644 "$TRAINED.gguf" "$LITE_DIR/$MODEL-own.gguf"; STRENGTH="$(node -e 'const s=Number(JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")).strength);console.log(s>0&&s<=1?s:1)' "$TRAINED.json")"; LEARNED=" --lora-scaled $LITE_DIR/$MODEL-own.gguf:$STRENGTH"; echo "With our own training, at strength $STRENGTH."; else echo "The training file is damaged, so it is left out."; fi
fi
# A second training writes the answers, and the first then only chooses the tools. It is loaded at strength 0: the app asks for it by name.
SECOND="$TRAINED-answers"; ONE="$LEARNED"
if [ -n "$LEARNED" ] && [ -f "$SECOND.gguf" ] && [ -f "$SECOND.json" ]; then
  read -r WANT STRENGTH < <(node -e 'const j=JSON.parse(require("fs").readFileSync(process.argv[1],"utf8")),s=Number(j.strength);console.log(j.sha256??"",s>0&&s<=1?s:1)' "$SECOND.json")
  if [ "$(sha256sum "$SECOND.gguf" | cut -d' ' -f1)" = "$WANT" ]; then $SUDO install -m 644 "$SECOND.gguf" "$LITE_DIR/$MODEL-answers-$STRENGTH.gguf"; LEARNED="$LEARNED,$LITE_DIR/$MODEL-answers-$STRENGTH.gguf:0"; echo "A second training writes the answers, at strength $STRENGTH."; else echo "The second training is damaged and left out."; fi
fi

say "Starting it"
start() {
$SUDO tee /etc/systemd/system/fidx-lite.service >/dev/null <<UNIT
# Lite, the free small AI of the trader site. Made by deploy/setup-lite.sh. Check it with:  systemctl status fidx-lite
[Unit]
Description=Fidxtrade Lite (Qwen3.5 $MODEL)
After=network.target

[Service]
ExecStart=$LITE_DIR/llama-server -m $LITE_DIR/$MODEL.gguf --host 127.0.0.1 --port $PORT -c 40960 -np 3 --kv-unified -t $THREADS -tb $CPUS --jinja --reasoning-budget 0 --cache-ram 256$FAST$LEARNED
DynamicUser=yes
Restart=always
RestartSec=5
# The site always goes first.
Nice=10
CPUWeight=30
MemoryMax=${CAP}M
OOMScoreAdjust=800
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
PrivateTmp=true

[Install]
WantedBy=multi-user.target
UNIT
$SUDO systemctl daemon-reload; $SUDO systemctl enable -q fidx-lite; $SUDO systemctl restart fidx-lite
for _ in $(seq 60); do curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 && break; sleep 2; done
curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1
}
if ! start && [ "$LEARNED" != "$ONE" ]; then echo "It does not start with both trainings. Going on with the first."; LEARNED="$ONE"; fi
if ! { curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null 2>&1 || start; } && [ -n "$LEARNED" ]; then echo "It does not start with our training. Going on without it."; LEARNED=""; start || true; fi
curl -fsS "http://127.0.0.1:$PORT/health" >/dev/null || { $SUDO journalctl -u fidx-lite -n 15 --no-pager; echo "Lite did not start. The site was not changed."; exit 1; }
SPEED="$(curl -fsS "http://127.0.0.1:$PORT/v1/chat/completions" -H 'content-type: application/json' -d '{"messages":[{"role":"user","content":"Explain a stop loss in three sentences."}],"max_tokens":120,"chat_template_kwargs":{"enable_thinking":false}}' | node -e 'let s="";process.stdin.on("data",(d)=>s+=d).on("end",()=>console.log((JSON.parse(s).timings?.predicted_per_second??0).toFixed(1)))')"
echo "It writes $SPEED tokens a second here."
if [ "$MODEL" = 4b ] && awk "BEGIN{exit !($SPEED < 5)}"; then echo "That is slow to read. MODEL=2b is about twice as fast, and wrong more often."; fi

if ! $SUDO grep -q '^LITE_URL=' .env; then printf '\nLITE_URL=http://127.0.0.1:%s\nLITE_ROOM=32768\n' "$PORT" | $SUDO tee -a .env >/dev/null; fi
restart; echo; echo "Done. Lite is on."
