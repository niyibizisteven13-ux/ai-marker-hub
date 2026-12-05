# Homepage Qwen latency: cause, fix, how to verify

**Symptom.** `https://bwenge.space/IFA` answers quickly. The main homepage takes about 60 seconds for the same local model (`ifa-afrique-4b`).

**Status of the evidence.** The cause below was found by reading both code paths and then measuring them with a stub model server (`scripts/ifa/perf/fake-llama.mjs`) in front of the real Bwenge backend. The stub models llama.cpp's prompt cache, but its *speed* is an assumption (prompt processing 40 tokens/s, generation 100 tokens/s in the tables), not the speed of `nexus-1`. So the **shape** of the result (how many prompt tokens are reprocessed, which turns are slow) is solid; the **seconds** are only as real as that assumed speed. Production access was not available. Section 5 gives the read-only commands that measure the real numbers on the server.

## 1. The two paths, side by side

| | `/IFA` (`POST /api/ifa/local/stream`) | Homepage (`POST /api/ai/chat`), before |
| --- | --- | --- |
| Who | administrators | everyone |
| Model | `ifa-afrique-4b` | `ifa-afrique-4b` when `AI_IFA_ROUTING=on` and the account is routed (see section 4) |
| System prompt sent to the model | 452 bytes, fixed | **1,904 bytes** with a **timestamp to the second**, database counts, a false "ACTIVE MODEL: claude-haiku-5-5" line, the language rule four times, and "no knowledge base match" boilerplate |
| Conversation history | **the whole conversation, unchanged** | **a sliding window of 2,400 bytes** (about one long answer) |
| Before the first token | model check, one slot | auth, plan and fair-use checks, intent, paywall, about ten context queries, agent runtime, model check, queue |
| Extra requests to the model | none | none (verified: one model call per message) |
| Paid credits | none | none for the local model |

## 2. Root cause

llama.cpp keeps the previous prompt in a slot's cache and reuses it **from the start, up to the first difference**. A conversation grows at its end, so if the start never changes, each turn only processes the new message.

- `/IFA` always sends `system + every earlier turn + new message`. Each prompt extends the last one, so almost everything is reused.
- The homepage prompt began with a changing timestamp and, from the third turn on, dropped the oldest exchange on every request. The start of the prompt therefore changed on **every** turn, nothing after the first few lines could be reused, and the whole ~980-token prompt was reprocessed each turn.

On a CPU, prompt processing is the slow part. About 840 uncached tokens at 14 tokens/s is 60 seconds. The code paths contain no retries, no 60 s timeout and no response buffering for the local model: the local adapter is not wrapped by the retry layer (`maxRetries: 0`), the slot queue waits at most 15 s and then returns "busy", and the stream is forwarded as it arrives. The delay is prompt processing, not routing.

## 3. What changed

1. **Lean, stable system prompt** (473 bytes, identical for the whole day): no clock, counts, model name or repeated rules. (Earlier PR, included here.)
2. **Cache-stable history** (`server/services/ai/providers/ifaHistory.ts`): instead of a sliding window, the history grows to a cap and, only when it passes it, is cut back to the newest exchanges that fit a smaller "keep" size, then grows again. The start of the prompt therefore stays the same for many turns and moves once per cut. The cut points are found by replaying the conversation, so the result depends only on the conversation text (no server-side state, same on every server, under 5 ms for 100 exchanges). Defaults: cap 3,200 bytes, keep 1,000 bytes (`IFA_LOCAL_HISTORY_BYTES`, `IFA_LOCAL_HISTORY_KEEP_BYTES`). These defaults come from the measured trade-off in section 6, not from a guess.
3. **Relevance recall now needs its own opt-in** (`IFA_LOCAL_RECALL=on` as well as `IFA_FAST_ENGINE=on`). It picks different older exchanges for each question, which changes the prompt start every turn and defeats the cache. This changes a merged feature's default: decide whether you want it.
4. **A shared, direct local path** (`server/services/ai/localChat.ts`) for plain conversation (no files, no tools): the same adapter `/IFA`-style requests use (fair single-slot queue, model check, cancellation, telemetry, `cache_prompt`), without the general agent runtime wrapped around it. Authentication, plan and fair-use checks, billing and the profit guard all run **before** it, unchanged. The analytics trace is written after the answer is finished. The administrator-only `/api/ifa/local/*` endpoints are not exposed to anyone else.
5. **No search, research, agent, document or tool planning** runs for a plain message: the route already skipped them, and the direct path has no tool loop.

Local Qwen requests record **zero credits** and never fall back to a paid model; if the local model is unavailable the request fails with a clear message (covered by a test).

## 4. Flags: what decides the path (verify them, do not assume)

| Flag | Effect on the homepage |
| --- | --- |
| `AI_IFA_ROUTING=on` | required for the homepage to use the local model at all. Off means the old route: a paid model if configured |
| `AI_IFA_CANARY_USER_IDS` | if set, **only those account ids** use the local model; everyone else keeps the old route. Check whether the people who see the 60 s are actually on the local model |
| `IFA_LOCAL_CHAT_ENABLED=1` | required; otherwise local requests fail |
| `IFA_LOCAL_MODEL_ID` | must be `ifa-afrique-4b` (or an `ifa-afrique-4b-…` alias); a mismatch fails every request |
| `IFA_FAST_ENGINE=on` | instant replies, fast definitions, adaptive answer length; with `IFA_LOCAL_RECALL=on` also relevance recall (cache-hostile) |
| `AI_IFA_TOOL_CALLS` | only adds the arithmetic and text-file tools; no effect on ordinary chat speed |
| `IFA_LOCAL_MEMORY=on` | adds recalled memory text to the prompt for opted-in users (more prompt tokens, and it varies per question) |

`scripts/ifa/runtime/diagnose-latency.sh` prints these from the **running** process, not from a file.

## 5. Verify on nexus-1 (read-only)

```bash
sudo bash scripts/ifa/runtime/diagnose-latency.sh | tee /tmp/ifa-latency.txt
```

It reports: (1) the flags the running app actually has; (2) `provider` and `elapsedMs` for recent homepage chats (`provider: ifa` means local Qwen, `anthropic` means a paid model); (3) for each recent llama.cpp request, `n_prompt_tokens` against the tokens actually processed (if they are nearly equal on every request, the cache is not helping); (4) prompt-processing speed measured now with one short and one long prompt.

Run it **before** deploying to record the baseline, and again after.

## 6. Capacity and several people (measured in the stub; verify on the server)

One llama.cpp slot holds one conversation's cache. If person B's message arrives between person A's two messages, A's cache is gone and A's next message rereads the whole prompt. This is the realistic condition for the homepage, and it hits `/IFA` too the moment more than one person uses it.

Extra slots (`-np 3`) can keep several conversations cached, **but only if slot choice is made strict**. llama.cpp gives a request the slot whose cached prompt it most resembles, using `--slot-prompt-similarity` (documented default 0.10; confirm with `llama-server --help`). Two different people's prompts share the system prompt, which is a large fraction of a short cached prompt, so at 0.10 one person's request takes over another person's slot. In the simulation, 3 slots at 0.10 changed nothing (median 10.8 s per message, same as one slot), while 3 slots at **0.50** kept every conversation warm (median 0.43 s; only the message where history is cut had to reread, 10.7 s).

The application still admits one generation at a time (generation speed is limited by the CPU, not by cache), so extra slots do not add concurrency: they only keep more conversations warm. They cost RAM for each slot's context.

To test it on `nexus-1` safely (dry run first, backup, health check, automatic rollback):

```bash
sudo bash scripts/ifa/runtime/apply-tuning.sh --args "-np 3 -c 12288 --slot-prompt-similarity 0.5"          # dry run
sudo bash scripts/ifa/runtime/apply-tuning.sh --args "-np 3 -c 12288 --slot-prompt-similarity 0.5" --yes    # apply
sudo bash scripts/ifa/runtime/diagnose-latency.sh | tee /tmp/ifa-latency-after.txt
```

`-c` is the total context shared by the slots (3 x 4096 here). Check memory with `inspect-llama.sh` first: each slot adds KV-cache memory. Judge the result from the diagnostic: `n_prompt_tokens` against the tokens actually processed should now differ a lot between consecutive messages of the same person. If the real behaviour differs from the simulation, roll back with `apply-tuning.sh --rollback`.

## 7. Measurements (stub model: **assumed** 40 prompt tokens/s and 100 generated tokens/s)

Same stub, same questions, same user histories for every row. Answers are about 1.5 KB (300 tokens), on the long side of normal. Real llama.cpp on `nexus-1` will have a different speed; what carries over is the number of prompt tokens processed per message and which messages are slow. Times scale with the real prompt speed: at half the assumed speed every time below doubles.

### One person, one conversation

| Run | First message | Later, median | Later, mean | Slowest | Prompt tokens processed (median) of prompt |
| --- | --- | --- | --- | --- | --- |
| `/IFA`, 12 messages | 3.8 s | 0.42 s | 0.4 s | 3.8 s | 16 of 2638 |
| Homepage **before** (`origin/main`), 8 messages | 14.2 s | 21.16 s | 21.1 s | 21.3 s | 842 of 974 |
| Homepage **after** (this PR), 12 messages | 4.0 s | 0.54 s | 5.1 s | 10.9 s | 19 of 573 |

Before: every message reprocessed about 840 of 975 prompt tokens because the start of the prompt changed each time. After: most messages process about 15 tokens (the new question); on every second message the history is cut back and about 425 tokens are reread (about 10.7 s at the assumed speed). `/IFA` never cuts, but this stub has no context limit: the real model's 4,096-token window is full by about message 10 (the stub's prompt reached 4,700 tokens), where `/IFA` itself has to retry with a trimmed history.

### Three people taking turns on one model (the realistic homepage condition)

| Run | First message | Later, median | Later, mean | Slowest | Prompt tokens processed (median) of prompt |
| --- | --- | --- | --- | --- | --- |
| Homepage **before**, 1 cache slot | 10.8 s | 21.12 s | 21.1 s | 21.3 s | 842 of 974 |
| Homepage **after**, 1 cache slot | 0.4 s | 10.84 s | 13.0 s | 21.3 s | 431 of 570 |
| `/IFA`, 1 cache slot (reference) | 0.4 s | 21.10 s | 21.1 s | 31.6 s | 843 of 976 |
| Homepage **after**, 3 cache slots, default similarity 0.10 | 0.4 s | 10.82 s | 13.0 s | 21.3 s | 431 of 570 |
| Homepage **after**, 3 cache slots, similarity 0.50 | 3.9 s | 0.43 s | 3.8 s | 10.7 s | 16 of 570 |
| `/IFA`, 3 cache slots, similarity 0.50 (reference) | 3.7 s | 0.32 s | 0.4 s | 3.8 s | 12 of 976 |

With one slot every message finds another person's prompt in the cache, so a message costs the size of its prompt. Before this change that was about 21 s for every message; after, history is capped, so a message costs about 10.7 s and the worst case about 21 s. `/IFA` has the same problem as soon as more than one person uses it. See section 6 for what the extra-slot rows show.

### Time before the model server receives the request

Median 25 ms for the homepage after this change, against 8 ms for `/IFA` (local PostgreSQL, same machine; it includes authentication, the plan and fair-use checks, and building the prompt). Application overhead is therefore not where the seconds go. Queue waiting time and real generation speed are not measured by the stub: read them from `/api/ifa/performance` on the server.

### What was not measured
- Real prompt-processing and generation speed on `nexus-1`, real memory use, and the browser's time from Send to the request leaving (the only awaits before it are attachment uploads, and a plain text message has none).
- Production behaviour of any flag. Run `scripts/ifa/runtime/diagnose-latency.sh` before and after deploying.

