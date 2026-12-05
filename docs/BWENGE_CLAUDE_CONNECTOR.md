# Bwenge connector for Claude (design and status)

**Goal.** A teacher who already uses Claude can ask it about their Bwenge data. Claude supplies the intelligence and the user's own Claude plan pays for it, so Bwenge pays no per-token cost. IFA remains the free default for everyone else.

## Status

| Part | Status |
| --- | --- |
| MCP protocol core (`server/services/mcp/protocol.ts`): initialize, ping, tools/list, tools/call; stateless; scope-checked; result size and time limits | Implemented, 9 tests |
| Read-only assignment tools (`tools.ts`): list assignments, summarise one | Implemented, tested with a stub reader |
| HTTP endpoint (`POST /mcp`), wired to the assignment service | **Not built** |
| Sign-in for Claude (OAuth 2.1 with PKCE, metadata discovery, dynamic client registration, consent screen) | **Not built. Required before claude.ai can connect.** |
| Token storage (hashed, scoped, revocable, expiring) and a "Connected apps" page to revoke | **Not built** |
| Rate limits and audit log per token | **Not built** |
| Tested with a real Claude client | **Not done** |

Nothing here is mounted in `server.ts`, so it has no effect on production.

## Rules the code already enforces

- Every tool is read-only and says so (`readOnlyHint`).
- A tool outside the token's scopes is invisible and reports "Unknown tool", identical to a missing one.
- A tool acts only for the token's own user id; the user id never comes from tool arguments.
- Errors never carry internal messages. Results over 20,000 characters are cut. Each call has a 15 s limit.
- Version 1 returns counts and marking statistics only. **No student names, answers or per-student marks**, because they would leave Bwenge for a third-party conversation.

## Decisions needed from you before the next batch

1. **What may Claude see?** Counts only (current), or also student names and marks? Names and marks mean student data flows into the teacher's Claude conversation. Check Bwenge's privacy terms and any school agreements first.
2. **Who may connect?** All teachers, or Pro plans only?
3. **Writes.** None in v1. Marking, releasing marks and editing assignments should stay out until confirmation flows are designed.

## Next batches

1. Token store (Prisma migration), OAuth endpoints and consent page, `POST /mcp` mounted behind them, per-token rate limit and audit log, a settings page to revoke.
2. Test with Claude's custom-connector flow against a staging deployment.
3. More read-only tools: course and class lists, MySEB exam summaries, form response counts, feedback text for a single student the teacher selects.

Security review of the OAuth implementation is required before release. Do not hand-roll it without that review.
