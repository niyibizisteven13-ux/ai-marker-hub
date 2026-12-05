#!/usr/bin/env python3
"""Benchmark llama-server settings for the IFA model on THIS machine. Reproducible, read-only for production.

What it does: starts a SEPARATE temporary llama-server on its own port (default 18081) for each candidate setting, measures it
with the same prompts, stops it, and prints a table plus JSON. It never edits the systemd unit, never touches the production
port and never restarts ifa-afrique.service.

What it needs from you: a quiet machine. Candidate servers use the same CPUs and memory as production, so run it in a
maintenance window with the service stopped or drained (`sudo systemctl stop ifa-afrique`), and pass --maintenance to confirm.
Start production again afterwards. Results from a busy machine are not valid.

    python3 scripts/ifa/runtime/tune-llama.py --maintenance --binary /opt/ifa/llama/bin/llama-server \
        --model /opt/ifa/models/active.gguf --out /tmp/ifa-tune.json

Stages (each keeps the best by generation speed, requiring prompt speed not to collapse):
  1 threads sweep   2 batch / ubatch   3 flash attention   4 KV cache type   5 mmap/mlock   6 two slots (continuous batching)
  7 speculative decoding (only with --draft MODEL.gguf; the draft must share the main model's vocabulary)
Flags the installed build does not support are skipped and reported, never guessed.

Reading the result: generation on a CPU is limited by memory bandwidth, because every token streams all weights from RAM.
The report prints "effective GB/s" = model size x tokens/s. If generation speed stops rising as threads rise, the
machine is bandwidth-bound: more threads and a native build will not help generation (they help prompt processing).
Then only fewer bytes per token (smaller quantisation or model) or more tokens per weight read (speculative decoding) can.
"""
import argparse, difflib, json, os, re, shlex, signal, socket, statistics, subprocess, sys, time, urllib.request

LONG_TEXT = ("Photosynthesis is the process by which plants convert light into chemical energy. " * 40)
SHORT = "Explain in two sentences why the sky is blue."
QUALITY = [  # fixed multilingual prompts, greedy decoding: compare outputs across settings (a human must review differences)
    ("rw", "Sobanura mu magambo make icyo ibimera bikenera kugira ngo bikure."),
    ("rw", "Muraho! Witwa nde, kandi wamfasha iki?"),
    ("fr", "Explique la différence entre un nom et un verbe en deux phrases."),
    ("en", "What is 17 multiplied by 23? Show the working briefly."),
]

def free_port(port):
    with socket.socket() as s:
        return s.connect_ex(("127.0.0.1", port)) != 0

def http(method, url, body=None, timeout=300):
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body is not None else None,
                                 headers={"Content-Type": "application/json"}, method=method)
    with urllib.request.urlopen(req, timeout=timeout) as r:
        return r.read()

def rss_mb(pid):
    try:
        for line in open(f"/proc/{pid}/status"):
            if line.startswith("VmRSS:"):
                return round(int(line.split()[1]) / 1024)
    except OSError:
        return None

class Server:
    def __init__(self, binary, model, port, args):
        self.cmd = [binary, "-m", model, "--host", "127.0.0.1", "--port", str(port)] + args
        self.port, self.proc, self.load_s = port, None, None
    def __enter__(self):
        t0 = time.time()
        self.proc = subprocess.Popen(self.cmd, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, preexec_fn=os.setsid)
        deadline = t0 + 240
        while time.time() < deadline:
            if self.proc.poll() is not None:
                raise RuntimeError(f"server exited early (code {self.proc.returncode}); the flags may be invalid for this build")
            try:
                if json.loads(http("GET", f"http://127.0.0.1:{self.port}/health", timeout=3)).get("status") == "ok":
                    self.load_s = round(time.time() - t0, 1); return self
            except Exception:
                time.sleep(0.5)
        raise RuntimeError("server did not become healthy within 240 s")
    def __exit__(self, *exc):
        if self.proc and self.proc.poll() is None:
            os.killpg(os.getpgid(self.proc.pid), signal.SIGTERM)
            try: self.proc.wait(20)
            except subprocess.TimeoutExpired: os.killpg(os.getpgid(self.proc.pid), signal.SIGKILL)

def complete(port, prompt, n_predict, cache=True, stream=False, temperature=0.0):
    body = {"prompt": prompt, "n_predict": n_predict, "cache_prompt": cache, "temperature": temperature, "stream": stream}
    url = f"http://127.0.0.1:{port}/completion"
    if not stream:
        return json.loads(http("POST", url, body))
    req = urllib.request.Request(url, data=json.dumps(body).encode(), headers={"Content-Type": "application/json"})
    t0, first = time.time(), None
    with urllib.request.urlopen(req, timeout=300) as r:
        for line in r:
            if line.startswith(b"data: ") and first is None and json.loads(line[6:] or b"{}").get("content"):
                first = time.time() - t0
    return first

def measure(srv, reps, model_gb, quality=True):
    port = srv.port
    complete(port, SHORT, 8)  # warm-up (page in weights, allocate buffers)
    pps, tps, ttft, cache_new, cache_old = [], [], [], [], []
    for i in range(reps):
        r = complete(port, f"[{i}] " + LONG_TEXT, 1, cache=False)       # prompt processing, no cache
        pps.append(r["timings"]["prompt_per_second"])
        r = complete(port, SHORT + f" ({i})", 96)                       # generation speed
        tps.append(r["timings"]["predicted_per_second"])
        ttft.append(complete(port, SHORT + f" [{i}]", 8, stream=True))
    complete(port, LONG_TEXT + " A.", 1)                                # prefix cache: same long prefix, new tail
    r = complete(port, LONG_TEXT + " B different tail.", 1)
    t = r["timings"]; cache_new, cache_old = t.get("prompt_n"), t.get("cache_n")
    out = {"load_s": srv.load_s, "rss_mb": rss_mb(srv.proc.pid),
           "prompt_tok_s": round(statistics.median(pps), 2), "gen_tok_s": round(statistics.median(tps), 2),
           "gen_tok_s_min": round(min(tps), 2), "ttft_s": round(statistics.median([x for x in ttft if x]), 3) if any(ttft) else None,
           "prefix_cache": {"prompt_tokens_processed": cache_new, "prompt_tokens_reused": cache_old},
           "effective_gb_s": round(model_gb * statistics.median(tps), 1)}
    if quality:
        out["quality_outputs"] = [{"lang": lang, "prompt": p, "answer": complete(port, p, 48)["content"]} for lang, p in QUALITY]
    return out

def concurrency(port, n_clients, model_gb):
    import threading
    results = []
    def worker(i):
        r = complete(port, SHORT + f" client {i}", 64)
        results.append(r["timings"]["predicted_per_second"])
    ts = [threading.Thread(target=worker, args=(i,)) for i in range(n_clients)]
    t0 = time.time(); [t.start() for t in ts]; [t.join() for t in ts]
    return {"clients": n_clients, "per_request_tok_s": round(statistics.median(results), 2), "aggregate_tok_s": round(sum(results), 2), "wall_s": round(time.time() - t0, 1)}

def similarity(a, b):
    return round(difflib.SequenceMatcher(None, a, b).ratio(), 3)

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--binary", default="/opt/ifa/llama/bin/llama-server")
    ap.add_argument("--model", default="/opt/ifa/models/active.gguf")
    ap.add_argument("--port", type=int, default=18081)
    ap.add_argument("--baseline-args", default="-t 3 -tb 3 -c 4096 -np 1 -ngl 0", help="the production flags to compare against")
    ap.add_argument("--draft", help="draft model GGUF for speculative decoding (must share the main model's vocabulary)")
    ap.add_argument("--reps", type=int, default=3)
    ap.add_argument("--threads", default="2,3,4")
    ap.add_argument("--max-threads", type=int, default=None, help="never test above this many threads (leave CPUs for the app, Redis, Postgres)")
    ap.add_argument("--baseline-only", action="store_true", help="measure only the baseline flags (use to A/B two llama-server binaries)")
    ap.add_argument("--maintenance", action="store_true", help="confirm production is stopped or drained")
    ap.add_argument("--out", default="ifa-tune.json")
    a = ap.parse_args()
    if not a.maintenance:
        sys.exit("Refusing to run: candidate servers compete with production for CPU and RAM. Stop or drain ifa-afrique, then add --maintenance.")
    if not os.path.exists(a.binary) or not os.path.exists(a.model):
        sys.exit("binary or model not found")
    if not free_port(a.port):
        sys.exit(f"port {a.port} is in use; choose another with --port (never the production port)")
    if a.port == 18080:
        sys.exit("18080 is the production port")
    help_text = subprocess.run([a.binary, "--help"], capture_output=True, text=True).stdout + subprocess.run([a.binary, "--help"], capture_output=True, text=True).stderr
    has = lambda flag: flag in help_text
    fa_value_style = bool(re.search(r"--flash-attn\s+\[on\|off\|auto\]", help_text) or re.search(r"-fa,\s*--flash-attn\s+\[", help_text))
    model_gb = os.path.getsize(a.model) / 1e9
    base = shlex.split(a.baseline_args)
    cpus = os.cpu_count() or 1
    log = {"binary": a.binary, "model": a.model, "model_gb": round(model_gb, 2), "cpus": cpus, "baseline_args": a.baseline_args,
           "flags_supported": {f: has(f) for f in ["--flash-attn", "--cache-type-k", "--ubatch-size", "--cont-batching", "--mlock", "--no-mmap", "--model-draft", "--cache-reuse"]},
           "runs": [], "skipped": []}

    def run(name, args, quality=False, conc=0):
        print(f"\n--> {name}: {' '.join(args)}", flush=True)
        try:
            with Server(a.binary, a.model, a.port, args) as srv:
                m = measure(srv, a.reps, model_gb, quality)
                if conc: m["concurrency"] = concurrency(a.port, conc, model_gb)
        except Exception as e:
            log["skipped"].append({"name": name, "args": args, "reason": str(e)}); print(f"    skipped: {e}"); return None
        m.update(name=name, args=args); log["runs"].append(m)
        print(f"    gen {m['gen_tok_s']} tok/s | prompt {m['prompt_tok_s']} tok/s | ttft {m['ttft_s']} s | load {m['load_s']} s | rss {m['rss_mb']} MB | ~{m['effective_gb_s']} GB/s")
        return m

    def with_(args, **repl):  # replace or append flags in a base argument list
        out = list(args)
        for flag, val in repl.items():
            f = "-" + flag.replace("_", "-") if len(flag) <= 3 else "--" + flag.replace("_", "-")
            if f in out:
                i = out.index(f); out[i + 1:i + 2] = ([] if val is None else [str(val)])
            else:
                out += [f] + ([] if val is None else [str(val)])
        return out

    best = run("baseline", base, quality=True)
    if not best: sys.exit("the baseline settings did not start; fix --baseline-args first")
    baseline = best
    if a.baseline_only:
        json.dump(log, open(a.out, "w"), indent=2, ensure_ascii=False); print(f"\nbaseline only; results in {a.out}"); return
    better = lambda c, b: c and c["gen_tok_s"] > b["gen_tok_s"] * 1.03 and c["prompt_tok_s"] > b["prompt_tok_s"] * 0.7

    # 1 threads
    cur = best
    for t in [int(x) for x in a.threads.split(",")]:
        if t > (a.max_threads or cpus): log["skipped"].append({"name": f"threads {t}", "reason": "above --max-threads/CPU count"}); continue
        if t == 3: continue
        c = run(f"threads {t}", with_(base, t=t, tb=t))
        if better(c, cur): cur = c
    best_args = list(cur["args"])

    # 2 batch sizes
    if has("--ubatch-size"):
        for b, ub in [(512, 128), (1024, 256), (2048, 512)]:
            c = run(f"batch {b}/{ub}", with_(best_args, b=b, ub=ub))
            if c and c["prompt_tok_s"] > cur["prompt_tok_s"] * 1.03 and c["gen_tok_s"] >= cur["gen_tok_s"] * 0.97: cur = c; best_args = list(c["args"])
    else: log["skipped"].append({"name": "batch sweep", "reason": "--ubatch-size not supported by this build"})

    # 3 flash attention
    if has("--flash-attn"):
        c = run("flash attention on", best_args + (["-fa", "on"] if fa_value_style else ["-fa"]), quality=True)
        if better(c, cur): cur = c; best_args = list(c["args"])
    else: log["skipped"].append({"name": "flash attention", "reason": "not supported by this build"})

    # 4 KV cache type (V-cache quantisation needs flash attention in llama.cpp; quality must be reviewed)
    if has("--cache-type-k") and "-fa" in best_args:
        c = run("KV cache q8_0", best_args + ["-ctk", "q8_0", "-ctv", "q8_0"], quality=True)
        if better(c, cur): cur = c; best_args = list(c["args"])
    else: log["skipped"].append({"name": "KV cache q8_0", "reason": "needs --cache-type-k and flash attention enabled"})

    # 5 memory mapping
    if has("--mlock"):
        c = run("mlock", best_args + ["--mlock"])
        if better(c, cur): cur = c; best_args = list(c["args"])

    # 6 two slots with continuous batching: aggregate vs per-request speed
    if has("--cont-batching") or has("--parallel"):
        one = run("one slot, 2 clients (queued)", best_args, conc=2)
        two = run("two slots, 2 clients (continuous batching)", with_(best_args, np=2, c=int(dict(zip(best_args, best_args[1:])).get("-c", 4096)) * 2), conc=2)
        log["concurrency_summary"] = {"one_slot": one and one.get("concurrency"), "two_slots": two and two.get("concurrency")}
    else: log["skipped"].append({"name": "two slots", "reason": "not supported"})

    # 7 speculative decoding
    if a.draft and has("--model-draft"):
        c = run("speculative decoding", best_args + ["-md", a.draft, "--draft-max", "8", "--draft-min", "1"], quality=True)
        if better(c, cur): cur = c; best_args = list(c["args"])
    else: log["skipped"].append({"name": "speculative decoding", "reason": "no --draft model supplied (or --model-draft unsupported); not tested"})

    # quality comparison against baseline for the settings that can change numerics
    base_out = {q["prompt"]: q["answer"] for q in baseline.get("quality_outputs", [])}
    log["quality_vs_baseline"] = [{"name": r["name"], "similar": [similarity(base_out[q["prompt"]], q["answer"]) for q in r["quality_outputs"] if q["prompt"] in base_out],
                                   "identical": all(base_out.get(q["prompt"]) == q["answer"] for q in r["quality_outputs"])} for r in log["runs"] if r.get("quality_outputs") and r["name"] != "baseline"]
    log["best"] = {"name": cur["name"], "args": cur["args"], "gen_tok_s": cur["gen_tok_s"], "prompt_tok_s": cur["prompt_tok_s"],
                   "gen_speedup_vs_baseline": round(cur["gen_tok_s"] / baseline["gen_tok_s"], 2), "prompt_speedup_vs_baseline": round(cur["prompt_tok_s"] / baseline["prompt_tok_s"], 2)}
    thread_runs = sorted([r for r in log["runs"] if r["name"].startswith("threads") or r["name"] == "baseline"], key=lambda r: int(r["args"][r["args"].index("-t") + 1]))
    log["bandwidth_diagnosis"] = {"gen_by_threads": {r["args"][r["args"].index("-t") + 1]: r["gen_tok_s"] for r in thread_runs},
        "reading": "If generation stops rising as threads rise, the machine is memory-bandwidth-bound for generation."}
    json.dump(log, open(a.out, "w"), indent=2, ensure_ascii=False)
    print("\n=== summary ===")
    for r in log["runs"]: print(f"{r['name']:<46} gen {r['gen_tok_s']:>6} tok/s  prompt {r['prompt_tok_s']:>7} tok/s  ttft {r['ttft_s']}  rss {r['rss_mb']} MB")
    cs = log.get("concurrency_summary") or {}
    for label, key in (("one slot  ", "one_slot"), ("two slots ", "two_slots")):
        if cs.get(key): print(f"concurrency, 2 clients, {label}: per-request {cs[key]['per_request_tok_s']} tok/s, aggregate {cs[key]['aggregate_tok_s']} tok/s")
    print("generation tok/s by threads:", log["bandwidth_diagnosis"]["gen_by_threads"])
    for s in log["skipped"]: print(f"skipped: {s['name']}: {s['reason']}")
    print(f"\nbest: {log['best']['name']} -> gen x{log['best']['gen_speedup_vs_baseline']}, prompt x{log['best']['prompt_speedup_vs_baseline']}")
    print("Review quality_outputs in the JSON (Kinyarwanda/French/English) before adopting any KV-cache or speculative setting.")
    print(f"Full results: {a.out}. Remember to start ifa-afrique again.")

if __name__ == "__main__":
    main()
