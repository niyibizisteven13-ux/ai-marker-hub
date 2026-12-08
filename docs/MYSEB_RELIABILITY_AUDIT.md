# MySEB reliability audit: what was checked, fixed and left

Checked by reading the code and running it (unit tests, a real PostgreSQL for the MySEB server, and a real Chromium against the exam page with a mock API). **Not tested on real phones, in WhatsApp, Gmail, Telegram or Classroom in-app browsers, Safari on iPhone, or with real students.**

## Fixed

| Problem | Before | Now | Evidence |
| --- | --- | --- | --- |
| **Answers lost** when a tab was closed, the browser crashed or the connection dropped | Bwenge form exams kept answers only in the tab's session storage and never on the server. The session handle was also in session storage, so a closed tab locked the student out of their own attempt. | Answers are saved on the server every few seconds (retried until it works), kept on the device under the student's own session, and the session handle survives a closed tab (12 h). The page shows "Answers saved" or "Not saved yet, kept on this device". Copies are removed after a confirmed submit. | `tests/form_exam_draft.test.ts` (5), `tests/exam_draft_client.test.ts` (6), and `scripts/qa/exam-resilience/` in a real browser: 11 of 11 pass. The same browser script on the old code fails at the first step (nothing reaches the server). |
| **A stopped student kept nothing** | A student ended by the leave rule could only submit within 90 s. | Their answers are on the server regardless; the lecturer can reinstate them. | `form_exam_draft.test.ts` |
| **Wrong answer keys marked everyone wrong, silently** | Reword an option after setting the key and every student who picks it scores 0. | `GET /api/forms/:id/quiz-check` and the `open` response report keys that match no option, missing keys, missing points, duplicate options and questions, and written questions that nobody marks. Advice only; it never blocks. | `tests/quiz_check.test.ts` (8), which also checks the check agrees with marking |
| **Automatic ending for losing focus** (MySEB browser mode) | New browser exams defaulted to "strict": a phone call or notification ended the test on the spot. | New exams default to standard rules: the lecturer's "if a student leaves" rule applies and the incident is recorded. Strict is an explicit, labelled opt-in. Existing exams keep their setting. | `myseb/backend/test/web.test.js`: new default test; the three strict tests now opt in. 85 of 85 MySEB tests pass. |
| **Extra time for one student cancelled** | (earlier batch) | Fixed in #284. | `myseb/backend/test/extend-one.test.js` |

## Fixed next: time lost to a technical problem (MySEB server)

A student's deadline was a fixed clock time, so a lecturer pause or a dropped connection silently used up their time, and a long enough pause ended them as "time up". Now a lecturer pause (`teacher`) or a lost connection (`heartbeat_lost`) stops their clock: the lost time is added back when they return, **at most 15 minutes per interruption and 30 minutes per exam**, and a student paused for longer than their remaining time is not ended while the lecturer has them paused (within those limits). Time lost to the student's own violation (leaving the page and so on) is **not** given back. It is one database rule (a trigger), so every way of resuming is covered, and the lecturer's monitor shows `given_back_seconds` per student. Tests: `myseb/backend/test/pause-giveback.test.js` (6; five fail with the rule switched off). Judgement call to review: a student who is offline on purpose gets up to 15 minutes back per drop, up to 30 in total; the caps and the incident log are the limit on that.
## Fixed next: re-marking after a key correction

When the lecturer finds a wrong answer key after students have sat the quiz, they can now fix the question and re-mark safely: `POST /api/forms/:id/regrade/preview` shows who would gain or lose marks (counts, per question, and the biggest changes, nothing is changed); `POST /api/forms/:id/regrade/apply` with `{ confirm: true, reason }` re-marks every response with the current questions. Every earlier mark is kept in the response's `_quizHistory` (who, when, why, the full previous record), repeating it changes nothing, written marks already given by AI or the lecturer are kept, and a response that changed while re-marking is skipped, not overwritten. The gradebook and courses read the stored marks, so they follow. Tests: `forms_regrade` (8) and `forms_regrade_route` (2, over HTTP). **Not built:** a screen for it in the app (API only), and notifying students whose published result changed (needs the email/notice plumbing and a decision on wording).

## Checked and fine

- **Randomised options cannot change marks.** Answers are submitted and matched by wording, never by position (tested with shuffled order and tick order).
- **Capitalisation and spacing** do not affect typed answers (folded and compared as numbers where numeric).
- **Marking totals** are recomputed by code, not taken from a model; the quiz check's total equals marking's total.
- **AI marking failures** do not give a wrong mark: a written answer without a mark is flagged `pending` and the exam-marking engine records an abstention (no mark) rather than a zero. Caveat: in a form quiz's running total a pending written answer still adds 0 until it is marked; whether the student's result page labels that total as provisional was not checked.
- **Duplicate submission** is rejected (`ALREADY_SUBMITTED`); AI marks are not overwritten.
- **Submit confirmation** is shown only after the server replies; a failed submit keeps the answers (tested in the browser with the connection down).
- **Default focus rule** in Bwenge form exams was already "record only".

## Not done, needs a decision or more work

- **No account needed:** public exams already open without a Bwenge account; PIN, institutional login and registered-student modes were not reviewed.
- **Integrity vs academic marks as separate statuses** (exam, marking, integrity) are not modelled as three separate fields; the marks are not touched by integrity events today, but this was not verified end to end.
- **A warning ladder** (3 warnings, then review) for strict browser mode, and a lecturer-visible quiz-check panel in the form builder: not built; the API exists.
- **Lost session handle** (cleared browser data, or a different device): the student must be let back in by the lecturer (existing "allow re-entry"); their server-saved answers are kept.

## Marks and integrity are independent (verified)

A student's recorded behaviour (`_exam`, `_integrity`, flags, being stopped) never changes their marks: tested in `tests/integrity_vs_marks.test.ts` for marking, re-marking and the question analysis. They are not stored as three separate status fields; that remains a modelling choice, not a correctness risk.
