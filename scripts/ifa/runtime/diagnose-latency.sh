#!/usr/bin/env bash
# READ-ONLY diagnosis of slow IFA answers on the main homepage. Changes nothing, restarts nothing, prints no secrets.
# Answers four questions with evidence from the running system:
#   1. Which IFA flags is the RUNNING app process actually using (not what a file says)?
#   2. Which provider did recent homepage chats really use, and how long to the first visible token?
#   3. For each recent llama.cpp request: how many prompt tokens, and how many were reused from its cache?
#   4. How fast is prompt processing on this CPU, measured directly with one small and one long prompt?
#
#   sudo bash scripts/ifa/runtime/diagnose-latency.sh | tee /tmp/ifa-latency.txt
# Step 4 sends two short requests to the model (a few seconds each); run it when nobody is mid-conversation.
set -uo pipefail
APP="${IFA_APP_SERVICE:-nexus}"; LLAMA="${IFA_SERVICE:-ifa-afrique}"; ENDPOINT="${IFA_ENDPOINT:-http://127.0.0.1:18080}"
section() { printf '\n== %s ==\n' "$1"; }

section "1. Flags in the running app process ($APP)"
PID="$(systemctl show "$APP" -p MainPID --value 2>/dev/null)"
if [ -n "${PID:-}" ] && [ "$PID" != 0 ] && [ -r "/proc/$PID/environ" ]; then
  tr '\0' '\n' < "/proc/$PID/environ" | grep -E '^(AI_IFA_ROUTING|AI_IFA_TOOL_CALLS|AI_IFA_CANARY_USER_IDS|IFA_FAST_ENGINE|IFA_LOCAL_CHAT_ENABLED|IFA_LOCAL_MODEL_ID|IFA_LOCAL_MEMORY|IFA_LOCAL_KNOWLEDGE|IFA_FAST_MODEL_ID|IFA_LOCAL_HISTORY_BYTES|IFA_LOCAL_HISTORY_ANCHOR_PAIRS|IFA_QUEUE_MAX|IFA_QUEUE_WAIT_MS|IFA_PUBLIC_RESEARCH|AI_MODEL_ROUTING)=' \
   | sed -E 's/^(AI_IFA_CANARY_USER_IDS)=(.*)$/\1=<\2 user id(s) hidden; count: >/; ' | awk -F= '/^AI_IFA_CANARY_USER_IDS/ {n=gsub(/,/,",",$0); print "AI_IFA_CANARY_USER_IDS=<set; about " (n+1) " id(s)>"; next} {print}'
  echo "(a flag that is not listed is NOT set in the running process)"
  echo "How to read it: AI_IFA_ROUTING must be 'on' and IFA_LOCAL_CHAT_ENABLED '1' for the homepage to use the local model. If AI_IFA_CANARY_USER_IDS is set, only those accounts are routed to it."
else echo "could not read the process environment (run as root, and check the service name with IFA_APP_SERVICE=...)"; fi

section "2. Recent homepage chats: provider and time to first visible token ($APP journal)"
journalctl -u "$APP" --no-pager -n 4000 2>/dev/null | grep -E "Chat first visible token received|Chat inference completed" | tail -24 | sed -E 's/"service":"[^"]*",?//; s/\x1b\[[0-9;]*m//g' | cut -c1-260
echo "Look at: provider (ifa = local Qwen; anthropic = a paid model) and elapsedMs (time from the request arriving to the first visible token)."

section "3. Recent llama.cpp requests: prompt size and cache reuse ($LLAMA journal)"
journalctl -u "$LLAMA" --no-pager -n 6000 2>/dev/null | grep -E "new prompt|n_prompt_tokens|kv cache rm|prompt eval time|^.*\beval time" | tail -40 | cut -c1-230
echo "Look at: n_prompt_tokens (how long the prompt was) against the tokens processed in 'prompt eval time = ... / N tokens'. If N is close to n_prompt_tokens on every request, the cache is not helping."

section "4. Prompt-processing speed measured now"
python3 - "$ENDPOINT" <<'PY'
import json, sys, time, urllib.request
base = sys.argv[1]
def first_token(prompt_chars, tag):
    text = ("The quick brown fox jumps over the lazy dog. " * 200)[:prompt_chars] + f" [{tag}-{time.time()}]"   # unique tail, so the cache cannot hide the cost
    body = json.dumps({"model": "any", "stream": True, "max_tokens": 4, "temperature": 0, "cache_prompt": False, "messages": [{"role": "user", "content": text}]}).encode()
    req = urllib.request.Request(base + "/v1/chat/completions", data=body, headers={"Content-Type": "application/json"})
    t0 = time.time(); first = None; ptoks = None
    with urllib.request.urlopen(req, timeout=300) as r:
        for line in r:
            if not line.startswith(b"data: "): continue
            d = line[6:].strip()
            if d == b"[DONE]": break
            o = json.loads(d)
            if o.get("usage"): ptoks = o["usage"].get("prompt_tokens")
            if first is None and (o.get("choices") or [{}])[0].get("delta", {}).get("content"): first = time.time() - t0
    return first, ptoks
try:
    a, an = first_token(80, "small"); b, bn = first_token(2400, "long")
    print(f"small prompt: {an} tokens, first token after {a:.1f} s" if a else "small prompt: no token")
    print(f"long prompt : {bn} tokens, first token after {b:.1f} s" if b else "long prompt: no token")
    if a and b and bn and an and bn > an and b > a:
        print(f"=> prompt processing is about {(bn-an)/(b-a):.1f} tokens per second on this server")
        print("   A 600-token prompt that is NOT reused from the cache therefore costs about %.0f s before the first word." % (600/((bn-an)/(b-a))))
except Exception as e: print("measurement failed:", e)
PY
echo; echo "Done. Nothing was changed."
