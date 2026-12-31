# Makdive connector for Claude (design and status)

**Goal.** A teacher who already uses Claude can ask it about their Makdive data. Claude supplies the intelligence and the user's own Claude plan pays for it, so Makdive pays no per-token cost. IFA remains the free default for everyone else.

## Status

| Part | Status |
| --- | --- |
| MCP protocol core, read-only assignment tools | Implemented, tested |
| OAuth 2.1 server: discovery, dynamic client registration, authorize, PKCE S256, token, refresh rotation, revoke (`server/services/mcp/oauth.ts`) | Implemented, 10 tests incl. replay, expiry, wrong verifier, redirect abuse |
| PostgreSQL storage and migration `20261201000100_mcp_oauth` (hashes only) | Implemented; **migration not yet run on any database** |
| HTTP routes incl. `POST /mcp` and signed-in consent API (`server/routes/mcpRoutes.ts`) | Implemented; end-to-end test over real HTTP with an in-memory store |
| Consent page and connected-apps list (`/connect-claude`) | Implemented; typechecked, **never opened in a browser** |
| Off by default | `MCP_CONNECTOR_ENABLED=on` mounts everything; otherwise no route exists |
| Tested with a real Claude client | **Not done** |
| Independent security review of the OAuth code | **Not done. Do this before turning it on for real users.** |

## Turning it on (staging first)

1. Deploy, then `npx prisma migrate deploy` (adds three tables).
2. Set `MCP_CONNECTOR_ENABLED=on`. `APP_BASE_URL` must be the public address Claude will use (default `https://www.bwenge.space`); it is the OAuth issuer and must match exactly.
3. In Claude, add a custom connector with the URL `<APP_BASE_URL>/mcp`.
4. Check: the consent page opens after sign-in, "Allow" returns to Claude, a question about your assignments is answered, and Disconnect at `/connect-claude` stops it.
5. The reverse proxy must pass `/.well-known/*`, `/oauth/*` and `/mcp` to the app, and must not buffer or cache them.

Not covered yet: the `/mcp` rate limit and OAuth limiter are in-memory per process (fine for one instance). Expired requests and tokens are not cleaned up from the database yet.

## Rules the code already enforces

- Every tool is read-only and says so (`readOnlyHint`).
- A tool outside the token's scopes is invisible and reports "Unknown tool", identical to a missing one.
- A tool acts only for the token's own user id; the user id never comes from tool arguments.
- Errors never carry internal messages. Results over 20,000 characters are cut. Each call has a 15 s limit.
- Version 1 returns counts and marking statistics only. **No student names, answers or per-student marks**, because they would leave Makdive for a third-party conversation.

## Open questions

- Showing student names or marks to Claude would send student data into a third-party conversation. Check Makdive's privacy terms and school agreements first.
- Writes (marking, releasing marks, editing) stay out until confirmation flows are designed.

## Decisions taken (change on request)

- Counts only, no student names or marks. Open to every signed-in user, because a user can only ever reach their own data.

## Next batches

1. Test with Claude's custom-connector flow against a staging deployment; security review; cleanup job for expired rows.
2. More read-only tools: course and class lists, MySEB exam summaries, form response counts, feedback text for a single student the teacher selects.

## Marking with your own AI (Claude and ChatGPT)

Makdive is the record: exams, marking schemes, scripts, proposed marks, audit trail, review, annotated papers and release. The lecturer's own Claude or ChatGPT plan does the marking judgement through this connector, so Makdive pays no model cost for marking or second markings. Makdive's built-in marker stays the default for lecturers without a paid plan.

**It follows the same process as Makdive's own marker.** The AI gets the same marking rules (`SYSTEM` in `marking.ts`), the scheme in the same text form (`schemeBlock`), and each script as the same numbered transcript (`transcriptLine` over `matchAnswers`: element id, page, matched question, UNCERTAIN READING, CROSSED OUT). It returns marks in the same shape (per criterion with a reason, evidence element ids, exact quotes, confidence, reading, mapping and scheme concerns, correction, pen style). `proposeMarks` runs them through the same `finalizeQuestion` that checks Makdive's own marker: steps and limits per criterion, evidence that really is in the script, quotes that really match, flags, confidence, totals added by code. Low-confidence answers come back for a second, independent marking (`secondOpinion: true`), compared with `withSecondOpinion`, as in Makdive.

Scope `exams:mark`. Tools: `makdive_list_exams`, `makdive_marking_brief`, `makdive_create_upload_link`, `makdive_next_scripts`, `makdive_get_script_page` (a page as an image, for scripts Makdive has not read), `makdive_propose_marks`, `makdive_marking_progress`, `makdive_finish_marking`. Prompt: `mark_scripts`. Code: `server/services/exams/external.ts`, `uploadLink.ts`, `server/services/mcp/examTools.ts`. Tests: `tests/mcp_exam_marking.test.ts`, `tests/exam_upload_link.test.ts`, `tests/exam_upload_route.test.ts` (real routes and exam service over HTTP).

**Uploads.** A chat cannot carry hundreds of pages, so `makdive_create_upload_link` returns a signed link (two hours, one lecturer, one exam, can only add scripts) to a plain page at `/u/<token>`. The lecturer drops a whole folder; files go up in batches of 8 into the normal exam store (`addSubmissions`: same limits and checks, duplicates refused) and stay saved in Makdive.

**Live view.** `makdive_marking_progress` returns the class table and hardest questions for the chat, and a `liveScreen` link (`/live/<token>`, read-only, registration numbers and marks only, refreshes every 3 s). Each save also writes the exam's live event.

**Marked papers.** `makdive_finish_marking` starts Makdive's own export: for every script the scanned pages with ticks, crosses, circles and short corrections drawn by Makdive from the checked marks, a marked PDF per script, the class report and workbook. The AI draws nothing. Scripts the AI read from page images (Makdive has no regions for them) get marks and a report but no pen marks.

**Scripts photographed in the chat.** A lecturer can photograph pages in the Claude or ChatGPT app and ask it to mark them. The AI sees the photos itself and saves the result with `makdive_propose_marks` and `scannedInChat` (registration number, the name on the paper if there is one, number of pages). Makdive records the script as marks and notes only (`Submission.fromChat`, no file is stored, because a chat cannot pass the photos to a tool). The name goes into `candidateName` and is never returned by any tool. Because there is no stored copy, the quote checks that need one are not applied and each mark's confidence says so and is capped at 75%. These scripts are never offered to Makdive's own marker, get no marked PDF (the export skips them without a problem), and the per-script review screen answers `MARKED_IN_CHAT`; their marks and notes appear in the results, workbook and report. A per-script review and bulk confirmation for them in the app is not built yet.

**Notes.** `makdive_get_marking_notes` returns the saved notes for marked scripts (marks, a reason per criterion, feedback, flags, second markings; no student writing, no names) so the lecturer can give them to any AI for an appeal, a check or feedback. The same reasons are in each script's `reports/<registration>_marking.json` in the export.

**Capacity.** `makdive_marking_progress` includes `capacity`: how many scripts fit in one chat (an estimate: a photographed page costs roughly 1,800 units of the chat's memory, a transcript page about 700, the marking notes of a script about 2,500, with about 150,000 units available) and how many chats a class needs. Marking resumes in a fresh chat with "continue marking" because the tools do not depend on the chat's memory. For classes of hundreds, Makdive's own automatic overnight marking is the sensible engine, not a chat.

Rules enforced in code, whatever the AI says:
- Off per exam until the lecturer switches it on at `/connect` (`PUT /api/exams/:id/external-ai`). Without it no script text or page is returned and nothing can be saved.
- Registration numbers only. Names and file names are never returned. Student text is labelled as data.
- Marks are saved as AI proposals (`model: external-ai`, audit actor `external-ai`). The AI cannot confirm, override, release or change a scheme, and a mark the lecturer already set is never replaced.
- A vague scheme, or marks that do not add up, block marking and are reported first.

Not done: tested with a real Claude or ChatGPT client; the OAuth review above still applies; ChatGPT's callback address must be added to `MCP_OAUTH_EXTRA_REDIRECTS` (check OpenAI's current documentation, do not guess it); the live view is a signed web page, not yet an interactive panel inside the chat (Claude and ChatGPT each have their own in-chat app format; build and test those against the real clients before promising them); pen marks need Makdive's reading of the script; not an unattended batch (the lecturer drives the chat; mark in groups of about ten because of plan limits); retention of exam records and files follows `EXAM_RETENTION_MS` (default 30 days), so decide whether they should be kept longer; the school's privacy position on sending answers to Anthropic or OpenAI is the lecturer's to confirm.

## Notebooks (a person's sources, cited answers, notes)

Marking is one feature of the platform. Notebooks are another, for students, researchers and teachers: a place per subject, course or research project that holds sources and notes, and that Makdive or the person's own Claude or ChatGPT can work from. Code: `server/services/notebooks/service.ts`, `server/services/mcp/notebookTools.ts`, `server/routes/notebookRoutes.ts`; tests `tests/notebooks.test.ts`.

- **Sources.** Text (up to 200,000 characters at a time) and files (PDF, Word, slides, spreadsheets, CSV, text; up to 40 MB) read with the same extractor as the knowledge repositories (`extractForIndex`), cut into passages that keep their page, slide or sheet. A notebook holds up to 100 sources and 6,000 passages. Files do not go through the chat: `makdive_get_notebook_upload_link` gives a signed two-hour link (`/n/<token>`, adds to one notebook) and the signed-in app uses `POST /api/notebooks/:id/files`.
- **Search.** Keyword ranking (BM25 style) over the notebook, results carry the source id and page (`[S1 p.3]`), and the tool tells the AI to answer only from them and to say when the sources do not cover the question. Embedding search can be added later; nothing depends on it.
- **Notes.** A note may carry citations `{source, quote, page}`. A citation is accepted only if its quote really is in that source (checked in code), so an AI cannot invent a reference; otherwise the whole note is refused with the reason.
- **Privacy.** Notebooks are scoped to their owner (every call checks the owner; another person's notebook answers "not found"). Retention is five years (`NOTEBOOKS_DIR`). Scope `notebooks:use` is asked for on the consent screen.
- **ChatGPT.** Besides the `makdive_*` tools, the connector exposes `search` and `fetch` with the shapes ChatGPT's connectors look for (`{results:[{id,title,url}]}` and `{id,title,text,url,metadata}`). This follows OpenAI's documented convention but has not been tried against the live app.
- **Claude and ChatGPT optimisation, still to do:** tune tool descriptions against real conversations and score them with an evaluation set; cap result sizes; try structured results and the in-chat app formats of each app; measure how often each app picks the right tool.

Pages: `/notebooks` and `/notebooks/<id>` (list; sources, search with highlighted cited passages, notes; phone tabs; a copyable prompt for Claude or ChatGPT; a Notebooks entry in the sidebar). The scanner that already exists (`DocumentScanner`) is not yet connected to notebooks or exams. Not built yet: sharing a notebook with a class, quizzes and flashcards made from a notebook, embedding search, and audio sources.
