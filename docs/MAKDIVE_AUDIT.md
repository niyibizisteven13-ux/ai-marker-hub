# Makdive: audit of the existing platform against the master brief

Phase 1 of the brief. Written from the repository as it is (main), not from plans. "Done" means working code with tests; "Partial" says what is missing.

## Architecture as found

TypeScript on both sides: Express server (`server.ts`, `server/`), React + Vite client (`src/`), Prisma with PostgreSQL for accounts, billing, knowledge and connector sign-in, and **JSON record stores on disk** (`OwnedRecordStore`) for examinations, documents, notebooks and files. Background work runs in `FileJobQueue` (persisted to disk, in the server process). Redis is used for caching only. The brief proposes Next.js and FastAPI: nothing here needs replacing to reach the product, and the brief itself says not to replace a working architecture. Recommendation: keep it.

## Brief against repository

| Brief | State | Evidence and gap |
|---|---|---|
| Upload scanned papers, many pages per student, order kept | Done | `exams/service.ts addSubmissions`, class PDF splitting, duplicate detection by hash |
| Marking scheme upload, versions, validation, edit | Done | `exams/scheme.ts`: criteria must add up, versions, confirmation |
| AI marking with rules, per-criterion marks, valid alternatives, partial marks | Done | `exams/marking.ts` (rules, evidence ids, exact quotes, confidence, concerns) |
| Backend totals, never trust the AI | Done | `finalizeQuestion`, totals added in code, tests |
| Unreadable handwriting flagged, never guessed | Done | review flags, uncertain readings, second marking |
| Annotated original paper: ticks, crosses, marks, corrections beside the answer | Done | `exams/annotate.ts`, `layout.ts`, `pdfGeometry.ts`; coordinates are fractions of the page (0 to 1); the PDF is reopened and checked before download (`verifyPdf.ts`) |
| Uncertain placement flagged, report fallback | Done | answers whose place is uncertain go on the summary page with a flag |
| Review: edit marks, move annotations, approve, release | Partial | `ExamReviewPage`: override, nudge, pen marks, release, history in the record. Missing: original and annotated side by side, an approval history view |
| Results and exports | Partial | statistics, workbook, report, ZIP. Missing: a results page with search and filters across exams, publish to students |
| Dashboard of real activity | Missing | no overview page built from backend data |
| Public website pages (features, how it works, ChatGPT, security, pricing, contact) | Missing | only landing, about, terms, privacy, our-story exist |
| Marking batches with live status, retry without duplicates | Partial | runs, per-script states, retry, events; no batch page with counts |
| Connector for Claude and ChatGPT | Partial | tools, consent, upload link, live page (see `BWENGE_CLAUDE_CONNECTOR.md`). Sign-in accepts Claude's redirect only; ChatGPT not yet (below) |
| Relational model for exams, questions, scripts, results, annotations | Missing | these live in JSON files. Institution isolation is by owner, not by institution |
| Institutions, roles, shared access | Partial | `Organization`, `OrganizationMember`, `User.role` exist; exams are not scoped to them |
| S3-compatible storage, encryption at rest | Missing | `FileStore` on disk with signed URLs (swap points noted in the code) |
| Redis-backed queue | Missing | disk queue in one process |
| Audit log | Partial | per-exam audit trail; `AuditLog` model exists for the platform |
| Measured accuracy against lecturer-approved marks | Partial | benchmark and handwriting evaluation exist; no report computed from real lecturer overrides |
| Data minimisation before the AI | Missing | pages go to the model whole, names on the paper included |
| Billing | Done | plans, credits, MoMo; out of scope for the first release |

## What OpenAI currently documents (checked, not assumed)

- **Files.** ChatGPT's apps format lets a tool declare file inputs with `openai/fileParams` in its descriptor; each such field then receives an object with a temporary download URL and a file id ([Apps SDK reference](https://developers.openai.com/apps-sdk/reference)). So a file attached in ChatGPT can reach a tool, which I had not been able to confirm before. Community reports describe the field sometimes arriving as a plain id ([forum](https://community.openai.com/t/mcp-tool-invocation-issues-with-openai-fileparams/1370569)), so it must be tested against the real app. Our signed upload link stays as the route that works everywhere and for large folders.
- **Sign-in.** ChatGPT uses the fixed redirect `https://chatgpt.com/connector_platform_oauth_redirect` only if the authorization server supports issuer identification (RFC 9207: the response carries `iss`, the metadata says so); otherwise a per-connector callback is used. It sends a `resource` parameter on both requests and expects it in the token. Without `offline_access` access can lapse ([OpenAI auth guide](https://developers.openai.com/plugins/build/auth.md), [MCP guide](https://developers.openai.com/api/docs/mcp)).
- **Tools.** Deep research and company knowledge expect read-only `search` and `fetch`. Both exist for notebooks; marking needs its own pair if it is to appear there.

## Where the brief and the existing work disagree (decisions needed)

1. **Look.** The brief asks for white and neutral surfaces with restrained green. The pages built so far are black and white with small glass panels. One has to be chosen for the whole app.
2. **Coordinates from the AI.** The brief has ChatGPT return page coordinates. A vision model's own coordinates are not reliable enough to place a tick beside handwriting. Bwenge grounds placement in the regions found when the handwriting was read, and the AI names the element it relied on; Bwenge converts that to page coordinates. Proposal: keep that, accept AI-given boxes only as a flagged fallback.
3. **Names reaching the AI.** The brief wants minimal personal data sent. A scanned script has the name on it. Proposal: cut the name area from the first page before it goes out, when the lecturer has a registration number to use instead.
4. **Records in files or in PostgreSQL.** Moving examinations into relational tables is the right end state for institutions, reports and isolation, and it is the largest piece of work. Proposal: put the stores behind a repository interface now, scope every record by institution, then move table by table.
5. **Engine.** The brief makes ChatGPT the primary engine. The built-in marker currently runs on Claude. Both can sit behind the same checks; which one is the default is a business choice.

## Plan, in the brief's order

- **Phase 2 (foundation):** institution scoping and roles on every record; dashboard from real data; object storage interface.
- **Phase 3:** a proper "new examination" flow with questions and marks; batch page with live counts.
- **Phase 4 (ChatGPT):** `iss` in the authorization response and metadata, the fixed ChatGPT redirect, `resource` in tokens, `offline_access`, a file-input tool for uploads, a staging run with a real ChatGPT account. This is the first thing to build, and it can only be proven with the real app.
- **Phases 5 and 6:** exist; keep improving with the evaluation below.
- **Phase 7:** side-by-side viewer and approval history in the review page.
- **Phase 8:** results page, publish, analytics from backend data.
- **Phase 9:** agreement report from lecturer overrides (AI mark against approved mark per question, correction rate, time and cost per script), run on anonymised scripts.
