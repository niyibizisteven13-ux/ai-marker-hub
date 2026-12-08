# Changelog

## Unreleased: the AI designs a fitting background

- The plan now designs a `stage` for the subject (sky gradient, ground that fades into fog, soft contact shadow, warm/cool light) and optional scenery in a `Setting` layer; a flower gets a pale sky, green ground and grass, a spaceship a dark studio. A named background in the request is followed.
- New built-in: pink flower in a meadow.

## Unreleased: 3D Lab builds every detail you ask for, with live progress

- `POST /api/lab/build` streams progress: it lists every requirement in your request, builds the model one assembly at a time (the 3D draft grows live), builds any requirement nobody covered, then adds animation, lesson and quiz.
- The left panel shows a progress bar, the current stage and a checklist that ticks off each requested detail; the right panel keeps the checklist (e.g. 7/9).

## Unreleased: 3D Lab builds any topic reliably

- AI scenes are repaired instead of rejected (safe ids, clamped numbers, colour names, nearest shape, shortened text) and retried up to 3 times; failures say why.
- Symmetric objects: `mirror` builds the other half. New `metal`/`rough` materials, `backdrop` colour and `turntable`. Longer topics (700 characters) are accepted.
- New built-in: a sci-fi starship (hard-surface, mirrored, brushed titanium and matte armour, ion plume).

## Unreleased: 3D Lab

- New `/lab`: animated 3D lessons (heart, solar system, water, house) with lesson steps, layers, quiz, drawing, real-photo pictures and 360° backgrounds, VR/cardboard views and video recording (MP4 where supported) with the person's own voice and camera.
- AI builds a scene on any topic, optionally after a web search, with sources shown. Scenes are validated data, never code or links.

## Unreleased: black-glass look for the lecturer studio

- The form studio (builder, results, Quiz tools) uses the chat's black-glass look: black canvas with teal and gold glow, frosted panels, glass tabs, glowing chart bars; solid panels when the system asks for reduced transparency; short tab labels on phones.

## Unreleased: export the question analysis, optionally tell students after a re-mark

- Question analysis downloads as Excel (Summary, Questions, Options) or CSV, with spreadsheet-formula text neutralised.
- Re-marking can optionally email each student whose mark changed (off by default; old and new mark only; capped; the lecturer sees how many were sent, failed or had no address).

## Unreleased: quiz tools for lecturers

- A **Quiz tools** panel on a quiz's Results page: answer-key check, question analysis (difficulty, separation, option counts, reliability, flags) and re-marking with a preview and a required reason. The live exam monitor shows time given back to a student.

## Unreleased: MySEB gives back time lost to technical problems

- A lecturer pause or a dropped connection now stops the student's clock: the lost time is added back on return (max 15 min per interruption, 30 per exam). Their own violations are not given back. A paused student is no longer ended as "time up" while the lecturer has them paused (within the limits). `given_back_seconds` appears in the lecturer's monitor.
## Unreleased: re-marking after an answer-key correction

- `POST /api/forms/:id/regrade/preview` and `/regrade/apply`: see who gains or loses marks when a key is corrected, then re-mark with a reason. Original marks are kept in a per-response history; repeating changes nothing; written marks are kept. No screen yet, and students are not notified.
## Unreleased: item analysis

- `GET /api/forms/:id/item-analysis`: per-question difficulty, discrimination, distractor counts and flags (including a likely wrong key), and test reliability (Cronbach's alpha, SEM, distribution). Read only; API only for now.

## Unreleased: exam reliability

- Form exams: answers are saved on the server while the student works (retried until it works), kept on the device under the student's own session, and the session survives a closed tab or crash. A visible "Answers saved" status.
- Quiz answer-key check (`GET /api/forms/:id/quiz-check`, also returned when a quiz is opened): flags keys that match no option, missing keys or points, duplicates.
- MySEB browser mode: new exams default to standard rules (the lecturer's leave rule applies); strict is an explicit opt-in. Existing exams are unchanged.
- Details and what is not covered: `docs/MYSEB_RELIABILITY_AUDIT.md`.

## Unreleased: marking moderation and MySEB extra-time fix

- MySEB: extra time given to one student now survives the exam's scheduled end time (it used to end their session with "time up" and switch off live monitoring). Regression test added.
- Marking: optional moderation sample (`EXAM_MODERATION_RATE`, off by default) re-marks a repeatable random share of confident answers and flags disagreements. Findings and open decisions: `docs/MARKING_MYSEB_AUDIT.md`.

## Unreleased: chat composer redesign

- Composer 768px wide, 28px radius, flat; centred with the greeting before the first message and moved to the bottom after; measured so it never covers the answer. State-driven primary button (stop, send, dictation); drafts kept during generation; offline notice. Stopping keeps the partial answer. Scroll-to-bottom button and respect for manual scrolling. Answer actions now include read aloud, share and more. Details and limits in `docs/COMPOSER_REDESIGN.md`.

## Unreleased: local IFA model blocked

- The local IFA model (AfriqueQwen 4B) is blocked in code. `AI_IFA_ROUTING` and `IFA_LOCAL_CHAT_ENABLED` no longer start it; only `IFA_ALLOW_LOCAL_MODEL=on` lifts the block. Chat uses the Claude API route. The IFA code stays in the repository.

## Unreleased: Claude connector (off by default)

- Read-only MCP server (`POST /mcp`) with assignment tools returning counts only, OAuth 2.1 sign-in with PKCE and a consent page at `/connect-claude`, connected-apps list with disconnect. New tables `McpOAuth*` (migration `20261201000100_mcp_oauth`). Enabled only with `MCP_CONNECTOR_ENABLED=on`. Not tested with a real Claude client; needs a security review before real users.

Entries describe source changes. They do not imply a change is merged or deployed.

## Unreleased (branch `claude/friendly-bardeen-2zmib4`)

## Local-model failures and greetings (hotfix, after a production screenshot)
- A failing local model (offline, model not loaded, wrong alias, inference disabled, connection refused) now returns `IFA_UNAVAILABLE` with an honest message instead of the generic `AI_UPSTREAM_FAILED`, and the server log records a short credential-free reason (`detail`) next to the request id.
- Exact greetings ("Hi", "Muraho", "Bonjour") are answered instantly without the model, even with `IFA_FAST_ENGINE` off, so a slow or unavailable model cannot break them (`IFA_INSTANT_GREETINGS`, on unless set to `off`). Same eligibility as the fast engine's instant replies (local routing, plain first message), zero credits.
- Groundwork for web search and agents, not wired into chat yet: tool engine, SSRF-safe fetcher, page extractor, search providers, citations (tested); intent router (untested).

## Homepage Qwen latency fix (urgent)
- **Cause (measured with a stub model that has a llama.cpp-style prompt cache):** the homepage kept a sliding 2,400-byte window of history, so once a conversation held two long answers the start of the prompt moved on every turn and llama.cpp reprocessed about 840 of 980 prompt tokens each time. `/IFA` sends the whole conversation, so its prompt only grows at the end and almost all of it is reused. The system prompt on `main` also began with a per-second timestamp.
- History trimming is now hysteresis instead of a sliding window (`ifaHistory.ts`): it grows to a cap (`IFA_LOCAL_HISTORY_BYTES`, default 3,200) and, only when it passes it, is cut back to the newest `IFA_LOCAL_HISTORY_KEEP_BYTES` (default 1,000), found by replaying the conversation so it is stateless and deterministic. The start of the prompt stays unchanged on most turns, so llama.cpp can reuse its cache. Defaults come from a measured warm/cold trade-off (`docs/IFA_HOMEPAGE_LATENCY.md`).
- **Behaviour change to flag:** relevance recall from the fast engine (#274) now needs `IFA_LOCAL_RECALL=on` in addition to `IFA_FAST_ENGINE=on`, because it reorders the prompt start each turn. Default is the stable trim.
- Plain local chats (no files, no tools) now go through `server/services/ai/localChat.ts`, the shared fast local path, instead of the general agent runtime. Auth, plan, fair-use and billing checks are unchanged and run before it. The analytics trace is written after the answer.
- The chat card for "this question needs a premium model" (a policy decision, not an outage) now says so and offers an explicit "Answer with Haiku 5.5 · uses credits" button for that one message instead of a Retry that could never succeed; nothing switches to a paid model unless the person presses it.
- CI fix: `tests/written_marks_route.test.ts` (my earlier edit) opened a Redis client it never closed, which hung CI's database step whenever Redis was present; it now closes it.
- `apply-tuning.sh` can now set `--slot-prompt-similarity` (with `-np`) for keeping several conversations cached.
- `tests/ifa_stream.test.ts` updated for the new history policy (intent unchanged). New: `tests/ifa_history_stability.test.ts`, `tests/homepage_local_path.test.ts`.
- Tools: `scripts/ifa/perf/bench-conversation.mjs` (identical conversations through homepage and /IFA, one or several users), `scripts/ifa/runtime/diagnose-latency.sh` (read-only production diagnosis).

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
- Slot queue is now event driven, first come first served, one waiting request per user (hand-off p50 98 ms to under 1 ms in a micro-benchmark); the model check is cached for 10 s; the existing admin telemetry at `/api/ifa/performance` now also reports outcomes, lanes, queue p95 and first-token p99 (numbers only).
- Optional fast lane (`IFA_FAST_MODEL_ID`, off by default) with its own slot, falling back to the main local model, never a paid one.
- Tools: `scripts/ifa/perf/` (stub model and benchmark client), `scripts/ifa/runtime/inspect-llama.sh` (read-only), `tune-llama.py` (benchmarks llama.cpp settings on a separate port), `apply-tuning.sh` (backup, health check, automatic rollback), `merge-flags.py`, `build-native.sh` (side-by-side build). Runbook: `docs/IFA_TUNING.md`. Measurements so far: `docs/perf/IFA_SPEED_REPORT.md`.

### Configuration and docs
- `.env.example`: `IFA_LOCAL_MODEL_ID` corrected to `ifa-afrique-4b`; cap documented; legacy promotion variable marked as such.
- Added `PLATFORM_AUDIT.md`, `IMPLEMENTATION_STATUS.md`, `ENGINEERING_ROADMAP.md`, `ARCHITECTURE.md`; status note on `docs/IFA_LOCAL_CHAT_DEPLOY.md`.

### Tests
- Added `file_processor_xss`, `env_example_ifa`, and three `usage_memory` tests.
- Fixed a race in the MoMo callback test and a stale expectation in `written_marks_route`.
