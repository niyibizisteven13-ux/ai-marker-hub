# IFA generation-speed tuning runbook

For the AfriqueQwen 3.5 4B Q4_K_M model served by llama.cpp as `ifa-afrique.service`. **Nothing in this document has been measured on `nexus-1`**: the session that wrote it had no access to that server. Every number below that you will care about comes from running the commands here. The tools were tested against a fake `llama-server` (decisions only), never against the real model.

## 1. What actually limits speed on a CPU

Two different speeds, two different limits:

| Phase | What it is | Limited by | Helped by |
| --- | --- | --- | --- |
| Prompt processing (before the first token) | reads all prompt tokens in large matrix multiplications | CPU compute | more threads, a CPU-native build (AVX2/AVX-512/AMX), batch sizes, flash attention, **a shorter and cache-stable prompt** |
| Token generation (the 5.1 tokens/s) | reads **every model weight from RAM for every token** | memory bandwidth | fewer bytes per token (smaller quantisation or model), or more tokens per weight read (speculative decoding) |

Rule of thumb: generation speed is about `memory bandwidth / model file size`. The 4B Q4_K_M file is about 2.7 GB, so 5.1 tokens/s is about 14 GB/s of effective bandwidth. The harness prints this as `effective_gb_s`.

**This decides whether doubling is possible.** If generation speed keeps rising as you add threads, the server has bandwidth to spare and tuning can help. If it stays flat from 2 to 4 threads (the harness prints `gen_by_threads`), the virtual machine is bandwidth-limited. Then threads, flash attention and a native build will not double generation, and only the options in section 4 can. A shared 4-vCPU cloud machine often sits in that second group. Measure; do not assume.

## 2. Procedure on nexus-1

Run from a checkout of this repository on the server. Do steps 2 to 4 in a quiet hour: the benchmark competes with production for CPU and RAM.

```bash
# 1. Read-only inventory: CPU flags, llama.cpp version, which instruction sets the binary uses, service limits, supported flags.
sudo bash scripts/ifa/runtime/inspect-llama.sh | tee /tmp/ifa-inspect.txt
```

Read the "Build features seen at startup" section. If your CPU lists `avx2`/`avx512*`/`fma` and the `system_info` line shows them as `0`, a native rebuild is worth testing. If they are already `1`, a native build will give little.

```bash
# 2. Baseline and sweep on a SEPARATE port (18081). Production is stopped for the duration; never the live port.
sudo systemctl stop ifa-afrique
python3 scripts/ifa/runtime/tune-llama.py --maintenance \
  --binary /opt/ifa/llama/bin/llama-server --model /opt/ifa/models/active.gguf \
  --baseline-args "-t 3 -tb 3 -c 4096 -np 1 -ngl 0" --max-threads 4 --reps 3 --out /tmp/ifa-tune.json
sudo systemctl start ifa-afrique
```

Use the real production flags for `--baseline-args` (copy them from the `inspect` output). `--max-threads` should leave a core for Nexus, Redis and PostgreSQL if they share the machine. The run stages: threads, batch sizes, flash attention, KV-cache type, `mlock`, one versus two slots, and speculative decoding (only if you pass `--draft`, see section 4). Flags the installed build does not support are skipped and reported, never guessed.

```bash
# 3. Optional: a CPU-native build, side by side (production untouched), then an A/B of the two binaries with identical flags.
sudo bash scripts/ifa/runtime/build-native.sh --ref <the release tag your binary reports, or a reviewed newer one> --yes
sudo systemctl stop ifa-afrique
python3 scripts/ifa/runtime/tune-llama.py --maintenance --baseline-only --binary /opt/ifa/llama/bin/llama-server --model /opt/ifa/models/active.gguf --out /tmp/old.json
python3 scripts/ifa/runtime/tune-llama.py --maintenance --baseline-only --binary /opt/ifa/llama-native-*/bin/llama-server --model /opt/ifa/models/active.gguf --out /tmp/new.json
sudo systemctl start ifa-afrique
```

Adopt the native binary only if `prompt_tok_s` or `gen_tok_s` is clearly better (more than run-to-run noise: look at `gen_tok_s_min` too).

**Quality check before adopting anything.** `quality_outputs` in the JSON holds greedy (temperature 0) answers to fixed Kinyarwanda, French and English prompts for each setting that can change numbers (flash attention, KV-cache quantisation, speculative decoding). Thread and batch settings should give identical text. A person who reads Kinyarwanda must compare the answers; `quality_vs_baseline` only reports text similarity and is not a quality score.

```bash
# 4. Apply. Dry run first (prints the exact before/after command line); --yes backs up, restarts, health-checks, and rolls back automatically.
sudo bash scripts/ifa/runtime/apply-tuning.sh --args "<the best.args flags from the JSON, e.g. -t 4 -tb 4 -fa on>"
sudo bash scripts/ifa/runtime/apply-tuning.sh --args "<same>" --yes
```

The restart reloads the model (tens of seconds). While it reloads, IFA reports offline and Bwenge does **not** fall back to a paid model. The script only replaces tuning flags; it refuses to change the port, model path, host, alias or any other flag.

```bash
# 5. Verify through the whole stack (not just llama.cpp), with real numbers:
python3 scripts/ifa/runtime/benchmark.py                                   # direct to llama.cpp: first-token time, tokens/s
JWT_SECRET=... node scripts/ifa/perf/bench-chat.mjs --user <a test user id> --base https://bwenge.space --reps 8 --label after
curl -s -H "Authorization: Bearer <admin token>" "https://bwenge.space/api/ifa/performance"   # first-token p50/p95/p99, queue wait, tokens/s, cache hit % from real traffic (also shown in IFA Studio)
```

### Rollback

```bash
sudo bash scripts/ifa/runtime/apply-tuning.sh --rollback     # restores the drop-in saved before the last apply and restarts
# or by hand: sudo rm /etc/systemd/system/ifa-afrique.service.d/20-ifa-tuning.conf && sudo systemctl daemon-reload && sudo systemctl restart ifa-afrique
```

Backups of the loaded unit and previous drop-in are kept in `/var/backups/ifa/<timestamp>/`. The native build lives in its own directory and can simply be deleted.

## 3. Application-side changes already in the repository

These reduce work before the first token and are independent of llama.cpp flags. Measured here with a stub model, not the real one (see `docs/perf/IFA_SPEED_REPORT.md`):

- The system prompt sent to the local model shrank from 1,904 to 473 bytes and no longer contains a timestamp, database counts, a wrong "ACTIVE MODEL: claude-haiku" line or knowledge-base boilerplate. It is identical for every request on the same day, so llama.cpp's prompt cache can reuse it (`cache_prompt` is already on).
- The local route no longer runs database queries whose results it discards.
- The slot queue hands the slot to the next waiter immediately (FIFO, one waiter per user) instead of polling every 200 ms; the model check is cached for 10 s instead of an extra HTTP round trip per request.

## 4. Options, what they can and cannot do

| Option | Affects | Compatibility / risk | How to test |
| --- | --- | --- | --- |
| Threads, threads-batch | prompt speed mostly; generation only until bandwidth saturates | none | harness stage 1 |
| Batch / ubatch size | prompt speed | memory use grows with size | stage 2 |
| Flash attention (`-fa`) | prompt speed, long contexts; small for generation | depends on build; can slightly change numerics | stage 3 + quality outputs |
| KV cache `q8_0` | memory, long contexts; little speed gain at 4K context | requires flash attention for the V cache; can change answers | stage 4 + quality outputs |
| `--mlock` | avoids paging stalls | needs `LimitMEMLOCK` and free RAM | stage 5 |
| Two slots / continuous batching | **total** throughput under load, not single-user speed | each slot has its own context (more RAM), and slots share the same bandwidth | stage 6: compare `aggregate_tok_s` with `per_request_tok_s` |
| CPU-native build | prompt speed; generation only if currently using a generic build and not bandwidth-bound | side-by-side build, same pinned release | section 2, step 3 |
| Smaller quantisation (e.g. Q3_K_M / IQ3) | generation speed (fewer bytes), roughly proportional to file size | **quality loss, especially for Kinyarwanda**; must be evaluated on held-out Kinyarwanda, French and English sets before any adoption | download or create the GGUF, run the harness with `--model` pointing at it, then evaluate quality |
| Different 4-bit layout (e.g. Q4_0) | some CPUs have faster kernels for it | needs the same quality evaluation | same |
| Speculative decoding with a draft model | generation speed when the draft's guesses are accepted | needs a small GGUF sharing the 4B model's **vocabulary**; acceptance for Kinyarwanda is unknown and may be poor; extra RAM; the harness skips it unless you pass `--draft` | `--draft /path/draft.gguf` |
| Prompt-lookup / n-gram speculation (no draft model) | helps when answers quote the prompt (summaries, document Q&A); little for free chat | needs a build with that option | check `llama-server --help` |
| Multi-token prediction | generation speed | only works if the model file contains MTP layers and the build supports it. **Not assumed**: check the GGUF metadata and `--help` first | `inspect-llama.sh` lists related flags |
| Smaller model for lightweight requests | greetings, short Q&A, translation | a second `llama-server` (own port, RAM, CPU competing with the 4B); needs an evaluation of Kinyarwanda and French quality; **no paid fallback** | see section 5 |

### Fast lane for light requests (implemented, off by default)

Not the same thing as `IFA_FAST_ENGINE` (instant deterministic replies, fast definitions and adaptive answer lengths, added in PR #274). That works without a second model; the fast *lane* below needs one. They can be used together.

`IFA_FAST_MODEL_ID` (alias starting `ifa-fast`) enables a second local `llama-server` for greetings and short questions, chosen by the existing deterministic classifier (no extra model call). Files, images and tool turns always use the 4B model. Each lane has its own slot and queue. If the fast lane is busy, offline or not loaded **before it produces any output**, the same request runs on the main local model; it never goes to a paid model, and a failure after output has started is reported as it is. Both lanes record zero credits. Memory: the second model needs its own RAM and CPU time on the same machine, so check `inspect-llama.sh` memory and measure with `bench-chat.mjs` before enabling. Run `tune-llama.py` against the candidate small model first, and have a Kinyarwanda and French reader compare it with the 4B model on real light requests: a faster model is not automatically an acceptable one.

## 5. Realistic outcome

- If `gen_by_threads` rises with threads: expect a real gain from `-t`/`-tb` and possibly a native build. Report the measured number.
- If it is flat: the VM is bandwidth-bound. Expect little from flags. The remaining levers are fewer bytes per token (quantisation, a smaller model for simple requests) and speculative decoding. Doubling generation of the 4B model on this class of machine may simply not be possible. If the harness shows that, the honest conclusion is that the existing hardware has reached its practical limit, and the next step is a larger-bandwidth machine or a GPU, not more tuning.
- Whatever you find, prompt-processing and cache improvements (section 3) cut the time to the first token independently of this.

## 6. Results to fill in (not yet measured on nexus-1)

| Measurement | Before | After | Source |
| --- | --- | --- | --- |
| Generation tokens/s (median, min) | reported ≈ 5.1 | | `tune-llama.py` baseline vs best |
| Prompt tokens/s | | | same |
| Time to first token, short warm request | | | `benchmark.py`, `bench-chat.mjs` |
| `effective_gb_s` | ≈ 14 (derived from 5.1 × 2.7 GB) | | harness |
| RAM (RSS) | | | harness `rss_mb` |
| Two simultaneous users: per-request and aggregate tokens/s | | | harness stage 6 |
