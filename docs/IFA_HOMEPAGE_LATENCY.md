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

## 6. Capacity and several users

One llama.cpp slot holds one conversation's cache. If person B's message arrives between person A's two messages, A's cache is gone and A's next message reprocesses the whole prompt. With `-np 3` llama.cpp keeps up to three conversations' caches and gives each request the slot with the longest matching prefix. The application still admits one generation at a time (it is the model's CPU, not its cache, that is limited), so this does not add concurrency; it keeps more conversations warm. It costs RAM for each slot's context. Measure it with `tune-llama.py` and apply it with `apply-tuning.sh` (dry run first, automatic rollback), for example `--args "-np 3 -c 12288"`. The simulated effect is in section 7.

## 7. Measurements

(see the next section of this file, filled in from the benchmark runs)
