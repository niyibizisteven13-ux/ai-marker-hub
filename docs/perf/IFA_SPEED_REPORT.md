# IFA response speed: measurements so far

Date: 2026-12-05. **Every number here was measured against a stub model**, not llama.cpp and not production. The stub (`scripts/ifa/perf/fake-llama.mjs`) speaks the llama.cpp API with one slot, a prompt-processing rate, a generation rate and a prompt-prefix cache; the Bwenge backend, database, authentication, billing checks and prompt assembly are the real code, run locally against PostgreSQL 16 with a Free and a Pro test account. This isolates what the *application* does. It says nothing about the model's real tokens per second on `nexus-1`; see `docs/IFA_TUNING.md` for how to measure that.

Reproduce: `scripts/ifa/perf/fake-llama.mjs` (stub), `scripts/ifa/perf/bench-chat.mjs` (client; direct versus through the backend, median and p95). Raw data: `docs/perf/ifa-app-overhead-2026-12-05.json`.

## What the pipeline trace found

| Stage | Finding | Measured |
| --- | --- | --- |
| Frontend, transport | Genuine SSE, no compression middleware in the app, `X-Accel-Buffering: no` set. The production Caddy configuration is not in the repository and was not checked. | not measured |
| Backend work before the model call | Small. | 21 to 31 ms median (after), 30 to 41 ms (before), local database |
| **System prompt sent to the local model** | **Large.** For a 61-byte question: 1,904 bytes. A timestamp to the second, database counts, a false "ACTIVE MODEL: claude-haiku-5-5" line, four copies of the language instruction and about 150 tokens of "no knowledge base match" boilerplate. The changing timestamp also defeated llama.cpp's prompt cache. | 1,904 B before; 473 B after (−75%) |
| Database work discarded by the local route | About ten queries per message built context, style examples and platform text that the local model never used. | removed for local requests |
| Slot hand-off | The queue polled every 200 ms and was not first-come-first-served. | p50 98 ms → under 1 ms |
| Extra HTTP round trip per request to verify the model | One `/v1/models` call before every generation. | cached for 10 s |

## Time to first token, same question, stub assumed at 40 prompt tokens/s and 5 generated tokens/s

The prompt-processing rate is an assumption chosen to be in the plausible range for a 4B model on 3 CPU threads. Treat the result as arithmetic about prompt size and cache reuse, not as a prediction.

| | Before | After |
| --- | --- | --- |
| System prompt | 1,904 B | 473 B |
| Warm time to first token, p50 | 11,083 ms (5 runs) | 252 ms (6 runs) |
| First request after idle (cold prefix), p95 | n/a | 4,162 ms |
| Prompt tokens processed per request / reused (stub cache) | whole prompt after the timestamp | 212 processed, 6,088 reused over 40 requests |

On a real server the gain depends on real prompt-processing speed and on how often another user's request evicts the cached prefix (one slot keeps one prefix). With several users interleaving, only the shared system prompt is reused, still about 135 tokens that used to be reprocessed.

## Application overhead (stub with near-instant model), median milliseconds added by Bwenge before the first token

| Account / history | Before | After |
| --- | --- | --- |
| Free, no history | 39 | 31 |
| Free, 8 earlier turns | 41 | 25 |
| Pro, no history | 30 | 21 |
| Pro, 8 earlier turns | 33 | 22 |

Overhead is small here because the local test database is empty and on the same machine. In production the database is not zero latency and a lecturer with many forms has more data, so measure there with `bench-chat.mjs --base https://bwenge.space`.

## Capacity with one slot (stub, 6 s per reply, 5 distinct users, 10 requests each run)

| Simultaneous users | Completed | Time to first token p50 | Notes |
| --- | --- | --- | --- |
| 1 | 10 of 10 | 255 ms | |
| 2 | 10 of 10 | 6,258 ms | the second user waits for the first reply |
| 3 | 10 of 10 | 12,296 ms | |
| 5 | 3 of 10 | 6,355 ms | 7 of 10 turned away with "handling a lot of requests": queue limit (2 waiting) and 15 s wait |

This is inherent to a single slot: throughput is one reply per reply-duration, however the queue is arranged. Real replies are longer than 30 tokens, so waits would be longer. Only measured multi-slot tuning on the real CPU (`tune-llama.py` stage 6) can say whether a second slot raises *aggregate* throughput on this hardware.

## Not done, and why

- Real tokens per second, thread and batch sweeps, flash attention, speculative decoding, native build: need `nexus-1`. Tools and a runbook are ready (`docs/IFA_TUNING.md`).
- The bottleneck classification (compute, memory bandwidth, prompt processing, backend, buffering) is only partly answered: **backend overhead and buffering are not the bottleneck in the code paths measured**, and prompt size was a large avoidable cost. Whether generation is bandwidth-bound on `nexus-1` is for the harness to show.
- Frontend rendering cost per streamed token was not measured.
