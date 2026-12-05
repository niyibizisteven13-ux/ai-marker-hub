# Implementation status

Last updated: 2026-12-05.

Statuses, in order: NOT STARTED, AUDITED, IN DEVELOPMENT, IMPLEMENTED, LOCALLY TESTED, CI VERIFIED, MERGED, STAGING VERIFIED, PRODUCTION DEPLOYED, PRODUCTION VERIFIED, BLOCKED.

A status is only used when there is evidence for it. **No item below is above LOCALLY TESTED: nothing has been pushed through CI, merged, deployed or verified in production by this work.** Production could not be inspected (no credentials or SSH in this session), so production behaviour of every item is unknown.

## This batch

| Item | Status | Evidence |
| --- | --- | --- |
| File preview XSS fix (F-01) | LOCALLY TESTED | `tests/file_processor_xss.test.ts`, fails before / passes after |
| `.env.example` IFA alias fix (F-02) | LOCALLY TESTED | `tests/env_example_ifa.test.ts`, fails before / passes after |
| Local IFA chat exempt from profit guard, pause still applies (F-03) | LOCALLY TESTED | `tests/usage_memory.test.ts`, run against local PostgreSQL 16 |
| Configurable local hourly cap `IFA_LOCAL_HOURLY_REQUESTS` (F-04) | LOCALLY TESTED | unit test plus summary test |
| Honest Usage page text (F-05) | IMPLEMENTED | typecheck only; no UI test, not viewed in a browser |
| Logged usage and payment-callback failures (F-06) | LOCALLY TESTED | existing billing suites pass; the log lines themselves are not asserted |
| Payment callback test race (F-07) | LOCALLY TESTED | 5 of 5 repeated runs |
| Stale marking test corrected (F-08) | LOCALLY TESTED | `tests/written_marks_route.test.ts` |
| Deploy doc drift note (F-09) | IMPLEMENTED | documentation only |

## Existing capability (from reading the code; not re-verified in production)

| Area | Status | Notes |
| --- | --- | --- |
| Zero-credit local IFA inference | LOCALLY TESTED | `recordUsage` writes 0 credits for IFA models; existing test `local IFA inference records zero credits without debiting wallet` passes |
| Auto = local-only, no silent paid fallback | LOCALLY TESTED | `tests/ifa_provider_policy.test.ts` |
| Explicit premium (Haiku) selection | LOCALLY TESTED | routing resolved before the IFA policy; model id `claude-haiku-5-5` from `agentProvider.ts`. Provider availability is **unverified** |
| IFA streaming (SSE), one slot, bounded queue | AUDITED | code read; throughput not re-measured. Previously reported ~5 tokens/s, with 3 threads |
| IFA savings and capacity ledger | NOT STARTED | proposed in `ENGINEERING_ROADMAP.md` |
| Escalation from local to a premium model | NOT STARTED | currently throws `IFA_PREMIUM_REQUIRED` |
| MoMo payment verification (callback ignores the body, re-queries MTN) | LOCALLY TESTED | `tests/billing_momo.test.ts` |
| CI dependency audit gate with expiring allowances | AUDITED | one allowance expires 2026-12-17 |
| MySEB, Forms, AI marking accuracy, Meal Cards, Profile, Research, Litron VPN, email DNS, voice, IFA Studio | NOT STARTED (this audit) | code exists for most of these; none has been audited in this batch |
| Backups and restore | NOT STARTED | no evidence either way; nothing was checked |

## Test results this session

Run the way CI runs them: the whole suite without a database (in-memory fallback), then a curated subset against PostgreSQL.

| Run | Result |
| --- | --- |
| Typecheck (`tsc --noEmit -p .`) | clean, before and after the changes |
| `tests/*.test.ts`, no database, before changes | 1,054 tests: 1,014 pass, 0 fail, 40 skipped |
| `tests/*.test.ts`, no database, after changes | 1,062 tests: 1,022 pass, 0 fail, 40 skipped |
| `npm run test:db` against local PostgreSQL 16 (46 tests) | 46 pass |
| `usage_memory`, `billing_momo`, `production_hardening` against PostgreSQL | 50 pass; `billing_momo` also 5 of 5 repeat runs |
| `scripts/check-no-secrets.sh` | passes (after deleting two gitignored log files that my test runs generated) |

New tests: `file_processor_xss` (3), `env_example_ifa` (2), `usage_memory` (+3). The first two files were also run against the original code and fail there.

**Not CI verified.** GitHub Actions has not run on this branch. CI also provides Redis, which this container did not have; Redis-dependent paths were not exercised.

## Batch 2: IFA response speed (this branch, after PR #275 was opened)

| Item | Status | Evidence |
| --- | --- | --- |
| Lean, cache-stable local system prompt (−75% bytes) | LOCALLY TESTED | `tests/ifa_prompt_budget.test.ts`; stub measurement in `docs/perf/IFA_SPEED_REPORT.md`. Real prompt-speed effect on nexus-1 **not measured** |
| Skip discarded database work on the local route | LOCALLY TESTED | end-to-end run with stub model; no dedicated test |
| FIFO per-user queue, cached model check | LOCALLY TESTED | `tests/ifa_queue.test.ts`; hand-off 98 ms to under 1 ms (micro-benchmark) |
| Admin IFA performance endpoint, rolling metrics | LOCALLY TESTED (metrics), IMPLEMENTED (endpoint) | metrics unit tests; the HTTP endpoint was not called in a test |
| Optional fast lane, fallback to main local model | LOCALLY TESTED | `tests/ifa_fast_lane.test.ts` (two real local HTTP servers) and an end-to-end run; **no real small model was evaluated** |
| llama.cpp inspection, tuning harness, apply with rollback, native build script | LOCALLY TESTED against a fake binary; NOT RUN on nexus-1 | `tests/ifa_tune_harness.test.ts`, `tests/ifa_merge_flags.test.ts`; `apply-tuning.sh` and `build-native.sh` only syntax-checked and dry-run |
| Real llama.cpp tokens/s, thread/batch/flash/KV/speculative/native-build results | **BLOCKED** (no server access) | run `docs/IFA_TUNING.md` on nexus-1 |
| Frontend per-token rendering cost | NOT STARTED | not measured |

Tests after batch 2: 1,086 total, 1,046 pass, 0 fail, 40 skipped (need PostgreSQL); `npm run test:db`: 46 pass; typecheck clean.
