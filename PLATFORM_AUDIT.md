# Platform audit

Audit date: 2026-12-05. Branch: `claude/friendly-bardeen-2zmib4`, based on `addbcf8`.

This is a living document. Every finding states how it was verified. **Statuses use the vocabulary in `IMPLEMENTATION_STATUS.md` and only claim what the evidence supports.**

## Scope and honesty about coverage

**Audited so far (code and local test runs only):**
AI routing and IFA provider policy, billing usage metering and the AI profit guard, MoMo payment callback, the client-side file preview pipeline, the dependency audit gate, CI configuration, existing documentation drift.

**Not yet audited:** MySEB (lifecycle, WebRTC, Android/desktop builds), Bwenge Forms beyond one route, AI marking accuracy, Meal Cards and offline sync, Bwenge4Profile/Research, Litron VPN, email DNS (SPF/DKIM/DMARC), authentication flows, the database schema and query performance, WebSockets, background jobs, mobile responsiveness and accessibility.

**No production access.** There is no SSH, no production credentials and no staging environment in this session, so nothing about `nexus-1`, `nexus.service`, `ifa-afrique.service`, Caddy, backups or live behaviour has been verified. Anything in the repo docs or in the project review about production is *reported*, not verified.

## Baseline measurements (this session, Linux container, Node 22)

| Check | Result |
| --- | --- |
| `tsc --noEmit -p .` | Clean, 33 s |
| Test suite without a database (`tests/*.test.ts`) | 1,054 tests: 1,014 pass, 0 fail, 40 skipped (need PostgreSQL), 2 m 24 s |
| `npm audit --omit=dev` | 7 moderate (exceljs → archiver → glob/minimatch chain), 0 high, 0 critical |
| TODO/FIXME/XXX markers in `server`, `src`, `shared` | 8 |

A local PostgreSQL 16 was started and the schema applied with `scripts/db-bootstrap-empty.sh` (the same script CI uses), so database-backed tests could run. See `IMPLEMENTATION_STATUS.md` for the final results.

**Test-configuration note.** Setting `DATABASE_URL` and running *every* test file at once is not a supported configuration: about 18 test entries (gradebook, dataset, knowledge repository, MySEB guard/live and others) fail with foreign-key errors because they are written for the in-memory database fallback. They pass, in the same files, with `DATABASE_URL` unset, which is how CI runs them. CI runs the whole suite without a database and then only a curated list (`npm run test:db`) against PostgreSQL. This is a trap for new contributors, not a product defect; consider making the database tests skip or isolate themselves instead of failing.

## Findings

Severity: P0 critical, P1 high, P2 medium, P3 low.

### Fixed in this batch

| ID | Sev | Finding | Root cause | Files | Verification |
| --- | --- | --- | --- | --- | --- |
| F-01 | P1 | Stored/shared-file XSS in file previews. A CSV, deck title, file name or MIME type containing HTML became live markup in the app origin. Word output from Mammoth was also rendered unsanitised. | `processFileClientSide` interpolated untrusted strings into `htmlContent`, which three components render with `dangerouslySetInnerHTML`. | `src/utils/fileProcessor.ts` | New `tests/file_processor_xss.test.ts` (3 tests) fails on the old code and passes on the fix. The Word branch uses the existing `cleanHtml` but has no automated test (no DOM in the Node test runner). |
| F-02 | P1 | `.env.example` set `IFA_LOCAL_MODEL_ID=ifa-mini-qwen-baseline`, which the code rejects. A deployment copied from the example would fail every local IFA request. | Example drifted from `isIfaModel`, which only accepts `ifa-afrique-4b…`. | `.env.example` | New `tests/env_example_ifa.test.ts` fails on the old file, passes on the fix. |
| F-03 | P1 | The profit guard could block free users from zero-cost local IFA chat. | `checkUsage` applied the `BUDGET` guard before the local-chat branch. | `server/services/billing/usage.ts` | New test in `tests/usage_memory.test.ts`: local chat passes while the guard blocks free paid-model chat; the admin pause still stops local chat. Needs PostgreSQL. |
| F-04 | P2 | The local-chat hourly cap was hard-coded at 15 and not configurable. | Constant in `usage.ts`. | `usage.ts`, `.env.example` | `IFA_LOCAL_HOURLY_REQUESTS` (1–100000, default 15); unit test for valid and invalid values. |
| F-05 | P2 | The Usage page advertised a "temporary IFA chat bonus" of monthly credits that the strict local-only gate no longer applies. | Dead promotion state still surfaced in the UI. | `src/components/settings/UsageSection.tsx`, `usage.ts` | Summary now returns `ifaLocal` (no credits, hourly cap); UI states that. Typecheck only; no UI test. The legacy `ifaFreePromotion` API field is kept for compatibility. |
| F-06 | P2 | Silent failure: `recordUsage` and the MoMo callback swallowed all errors with no log. A lost usage or payment re-check was invisible. | `catch {}` / `.catch(() => undefined)`. | `usage.ts`, `server/routes/billingRoutes.ts` | Both now log error type and ids (never bodies or phone numbers). Unknown payment ids (404) stay quiet. |
| F-07 | P2 | Flaky payment test. | The callback acknowledges with 200 and re-checks with MTN afterwards; the test read the database immediately. A race in the test, not a security hole (the forged-body half of the test passes). | `tests/billing_momo.test.ts` | Test now waits for the re-check. 5/5 repeated runs pass. Also, `PUT` now validates the payment id like `POST`. |
| F-08 | P3 | Stale test. | `normalizeAssessment` defaults `aiMarking` to **on** when unset; the test assumed off and got the Free-plan 402. The production behaviour is intentional. | `tests/written_marks_route.test.ts` | Test now sets `aiMarking: false` for the 409 case and asserts the 402 for the unset case. |
| F-09 | P2 | Documentation drift: the IFA deploy guide described the old 1.5B model and alias. | Not updated after the move to the 4B model. | `docs/IFA_LOCAL_CHAT_DEPLOY.md` | Status note added; the 4B details are labelled as operator-reported. |

### Open

| ID | Sev | Finding | Evidence | Proposed action |
| --- | --- | --- | --- | --- |
| O-01 | P1 | **The picomatch audit allowance expires on 2026-12-17.** After that date `scripts/audit-gate.mjs` stops honouring it and CI will fail if the advisory is still high severity. | `.audit-allow.json` | Re-check for a patched release before 12-17; if none, renew the allowance with a fresh reason. |
| O-02 | P1 | IFA capacity: one inference slot, two waiting requests, 15 s wait limit. Roughly one concurrent user; others receive "busy" (429). | `ifaCapacity.ts`, `ifaAdapter.ts`, `docs/IFA_PROVIDER_ROLLOUT.md` | Savings and capacity ledger (queue wait, rejections, tokens), then a measured decision on hosted or GPU capacity. Not started. |
| O-03 | P1 | Auto routing ignores the task class: reasoning-heavy requests ("compare", "debug", "analyze") go to the small local model. Files, images and tools throw `IFA_PREMIUM_REQUIRED` with no explicit premium offer. | `selectIfaRoute`, `userChatTarget` | Escalation path with a visible credit cost; evaluate local quality per task class first. |
| O-04 | P1 | Batch jobs run inside the web process and in-flight work is lost on restart; local file storage limits the platform to a single instance. | `PRODUCTION_READINESS.md` | Durable queue (BullMQ is already a dependency) before scaling. |
| O-05 | P2 | The local hourly counter is per-process when Redis is absent, so the cap resets on restart. | `countPromoRequest` | Acceptable single-instance; document, and require Redis before running more than one instance. |
| O-06 | P2 | 7 moderate production dependency advisories (exceljs chain). | `npm audit` | Evaluate an exceljs upgrade; the CI gate only fails on high or critical. |
| O-07 | P2 | The `/api/billing/momo/callback` handler acknowledges before verifying. This is safe (the body is ignored and MTN is re-queried) but means MTN will not retry if our re-check fails. | `billingRoutes.ts` | Decide whether a failed re-check should return 5xx so MTN retries; needs MTN's retry/timeout behaviour confirmed first. |
| O-08 | P2 | Several `dangerouslySetInnerHTML` sinks (`CenterWorkspace`, `RightChatSidebar`) render raw strings with no sink-level sanitising; they are only safe because their producers are. | grep, `fileProcessor.ts` | Add a shared sink helper so safety does not depend on every producer. |
| O-09 | P3 | `TEST_LOG.md` (September pilot) says the system is "READY"; it predates most of the current code. | `TEST_LOG.md` | Mark as historical. |

## Verification commands

```bash
npm run typecheck
node --test --import tsx tests/*.test.ts                       # no database: 40 tests skip
bash scripts/db-bootstrap-empty.sh && npm run test:db          # with DATABASE_URL set
node scripts/audit-gate.mjs
```

## Addendum: IFA response-speed investigation (batch 2)

| ID | Sev | Finding | Status |
| --- | --- | --- | --- |
| F-10 | P1 | The system prompt sent to the local model was about four times larger than needed (1,904 bytes for a 61-byte question) and contained a per-second timestamp that defeated llama.cpp prompt-prefix reuse, database counts, a false "ACTIVE MODEL: claude-haiku-5-5" line, a language rule repeated four times and "no knowledge base match" boilerplate that could also push small-model answers toward "the knowledge base cannot support this". | Fixed in code; effect measured with a stub only (`docs/perf/IFA_SPEED_REPORT.md`). Real effect on `nexus-1` not measured. |
| F-11 | P2 | The local route ran about ten database queries per message, then discarded most of the results. | Fixed (skipped for local runs). |
| F-12 | P2 | Slot queue polled every 200 ms, was not first-come-first-served, and let one user fill the queue. | Fixed; hand-off delay measured with old and new code. |
| O-10 | P1 | Generation speed (reported 5.1 tokens/s) is probably memory-bandwidth-bound on this VM; whether doubling is possible is **unknown** until `tune-llama.py` is run on `nexus-1`. | Open: tools and runbook delivered, needs server access. |
| O-11 | P2 | The production Caddy configuration is not in the repository, so buffering at the proxy cannot be verified from here. | Open. Check with `curl -N` against the public endpoint during a generation. |
