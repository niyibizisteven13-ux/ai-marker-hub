# Marking and MySEB: audit findings and what changed

Based on reading the code and running the tests below. Nothing here was exercised against real papers or a live exam.

## Fixed in this batch

| Area | Finding | Change | Evidence |
| --- | --- | --- | --- |
| MySEB | **Extra time for one student was silently cancelled.** When the exam has a scheduled end, the sweeper marks the exam ended at that time and the student's next heartbeat ended their session ("time up"), even though the lecturer had extended that student's own deadline (an accommodation). Live monitoring also switched off for them. | The exam counts as open for a student whose own deadline is later than the exam's end (`sessions.js`). Pressing "End exam" still ends everyone at once. | `myseb/backend/test/extend-one.test.js`: failed before the fix, passes after; the full MySEB suite passes (84). |
| Marking | Second markings only happened for low-confidence answers, so a confident mistake was never re-checked. | Optional moderation sample: `EXAM_MODERATION_RATE` (default 0 = off) marks a repeatable random share of confident answers again; a different second mark is flagged for the teacher with both marks, and the first mark stands. At most `EXAM_MODERATION_MAX` (2) per script. Costs one more call per sampled answer. | `tests/exam_moderation.test.ts` (5) and an end-to-end case in `tests/exam_marking.test.ts`. |

## Found, not changed (needs a decision)

- **Time lost while paused or disconnected is not given back.** A student's deadline is a fixed time. If the lecturer pauses them, or their connection drops, the clock keeps running unless the lecturer extends them by hand. Options: add the paused time back automatically, or show the lecturer how much time was lost. This changes exam rules, so it is yours to decide.
- **No labelled set of real marked papers**, so marking accuracy is unmeasured. The benchmark scorer exists (`scripts/eval-marking.ts`).
- **No item analysis** after an exam (question difficulty, how well each question separates strong from weak students, reliability).
- **No class-wide consistency pass** (marking one question across all scripts, or teacher-marked anchor scripts).
- Phones cannot fully enforce lockdown (see `myseb/docs/MOBILE.md`); no "unbreakable" claim is possible there.
