#!/usr/bin/env python3
"""A fake llama-server for testing tune-llama.py. NOT a model: it only mimics the CLI flags and the /health and /completion
responses, with a made-up speed model (generation saturates with threads like a memory-bandwidth-bound CPU)."""
import json, sys, time
from http.server import BaseHTTPRequestHandler, HTTPServer

HELP = """usage: llama-server [options]
-t,    --threads N
-tb,   --threads-batch N
-b,    --batch-size N
-ub,   --ubatch-size N
-fa,   --flash-attn [on|off|auto]
-ctk,  --cache-type-k TYPE
-ctv,  --cache-type-v TYPE
-np,   --parallel N
--mlock
--no-mmap
-cb,   --cont-batching
"""  # deliberately has no --model-draft, so the speculative stage must be skipped, not guessed
if "--help" in sys.argv:
    print(HELP); sys.exit(0)
known = {"-m", "--host", "--port", "-t", "-tb", "-c", "-np", "-ngl", "-b", "-ub", "-fa", "-ctk", "-ctv", "--mlock", "--no-mmap", "-cb"}
valueless = {"--mlock", "--no-mmap", "-cb"}
args, opts, i = sys.argv[1:], {}, 0
while i < len(args):
    a = args[i]
    if a not in known: sys.stderr.write(f"error: invalid argument: {a}\n"); sys.exit(1)
    if a in valueless: opts[a] = True; i += 1
    elif a == "-fa" and (i + 1 >= len(args) or args[i + 1].startswith("-")): opts[a] = "on"; i += 1
    else: opts[a] = args[i + 1]; i += 2
threads = int(opts.get("-t", 4)); slots = int(opts.get("-np", 1)); fa = "-fa" in opts
BW_CAP = 7.0                                   # made-up bandwidth ceiling in tokens/s
gen = min(threads * 2.4, BW_CAP) * (1.04 if fa else 1.0)
pp = 9.0 * threads * (1.2 if fa else 1.0) * (1.1 if int(opts.get("-ub", 512)) >= 512 else 1.0)
last = {"prompt": ""}
def common(a, b):
    n = 0
    for x, y in zip(a, b):
        if x != y: break
        n += 1
    return n
class H(BaseHTTPRequestHandler):
    def log_message(self, *a): pass
    def send(self, obj, code=200):
        data = json.dumps(obj).encode(); self.send_response(code); self.send_header("Content-Type", "application/json"); self.end_headers(); self.wfile.write(data)
    def do_GET(self):
        self.send({"status": "ok"} if self.path == "/health" else {})
    def do_POST(self):
        body = json.loads(self.rfile.read(int(self.headers.get("Content-Length", 0))) or b"{}")
        prompt, n = body.get("prompt", ""), int(body.get("n_predict", 16))
        reuse = common(prompt, last["prompt"]) // 4 if body.get("cache_prompt", True) else 0
        total = max(1, len(prompt) // 4); last["prompt"] = prompt
        timings = {"prompt_n": total - reuse, "cache_n": reuse, "prompt_per_second": pp, "predicted_n": n, "predicted_per_second": gen / (1 + 0.2 * (slots > 1 and 0))}
        if body.get("stream"):
            self.send_response(200); self.send_header("Content-Type", "text/event-stream"); self.end_headers()
            time.sleep(0.01); self.wfile.write(b'data: {"content":"Mu"}\n\n'); self.wfile.write(b'data: {"content":"","stop":true}\n\n'); return
        self.send({"content": f"fake answer for {prompt[:20]} (t={threads})", "timings": timings})
HTTPServer(("127.0.0.1", int(opts["--port"])), H).serve_forever()
