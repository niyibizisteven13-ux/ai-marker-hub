# Architecture

Describes what was read in the repository on 2026-12-05. Directories not yet audited are listed as such, with no description of their behaviour.

## Stack

- **Server:** Node 22, Express, TypeScript run with `tsx` (`server.ts`, about 3,200 lines, plus `server/`). Production build is `esbuild` to `dist/server.js`.
- **Web app:** React with Vite (`src/`, `index.html`), built to `dist/web`.
- **Database:** PostgreSQL through Prisma (`prisma/schema.prisma`, migrations in `prisma/migrations`). CI bootstraps an empty database with `scripts/db-bootstrap-empty.sh`.
- **Cache and queue:** Redis is optional (`server/services/cache/redis.ts`); BullMQ is a dependency. Several caches and limiters fall back to per-process memory without Redis, so run one instance unless Redis is configured.
- **CI/CD:** `.github/workflows/` has `ci.yml` (typecheck, secrets check, audit gate, tests, DB tests, production build), `deploy.yml` (manual), `myseb-apps.yml`, `biz-android-apk.yml`, `production-security.yml`, `provision-litron.yml`, `dependency-repair.yml`.

## AI request path (chat)

1. `server.ts` chat route computes the request shape and calls `checkUsage` (`server/services/billing/usage.ts`): admin pause and profit guard (`aiGuard.ts`), message limits, plan and wallet credits. Plain-text chat sets `ifaTextPromo`, which applies the local hourly cap instead of credit limits.
2. `userChatTarget` (`server/services/AiService.ts`) picks the provider:
   - explicit Haiku (`provider === 'claude-haiku-5-5'`, non-Free plans) goes to the Anthropic adapter;
   - otherwise `selectIfaRoute` (`server/services/ai/router/ifaPolicy.ts`): text goes `local`; files, images, premium-only work or unsafe tools throw `IFA_PREMIUM_REQUIRED`; with routing off, the legacy path is used.
3. Local requests use `IfaAdapter` (`server/services/ai/providers/ifaAdapter.ts`): an OpenAI-compatible call to llama.cpp on loopback `127.0.0.1:18080`, one generation slot (`ifaCapacity.ts`, two waiters, 15 s), 512-token output cap, rolling history trim, model alias check against `/v1/models`.
4. `recordUsage` meters the call. IFA models cost 0 credits and $0; other models are priced by family with the admin cost multiplier.

Feature flags: `AI_IFA_ROUTING`, `AI_IFA_CANARY_USER_IDS`, `AI_IFA_TOOL_CALLS`, `IFA_LOCAL_CHAT_ENABLED`, `IFA_LOCAL_MODEL_ID`, `IFA_LOCAL_HOURLY_REQUESTS`. See `.env.example` and `docs/IFA_PROVIDER_ROLLOUT.md`.

## Payments

`server/services/billing/payments.ts` and `server/routes/billingRoutes.ts`. The MTN callback body is ignored; the handler acknowledges and re-queries MTN, and fulfilment is a conditional update so the first caller wins.

## Repository map

| Path | Notes |
| --- | --- |
| `server/services/` | domain services (AI, billing, forms, exams, MySEB, biz, knowledge, telegram, and others) |
| `server/routes/` | Express routers |
| `shared/` | code shared by server and web (`assessment.ts`, IFA SSE) |
| `production/` | auth and rate limiter modules used by `server.ts` |
| `tests/` | about 180 files, `node --test` with `tsx` |
| `evals/` | evaluation runner and reports (not audited) |
| `myseb/`, `mobile-app/`, `python_service/`, `bwenge-ai-capabilities/`, `scripts/`, `docker/` | **not audited yet** |
