# Changelog

Entries describe source changes. They do not imply a change is merged or deployed.

## Unreleased (branch `claude/friendly-bardeen-2zmib4`)

### Security
- File previews: escape file names, MIME types, deck titles and spreadsheet/CSV text, and sanitise Word output, before it is rendered as HTML (`src/utils/fileProcessor.ts`). Regression tests added.

### Billing and AI
- Local IFA chat is no longer stopped by the profit guard; the admin pause still stops it (`usage.ts`).
- New `IFA_LOCAL_HOURLY_REQUESTS` (default 15) replaces the hard-coded cap.
- Usage summary exposes `ifaLocal`; the Usage page now says IFA chat uses no credits instead of advertising a credit bonus.
- Failures to record usage, and failed MoMo callback re-checks, are logged instead of swallowed. The callback `PUT` now validates the payment id like `POST`.

### IFA speed (batch 2)
- Local system prompt cut from 1,904 to 473 bytes and made identical across requests on the same day, so llama.cpp can reuse its prompt cache. Removed the timestamp, database counts, a false "ACTIVE MODEL: claude-haiku" line, repeated language rules and knowledge-base boilerplate sent when nothing matched. Knowledge passages and operator-configured adapter text are kept, under configurable budgets.
- The local route no longer runs database queries whose results it discarded (style examples, platform context, database snapshot).
- Slot queue is now event driven, first come first served, one waiting request per user (hand-off p50 98 ms to under 1 ms in a micro-benchmark); the model check is cached for 10 s; admin endpoint `/api/admin/platform/ifa/performance` reports p50/p95/p99, queue wait, token rates, outcomes and lane use (numbers only).
- Optional fast lane (`IFA_FAST_MODEL_ID`, off by default) with its own slot, falling back to the main local model, never a paid one.
- Tools: `scripts/ifa/perf/` (stub model and benchmark client), `scripts/ifa/runtime/inspect-llama.sh` (read-only), `tune-llama.py` (benchmarks llama.cpp settings on a separate port), `apply-tuning.sh` (backup, health check, automatic rollback), `merge-flags.py`, `build-native.sh` (side-by-side build). Runbook: `docs/IFA_TUNING.md`. Measurements so far: `docs/perf/IFA_SPEED_REPORT.md`.

### Configuration and docs
- `.env.example`: `IFA_LOCAL_MODEL_ID` corrected to `ifa-afrique-4b`; cap documented; legacy promotion variable marked as such.
- Added `PLATFORM_AUDIT.md`, `IMPLEMENTATION_STATUS.md`, `ENGINEERING_ROADMAP.md`, `ARCHITECTURE.md`; status note on `docs/IFA_LOCAL_CHAT_DEPLOY.md`.

### Tests
- Added `file_processor_xss`, `env_example_ifa`, and three `usage_memory` tests.
- Fixed a race in the MoMo callback test and a stale expectation in `written_marks_route`.
