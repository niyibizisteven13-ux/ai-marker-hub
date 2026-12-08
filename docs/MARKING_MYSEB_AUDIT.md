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
- ~~No item analysis~~ Done: `GET /api/forms/:id/item-analysis` (difficulty, discrimination, distractors, reliability; see below).
- **No class-wide consistency pass** (marking one question across all scripts, or teacher-marked anchor scripts).
- Phones cannot fully enforce lockdown (see `myseb/docs/MOBILE.md`); no "unbreakable" claim is possible there.

## Item analysis (post-exam question quality)

`GET /api/forms/:id/item-analysis` (owner only, read only) returns, for the questions marked against an answer key:
difficulty (share correct); discrimination (top 27% minus bottom 27%, and the point-biserial correlation with the rest of the test); for choice questions how many chose each option overall and in the top and bottom groups; and for the whole test the mean, median, standard deviation, a 10-band distribution, Cronbach's alpha (KR-20 for right/wrong questions) and the standard error of measurement. It flags questions that were too easy or too hard, left blank, had an option nobody chose, **had negative discrimination (a likely wrong key)**, or where strong students preferred a wrong option.

Limits, stated in the response: below 30 students discrimination and distractor groups are not reported; below 10 students everything is a rough guide. Written answers and pending marks are excluded so they never look like wrong answers. Every response counts as one attempt (a student who submitted twice counts twice). Tests check the formulas against hand-computed values (`tests/item_analysis.test.ts`). **Not built:** a screen for it, Excel/CSV/PDF export, topic mastery, marking-consistency checks and comparison across semesters.

## Lecturer screens (Quiz tools)

The three quiz APIs now have a screen: on a quiz's Results page, a **Quiz tools** panel with three tabs. *Answer key check* lists problems that would mark students wrongly. *Question analysis* shows the class summary, a marks distribution, and per question how many got it right, how well it separates strong from weak students, who chose which option, and plain-language flags (such as a likely wrong key). *Re-mark* previews who would gain or lose marks, then re-marks only after a written reason is given; earlier marks are kept. The live monitor also shows `+N min given back` against a student whose clock was stopped. Checked in a real browser against a mock server (`scripts/qa/quiz-tools/`, 14 checks, desktop and 375 px, screenshots in `docs/pr/quiz-tools/`). **Not done:** not yet tried against a real class.

## Telling students, and exporting the analysis

- **Export:** the Question analysis tab now has Excel and CSV buttons (`GET /api/forms/:id/item-analysis/export.xlsx` and `.csv`, owner only). The workbook has Summary, Questions and Options sheets; text that a spreadsheet could run as a formula is neutralised. **No PDF.**
- **Telling students:** when re-marking, the lecturer can tick *Email each student whose mark changes*. It is **off by default**. Only responses whose mark really changed and that carry a valid email address are written to (the form's own email question); the message gives the old and new mark and nothing else (no reason, nothing about anyone else), is HTML-escaped, is capped at 500 emails, is sent a few at a time, and never affects the re-marking itself. The lecturer is told how many were emailed, could not be reached, or had no address. Tested with captured mail, not through a real mail provider. Students who gave no email are not told; the form has to ask for one.

## Black-glass look for the lecturer screens

The form studio (builder, results, Quiz tools) now matches the chat's black-glass design: a black canvas with a soft teal and gold glow, frosted top-level panels (blurred), plain translucent inner tiles, a frosted sticky header, a glass segmented control for the Quiz tools tabs, and amber bars with a glow in the marks chart. Blur is limited to the few top-level panels (many blurred cards would be slow), and people who ask their system for reduced transparency get solid panels. On phones the Quiz tools tabs use short labels with the full names kept for screen readers. Checked in a real browser (desktop and 375 px); screenshots in `docs/pr/black-glass/`. **Not checked:** the light theme (the studio is dark-only today), very old browsers without `backdrop-filter`, or a real device's GPU cost.
