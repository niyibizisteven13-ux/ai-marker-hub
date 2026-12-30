# Bwenge connector for Claude (design and status)

**Goal.** A teacher who already uses Claude can ask it about their Bwenge data. Claude supplies the intelligence and the user's own Claude plan pays for it, so Bwenge pays no per-token cost. IFA remains the free default for everyone else.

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
- Version 1 returns counts and marking statistics only. **No student names, answers or per-student marks**, because they would leave Bwenge for a third-party conversation.

## Open questions

- Showing student names or marks to Claude would send student data into a third-party conversation. Check Bwenge's privacy terms and school agreements first.
- Writes (marking, releasing marks, editing) stay out until confirmation flows are designed.

## Decisions taken (change on request)

- Counts only, no student names or marks. Open to every signed-in user, because a user can only ever reach their own data.

## Next batches

1. Test with Claude's custom-connector flow against a staging deployment; security review; cleanup job for expired rows.
2. More read-only tools: course and class lists, MySEB exam summaries, form response counts, feedback text for a single student the teacher selects.

## Marking with your own AI (Claude and ChatGPT)

Bwenge is the record: exams, marking schemes, scripts, proposed marks, audit trail, review and release. The lecturer's own Claude or ChatGPT plan does the marking through this connector, so Bwenge pays no model cost for it. Bwenge's built-in marker stays as the default for lecturers without a paid plan.

Scope `exams:mark`. Tools: `bwenge_list_exams`, `bwenge_marking_brief`, `bwenge_next_scripts`, `bwenge_propose_marks` (the only tool that saves anything; `readOnlyHint: false`), `bwenge_marking_progress`. Prompt: `mark_scripts` (the lecturer's marking rules). Code: `server/services/exams/external.ts`, `server/services/mcp/examTools.ts`, tests in `tests/mcp_exam_marking.test.ts`.

Rules enforced in code, whatever the AI says:
- Off per exam until the lecturer switches it on at `/connect` (`PUT /api/exams/:id/external-ai`). Without it, no script text is returned and nothing can be saved. Teacher-written material (the scheme) needs no switch.
- Scripts are identified by registration number only. Names and file names are never returned.
- Student text is labelled as data. Unreadable text ends with `[unclear]`.
- Every mark is checked against the question maximum and the half/whole-mark step, every question must be given, and the total is added by code (a wrong total from the AI is rejected).
- Marks are saved as AI proposals (`model: external-ai`, audit actor `external-ai`). The AI cannot confirm, override, release or change a scheme, and a mark the lecturer already set is never replaced.
- A vague scheme or marks that do not add up (`problems`) block marking and are reported first.

Not done: tested with a real Claude or ChatGPT client; the OAuth review above still applies; ChatGPT's callback address must be added to `MCP_OAUTH_EXTRA_REDIRECTS` (check OpenAI's current connector documentation for the exact address, do not guess it); page images are not sent yet, only the text Bwenge already read from the script; it is not an unattended batch (the lecturer drives the chat, and large classes should be marked in groups of about ten because of plan limits); the school's privacy position on sending answers to Anthropic or OpenAI is the lecturer's to confirm.
