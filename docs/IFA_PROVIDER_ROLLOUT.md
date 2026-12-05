# IFA tier-aware provider (opt-in)
Default behavior is unchanged. No API key deletion or subscription changes. On single-process Nexus, IFA uses the installed loopback-only llama.cpp endpoint with verified model alias, one generation slot (also shared with /IFA), two waiting requests and a 15-second wait limit. Output cap 512 tokens; conservative context budget preserves current input/system/tool results and drops only oldest complete plain-chat pairs. CPU inference is slow: keep one slot until measured capacity supports more. External token charge is zero for reserved IFA model IDs, but normal plan quotas/action credits and admin pause remain. Existing model providers and marking/scan APIs are retained.

After CI and staging verification, set AI_IFA_ROUTING=on in /opt/nexus/.env and restart nexus during a maintenance window. FREE supported text chat uses IFA only, including no paid fallback on busy/offline. Paid GO/STARTER/PRO/PLUS/INSTITUTION routine chat and explicitly supported local tools use IFA; advanced chat keeps existing provider. The normal text stream uses a compact prompt preserving language, learning mode and retrieved evidence rather than the large cloud-agent prompt. File/vision and complex tool chat workflows are not switched to IFA. Free unsupported ordinary chat features return a limitation rather than silently invoking a paid model. Scheduled work, structured extraction, specialized form/education/business/feature-builder routes, legacy APIs, existing scan/marking, safety audit and other embeddings retain their existing provider rules. Only the main text stream opts into tier routing; free chat avoids optional semantic library auto-routing and sentiment calls, without disabling safety scans. Paid memory preferences/recall remain included in the local prompt. This is NOT a platform-wide paid-API kill switch. Free plan credits still apply. Do not claim API savings without usage records.

AI_IFA_TOOL_CALLS=on is a separate experimental gate for local create_text_file and calculate_arithmetic tools, only explicit text-file or arithmetic requests. Verify native llama.cpp function-call streaming and correct schema/loop behavior first. No administrative, marking, payment, web or arbitrary code execution tool is exposed in this local mode. AgentRuntime now enforces the offered tool list server-side for all providers, not only in prompts. Test existing scheduled/proposal and tool routes before activation.

Rollback: set AI_IFA_ROUTING=off and AI_IFA_TOOL_CALLS=off, restart nexus. Existing Claude/complex adapters remain configured. Do not stop ifa-afrique.service.

## Selected-account rollout
Before setting AI_IFA_ROUTING=on in production, configure AI_IFA_CANARY_USER_IDS to a comma-separated list of actual authenticated database user IDs (not email addresses). All other users keep their previous provider routing. A configured empty list disables routing for everyone. Removing the variable entirely allows global rollout, which should only happen after representative load tests. Start with AI_IFA_TOOL_CALLS=off; enable it only after tool smoke testing. Admin-only /IFA remains independent. Existing API keys and service settings are unchanged. Check both a selected FREE account and a nonselected account; inspect provider and usage logs, not just answer wording. Never print .env or session tokens.


## Temporary free chat credits

With IFA routing enabled for the account and `IFA_LOCAL_CHAT_ENABLED=1`, set
`IFA_FREE_CREDITS_UNTIL` to the campaign end time in ISO 8601 format with a timezone.
Use the deployed model alias `IFA_LOCAL_MODEL_ID=ifa-afrique-4b`.
Eligible signed-in Free accounts can use up to 500 credits a month for regular text chat,
with 350 per week, 120 per day, 75 per five hours, and 15 admitted requests per hourly window.
Higher existing admin-configured credit allowances are preserved. The hourly request cap uses
Redis when configured, or per-process counts for single-instance deployments without Redis.
If configured Redis is unavailable, these requests fail closed until it returns.
It counts requests admitted by the billing gate, even if generation fails later. Standard
limits apply after expiry. Leave the setting empty to disable the bonus.

## CPU tuning and rolling conversation history (PR 272)
Run `python3 scripts/ifa/runtime/benchmark-cpu.py` on Nexus for a read-only inventory of effective CPU affinity, quota and thread settings. During a quiet maintenance window add `--benchmark` to obtain three uncached local inference samples. Compare median prompt and generation throughput, not just one answer. Do not automatically increase threads or quotas: preserve capacity for Nexus, Redis and MySEB. Have the operator review the existing ifa-afrique.service command and test one thread configuration at a time with rollback. Keep the one-slot admission limit. No live thread setting is changed by the script.
Ordinary local text chat trims oldest complete history pairs to a 2400-byte target (or one third of context byte budget, if smaller), retaining the newest pair when possible and preserving the hard context guard. It does not generate a semantic summary. Long prior details may need repeating. Prompt caching and SSE remain enabled.
Before deployment run npm run typecheck, npm run build and the focused tests using a disposable test database, never the production database. Validate actual Auto and explicit Haiku provider selection, wallet balance and usage records on a canary account. Compare cold and warm prompt latency and check that service capacity is unchanged.
