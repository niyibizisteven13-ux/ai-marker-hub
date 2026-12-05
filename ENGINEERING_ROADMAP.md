# Engineering roadmap

Priorities follow the order agreed for Bwenge: platform foundation, then core education products, then shared AI, then business tools, then ecosystem expansion. Reordering needs a written reason here.

Nothing below is a commitment to dates. Each item names the evidence that would close it.

## Next (before 2026-12-17)

1. **Renew or remove the picomatch audit allowance** (O-01). Closed by: `node scripts/audit-gate.mjs` passes after the expiry date.
2. **Savings and capacity ledger for IFA** (O-02). Log per local request: tokens, queue wait, rejections (429), and the counterfactual cost on the premium model. Admin view next to cost calibration. No schema change is needed for the first version (`UsageRecord` already stores model and tokens). Closed by: a month of real numbers.
3. **Run CI on this branch.** Nothing here has gone through GitHub Actions yet.

## Priority 0: foundation

- Security audit of authentication, session handling, cross-tenant access (IDOR) and file upload paths. Not started beyond F-01.
- Backups: confirm automated PostgreSQL backups exist, then run a restore into a scratch database. A backup counts only after a restore works.
- Durable job queue for batch grading (O-04); stop running batches in the web process.
- Dependency exceljs chain (O-06).

## Priority 1: core education

- MySEB: audit the exam lifecycle against the intended state machine (WAITING, PRECHECK, READY, ACTIVE, PAUSED, SUBMITTING, COMPLETED), including server-authoritative state, timer start and reconnection. Real-device tests for Android.
- AI marking: build a small labelled set from authorised real papers and report agreement with lecturers before any institutional claim.
- Bwenge Forms: question types and partial credit review.

## Priority 2: shared AI

- Escalation from local to premium with an explicit credit price instead of a hard error (O-03).
- Evaluate local model quality per task class on a held-out set (not the training examples); use the result to decide what may stay local.
- Concurrency measured, not guessed: benchmark time to first token, tokens/s, memory and queue wait with `scripts/ifa/runtime/benchmark-cpu.py` during a maintenance window. Decide hosted or GPU capacity from that data.
- Response cache for repeated questions; prompt caching on the premium path.

## Priority 3 and 4

Bwenge4Biz and Meal Cards (transactional integrity and offline sync audit), Bwenge4Profile and Research, voice, IFA Studio, Litron VPN end-to-end tunnel test. Audit first; no new features until the audit finds what exists.

## Constraints

- No production changes, real payments, broadcast emails or destructive migrations without explicit authorisation.
- No capacity, accuracy or savings claim without a recorded measurement.
