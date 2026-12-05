import { GoogleGenAI, Type } from '@google/genai';
import type Anthropic from '@anthropic-ai/sdk';
import { evaluateStudentSubmission as deepseekEvaluate } from '../../src/services/deepseekMarker.js';
import { BWENGE_CHAT_RESPONSE_RULES, BWENGE_GENERAL_SYSTEM_PROMPT } from './prompts/bwengeGeneralPrompt.js';
import { platformContext } from './platformContext.js';
import { disabledTools } from './platform/settings.js';
import { learningModePrompt } from './learning/modes.js';
import { looksMathematical, mathStyle } from './prompts/mathStyle.js';
import { MemoryService } from './MemoryService.js';
import { toKnowledgePassage } from './knowledge/citations.js';
import { asksAboutDatasets } from './knowledge/published.js';
import { needsResearch } from './ai/research.js';
import { needsPlatformTools } from './ai/platformIntent.js';
import { recordUsage } from './billing/usage.js';
import { planFor, type PlanId } from './billing/plans.js';
import { retrieveKnowledgeChunks } from './KnowledgeRetrievalService.js';
import { ExecutionSandbox } from './ExecutionSandbox.js';
import { createAiAgent, FileStore, OpenAICompatibleAdapter, AnthropicAdapter, loadClaudeAgentConfig, ReliableProviderAdapter, ModelDispatchAdapter, ModelPolicyManager, TaskClassifier, loadComplexProvider, TaskRouter, FileJobQueue, NisrIngestionPipeline, isStatisticsQuery, BudgetManager, DocumentPipeline, DeterministicTools } from './ai/index.js';
import { DEFAULT_CLAUDE_MODEL } from './ai/router/agentProvider.js';
import { ProviderError,type ProviderAdapter } from './ai/providers/types.js';
import { IfaAdapter } from './ai/providers/ifaAdapter.js';
import { streamLocalChat } from './ai/localChat.js';
import { hashTraceIdentifier } from './ai/createAiAgent.js';
import { randomUUID } from 'node:crypto';
import { ifaArithmeticExpression } from './ai/router/ifaPerformance.js';
import { ifaRoutingEnabled,ifaRoutingForUser,ifaModelId,ifaLaneFor,selectIfaRoute,localToolNames,IFA_SYSTEM } from './ai/router/ifaPolicy.js';
import { prisma } from '../db.js';
import { getFileUrlSecret } from '../auth/secrets.js';
import { extractJsonFragment, stripThinkingTags } from '../utils/textSanitizers.js';
import { extractChatCompletionText, readProviderJson } from '../utils/providerResponse.js';
export { stripThinkingTags };
import logger from '../utils/logger.js';
import { planHint, planOutput } from './outputs/planner.js';
import { runDeliverableTurn, TOOL_TURN_RULES } from './outputs/chatTurn.js';

const MODELS = {
  SONNET: 'claude-sonnet-5',
  HAIKU: 'claude-haiku-4-5-20251001',
};

const GEMINI_FLASH = process.env.GEMINI_MODEL || 'gemini-3.8-flash';
const GEMINI_PRO   = process.env.GEMINI_PRO_MODEL || 'gemini-3.8-flash';

const NVIDIA_MODELS = {
  LARGE: 'meta/llama-4-maverick-17b-128e-instruct',
  FAST: 'meta/llama-4-scout-17b-16e-instruct',
};

type ProviderKey = 'gemini' | 'openai' | 'deepseek' | 'openrouter' | 'anthropic' | 'ollama' | 'nvidianim';

const DEFAULT_FETCH_TIMEOUT_MS = 30_000;

async function fetchWithTimeout(
  url: string,
  init: RequestInit,
  timeoutMs: number = DEFAULT_FETCH_TIMEOUT_MS,
): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } catch (err: any) {
    if (err?.name === 'AbortError') {
      throw new Error(`Request to ${url} timed out after ${timeoutMs}ms`);
    }
    throw err;
  } finally {
    clearTimeout(timer);
  }
}

function isRetryableError(err: any): boolean {
  const status = err?.status ?? err?.response?.status;
  if (typeof status === 'number') {
    return status === 429 || status >= 500;
  }
  const message = String(err?.message || '');
  if (/timed out|ECONNRESET|ECONNREFUSED|ETIMEDOUT|network/i.test(message)) return true;
  return false;
}

function extractPlainText(content: Anthropic.MessageParam['content'] | string): string {
  if (typeof content === 'string') return content;
  if (Array.isArray(content)) {
    return content
      .filter((block: any) => block?.type === 'text' && typeof block.text === 'string')
      .map((block: any) => block.text)
      .join('\n');
  }
  return '';
}

const SECRET_PATTERN = /(sk-[a-zA-Z0-9_-]{10,}|Bearer\s+[a-zA-Z0-9._-]{10,}|api[_-]?key["':\s=]+[a-zA-Z0-9._-]{10,})/gi;

function sanitizeToolError(toolName: string, err: unknown): string {
  logger.error(`Tool execution failed: ${toolName}`, err);
  const rawMessage = err instanceof Error ? err.message : String(err);
  const redacted = rawMessage.replace(SECRET_PATTERN, '[redacted]');
  const singleLine = redacted.split('\n')[0].slice(0, 300);
  return `ERROR: ${toolName} failed: ${singleLine}`;
}

// ── Bwenge AI Capabilities FileStore & Agent Integration ──────────────────
const fileStoreSecret = getFileUrlSecret();
export const fileStore = new FileStore({
  dir: process.env.FILE_STORE_DIR ?? './data/generated',
  secret: fileStoreSecret,
  // Default 25 MB; raise it for large examination packages (all marked papers in one ZIP).
  // At least as large as a chat attachment (CHAT_MAX_FILE_MB, default 200 MB), so large uploads reach the model.
  maxFileBytes: Number(process.env.FILE_STORE_MAX_BYTES) > 0 ? Number(process.env.FILE_STORE_MAX_BYTES) : (Number(process.env.CHAT_MAX_FILE_MB) > 0 ? Number(process.env.CHAT_MAX_FILE_MB) : 200) * 1024 * 1024,
});

export const fileJobQueue = new FileJobQueue({
  storageDir: process.env.JOBS_DIR ?? './data/jobs',
  concurrency: Number(process.env.JOBS_CONCURRENCY) > 0 ? Number(process.env.JOBS_CONCURRENCY) : 4,
  maxActivePerUser: Number(process.env.JOBS_MAX_ACTIVE_PER_USER) > 0 ? Number(process.env.JOBS_MAX_ACTIVE_PER_USER) : 5,
  log: (event, data) => logger.info(`[jobs] ${event}`, data),
});
export const nisrPipeline = new NisrIngestionPipeline();
export const budgetManager = new BudgetManager();
export const documentPipeline = new DocumentPipeline();
export const deterministicTools = new DeterministicTools();

function envMs(name: string, fallback: number): number {
  const n = Number(process.env[name]);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// One reliability policy for every provider call: transient-only retries before first output,
// Retry-After, a total deadline below the 60s proxy limit, a per-model circuit breaker and
// an optional configured fallback. See docs/AI_RELIABILITY.md.
const providerLog = (e: { event: string }) => {
  if (e.event === 'provider_retry') logger.info('[AI provider]', e);
  else logger.warn('[AI provider]', e);
};
const reliability = {
  maxAttempts: envMs('AI_MAX_ATTEMPTS', 3),
  initialBackoffMs: envMs('AI_INITIAL_BACKOFF_MS', 500),
  maxBackoffMs: envMs('AI_MAX_BACKOFF_MS', 8_000),
  totalDeadlineMs: envMs('AI_TOTAL_DEADLINE_MS', 45_000),
  breakerThreshold: envMs('AI_BREAKER_THRESHOLD', 5),
  breakerCooldownMs: envMs('AI_BREAKER_COOLDOWN_MS', 30_000),
  log: providerLog,
};
const httpTimeouts = {
  connectTimeoutMs: envMs('AI_CONNECT_TIMEOUT_MS', 15_000),
  // No overall cap on a streaming answer beyond 15 min; a stream that goes silent for 2 min is treated as dead.
  idleTimeoutMs: envMs('AI_IDLE_TIMEOUT_MS', 120_000),
  requestTimeoutMs: envMs('AI_REQUEST_TIMEOUT_MS', 900_000),
};

// One reliability policy for every provider call: transient-only retries before first output,
// Retry-After, a total deadline below the 60s proxy limit, a per-model circuit breaker and
// an optional configured fallback. See docs/AI_RELIABILITY.md.
const { config: claudeConfig } = loadClaudeAgentConfig();
const claudeModel = claudeConfig?.model ?? DEFAULT_CLAUDE_MODEL;
const claudeWebSearch = process.env.CLAUDE_WEB_SEARCH === 'false' ? false as const : { maxUses: Number(process.env.CLAUDE_WEB_SEARCH_MAX_USES) > 0 ? Number(process.env.CLAUDE_WEB_SEARCH_MAX_USES) : 5 };

function claudeUnavailable() {
  return Object.assign(new Error('Claude is not configured.'), { code: 'AI_UNAVAILABLE' });
}

const unavailableProvider: ProviderAdapter = {
  name: 'Claude',
  async *stream() { throw claudeUnavailable(); },
};

export const claudeAdapter = new ReliableProviderAdapter({
  primary: claudeConfig
    ? new AnthropicAdapter({ apiKey: claudeConfig.apiKey, name: 'Claude', effort: claudeConfig.effort, requestTimeoutMs: envMs('CLAUDE_REQUEST_TIMEOUT_MS', 900_000), webTools: claudeWebSearch })
    : unavailableProvider,
  ...reliability,
});

const complexProvider = loadComplexProvider();
export const complexAdapter = complexProvider.config
  ? new ReliableProviderAdapter({
    primary: new OpenAICompatibleAdapter({ name: complexProvider.config.name, baseUrl: complexProvider.config.baseUrl, apiKey: complexProvider.config.apiKey, ...httpTimeouts, requestTimeoutMs: envMs('AI_COMPLEX_REQUEST_TIMEOUT_MS', 900_000) }),
    ...reliability,
    fallbackAdapter: complexProvider.config.fallbackToClaude ? claudeAdapter : undefined,
    fallbackModel: complexProvider.config.fallbackToClaude && claudeConfig ? claudeModel : undefined,
  })
  : null;

const ifaAdapter = new IfaAdapter();
const chatPolicies = new ModelPolicyManager();
const chatRouter = new TaskRouter(chatPolicies);
export const taskRouter = new TaskRouter(
  chatPolicies,
  new TaskClassifier(),
  (process.env.AI_MODEL_ROUTING ?? 'on').toLowerCase() !== 'off',
  true,
  complexProvider.config,
);

const agentProvider = new ModelDispatchAdapter(claudeAdapter, new Map(
  complexProvider.config && complexAdapter ? [[complexProvider.config.model, complexAdapter]] : [],
));

function specializedClaudeAdapter(name: string, effort: NonNullable<typeof claudeConfig>['effort']) {
  if (!claudeConfig || effort === claudeConfig.effort) return claudeAdapter;
  return new ReliableProviderAdapter({
    primary: new AnthropicAdapter({ apiKey: claudeConfig.apiKey, name, effort, requestTimeoutMs: envMs('CLAUDE_REQUEST_TIMEOUT_MS', 900_000) }),
    ...reliability,
  });
}

const markingAdapter = specializedClaudeAdapter('Claude (marking)', claudeConfig?.markingEffort ?? 'medium');
const readingAdapter = specializedClaudeAdapter('Claude (reading)', claudeConfig?.readingEffort ?? 'medium');

export function userChatAvailable(): boolean {
  return Boolean(claudeConfig) || ifaRoutingEnabled();
}

export function agentTarget() {
  return { adapter: claudeAdapter, model: claudeModel, provider: 'anthropic' as const, fallbackModel: null };
}

export function markingTarget() {
  return { ...agentTarget(), adapter: markingAdapter, model: claudeConfig?.markingModel ?? claudeModel };
}

export function readingTarget() {
  return { ...agentTarget(), adapter: readingAdapter, model: claudeConfig?.readingModel ?? claudeModel };
}

type UserAiOptions = { userId?: string; hasImages?: boolean; hasFiles?: boolean; requiresPremium?: boolean; hasTools?: boolean; localSafeTools?:boolean; preserveLegacy?:boolean; preferHaiku?: boolean };

/** IFA identity, then only the extra text this turn needs. With no extras the system prompt is identical request to request, so llama.cpp can reuse its prompt cache. */
export function composeLocalSystem(extra: string): string {
  const e = extra.trim();
  return e ? `${IFA_SYSTEM}\n\n${e}` : IFA_SYSTEM;
}

export function userChatTarget(plan: PlanId, prompt: string, options: UserAiOptions = {}) {
  const route = chatRouter.route({ prompt, ...options });
  if (options.preferHaiku && plan !== 'FREE') {
    if (!claudeConfig) throw claudeUnavailable();
    return { ...route, adapter: claudeAdapter, provider: 'anthropic' as const, model: DEFAULT_CLAUDE_MODEL,
      fallbackModel: null, maxOutputTokens: chatPolicies.getPolicy('COMPLEX').maxOutputTokens };
  }
  const decision=selectIfaRoute(plan,route.taskClass,{...options,promptLength:prompt.length},!options.preserveLegacy&&ifaRoutingForUser(options.userId));
  if(decision==='premium_required') {
    const e=new ProviderError('This feature requires a premium model. IFA currently supports text and selected local tools.',400);
    e.category='INVALID_REQUEST';e.exhausted=true;throw Object.assign(e,{code:'IFA_PREMIUM_REQUIRED'});
  }
  if(decision==='local'){
    const {lane,model}=ifaLaneFor(route.taskClass,{hasTools:options.hasTools,hasFiles:options.hasFiles,hasImages:options.hasImages});
    return {...route,adapter:ifaAdapter,provider:'ifa' as const,model,fallbackModel:null,maxOutputTokens:lane==='fast'?256:512};
  }
  if (!claudeConfig) throw claudeUnavailable();
  return {
    ...route, adapter: claudeAdapter, provider: 'anthropic' as const,
    maxOutputTokens: plan === 'FREE' ? route.maxOutputTokens : chatPolicies.getPolicy('COMPLEX').maxOutputTokens,
  };
}

/** Whether a chat turn with these options will run on the local IFA model (so callers can skip context the local model never uses). */
export function chatRunsLocally(plan: PlanId, prompt: string, o: { hasFiles?: boolean; hasImages?: boolean; tierRouting?: boolean; userId?: string; preferHaiku?: boolean }): boolean {
  try {
    return userChatTarget(plan, prompt, { hasFiles: o.hasFiles, hasImages: o.hasImages, preserveLegacy: !o.tierRouting, userId: o.userId, preferHaiku: o.preferHaiku }).provider === 'ifa';
  } catch { return false; /* premium required or unavailable: the normal path reports it */ }
}

/** Writes the same analytics trace the agent runtime writes, for chats that skip the runtime. Best effort; never throws. */
async function bwengeAgentTrace(t: { userId: string; model: string; usage: { input_tokens: number; output_tokens: number }; latencyMs: number }) {
  if (process.env.NODE_ENV === 'test') return;
  try {
    await prisma.aiTrace.create({ data: {
      id: randomUUID(), userIdHash: hashTraceIdentifier(t.userId, process.env.TRACE_HASH_SECRET || fileStoreSecret), chatIdHash: null, capability: 'UNCLASSIFIED',
      model: t.model, provider: 'IFA', promptVersion: 'bwenge-general-v1', toolCalls: '[]', retries: 0, tokensIn: t.usage.input_tokens, tokensOut: t.usage.output_tokens,
      finalStatus: 'ok', failureClass: null, latencyMs: t.latencyMs, costUsd: null, createdAt: new Date(),
    } });
  } catch (error) { logger.warn('[AI trace] local chat trace failed', { errorType: (error as Error)?.name }); }
}

export async function userAgentTarget(userId: string, prompt: string, options: UserAiOptions = {}) {
  // Existing form/education/feature-builder services have their own entitlements and output schemas.
  return userChatTarget((await planFor(userId)).id, prompt, {...options,preserveLegacy:true});
}

/** Picks model and fallback for a chat request and logs the decision (never the prompt). */
function routeChat(prompt: string, opts: { hasImages?: boolean; hasTools?: boolean; requestId?: string }) {
  const route = taskRouter.route({ prompt, hasFiles: opts.hasImages, hasImages: opts.hasImages, hasTools: opts.hasTools });
  logger.info('[AI routing]', { requestId: opts.requestId, taskClass: route.taskClass, reasonCode: route.reasonCode, provider: route.provider, model: route.model, fallback: route.fallbackModel !== null });
  return route;
}

/**
 * Plain completion for tools that read long documents section by section (analyze_document). Runs on the
 * marking model when DOCUMENT_MODEL=marking (the larger model), otherwise on the agent model; usage is charged.
 */
async function completeForTools(req: { system: string; prompt: string; maxTokens?: number; userId: string; signal?: AbortSignal }): Promise<string> {
  const t = await userAgentTarget(req.userId, req.prompt, {requiresPremium:true});
  let text = '';
  let input = 0;
  let output = 0;
  for await (const c of t.adapter.stream({ model: t.model, messages: [{ role: 'system', content: req.system }, { role: 'user', content: req.prompt }], maxTokens: req.maxTokens ?? 2_000, temperature: 0.1, signal: req.signal, fallbackModel: t.fallbackModel })) {
    if (c.type === 'text') text += c.text;
    else if (c.type === 'usage') { input = c.input; output = c.output; }
  }
  void recordUsage(req.userId, { kind: 'tool', model: t.model, inputTokens: input, outputTokens: output });
  return stripThinkingTags(text).text.trim();
}

export const bwengeAgent = createAiAgent({
  provider: agentProvider,
  // The adapter owns retry policy; the runtime only retries a stream that broke after partial output.
  // Tool results up to 120k characters, so a 60k-character read of a book arrives whole with its "continue at" line.
  runtime: { maxRetries: 1, retryDelayMs: 1000, maxToolResultChars: 120_000 },
  model: claudeModel,
  files: fileStore,
  temperature: 0.3,
  maxTokens: 8192,
  promptVersion: 'bwenge-general-v1',
  traceHashSecret: process.env.TRACE_HASH_SECRET || fileStoreSecret,
  webResearch: (model) => !!claudeWebSearch && !!claudeConfig && model === claudeConfig.model,
  // Scanned PDFs on turns whose model cannot see images (Tesseract, loaded only when needed).
  ocr: async (png) => (await import('./documents/ocr.js')).tesseractOcr(png),
  writeTrace: async (trace) => {
    if (process.env.NODE_ENV === 'test') return;
    await prisma.aiTrace.create({
      data: {
        ...trace,
        toolCalls: JSON.stringify(trace.toolCalls),
        createdAt: new Date(trace.createdAt),
      },
    });
  },
  services: {
    llm: { complete: completeForTools },
    knowledge: {
      async search(query, { topK, userId }) {
        // NISR index is consulted only for statistics questions; a missing/broken index never blocks the knowledge base.
        const nisrHits = isStatisticsQuery(query)
          ? await nisrPipeline.search(query, Math.min(topK ?? 6, 6)).catch((err) => {
            logger.warn('[NISR] search failed', { errorType: err?.name });
            return [];
          })
          : [];
        const knowledgeHits = await retrieveKnowledgeChunks(query, { limit: topK, userId });
        const combined = [
          ...nisrHits.map((n) => ({
            text: `${n.text}\nReference period: ${n.citation.referencePeriod}. Source: ${n.citation.source}${n.citation.row ? ` row ${n.citation.row}` : ''}.`,
            title: n.citation.title,
            publisher: n.citation.organization,
            year: Number(n.citation.publicationDate.slice(0, 4)) || undefined,
            table: n.record ? n.record.indicator : undefined,
            url: n.citation.sourceUrl,
            score: n.score,
          })),
          ...knowledgeHits.map((h: any) => toKnowledgePassage(h))
        ];
        return combined;
      },
    },
    // Memory across chats (PRO); refused with an upgrade note when memory is off or not in the plan.
    memory: {
      async remember(userId, content, kind) {
        const m = MemoryService.getInstance();
        const st = await m.status(userId);
        if (!st.available) return 'Memory is not part of the user\'s plan. If they want you to remember things across chats, tell them the Pro plan includes it (Settings → Memory).';
        if (!st.enabled) return 'Memory is turned off. Tell the user they can turn it on in Settings → Memory.';
        const saved = await m.add(userId, content, { kind, source: 'assistant' });
        return saved ? `Saved to memory: ${saved.content}` : 'Nothing was saved (empty or duplicate).';
      },
      async recall(userId, query) {
        const m = MemoryService.getInstance();
        if (!(await m.status(userId)).enabled) return [];
        return m.search(userId, query, { limit: 8 });
      },
      async forget(userId, query) {
        const m = MemoryService.getInstance();
        if (!(await m.status(userId)).enabled) return 0;
        const hits = await m.search(userId, query, { limit: 5 });
        for (const h of hits) await m.remove(userId, h.id);
        return hits.length;
      },
    },
    // Assignments (lazy import keeps the database and file store out of this module's load order).
    assignments: {
      create: async (userId, input) => (await import('./assignments/runtime.js')).assignmentService().create(userId, input),
      list: async (userId) => (await import('./assignments/runtime.js')).assignmentService().list(userId),
      get: async (userId, id) => (await import('./assignments/runtime.js')).assignmentService().get(userId, id),
    },
    audit: async (userId, action, resourceType, resourceId, details) => { await (await import('./platform/audit.js')).auditAction(userId, action, resourceType, resourceId, details); },
    // Plans that wait for a yes, and the platform owner's tools (lazy imports, like the services above).
    agenda: {
      has: (tool) => !!bwengeAgent.tools.get(tool) && !disabledTools().has(tool),
      exec: async (userId, tool, input) => {
        const t = bwengeAgent.tools.get(tool);
        if (!t || disabledTools().has(tool)) return { ok: false, text: `"${tool}" is not available.` };
        const bad = bwengeAgent.tools.validate(tool, input);
        if (bad) return { ok: false, text: `Invalid input: ${bad}` };
        const out: any = await t.execute(input, { userId, files: fileStore, services: bwengeAgent.services });
        return { ok: !out?.isError, text: String(out?.text ?? '').slice(0, 500) };
      },
    },
    admin: {
      isAdmin: async (userId) => (await prisma.user.findUnique({ where: { id: userId }, select: { role: true } }))?.role === 'ADMIN',
      findUserByEmail: async (email) => { const u = await prisma.user.findFirst({ where: { email: { equals: email.trim().toLowerCase(), mode: 'insensitive' } }, select: { id: true, name: true } }); return u ? { id: u.id, name: u.name ?? '' } : null; },
      setVerifiedBadge: async (userId, active, by) => { await (await import('./billing/badge.js')).setBadge(userId, active, by); },
      pendingPayments: async () => (await (await import('./mySebAccess.js')).listRequests('pending', 20)).map((r) => ({ id: r.id, name: r.name, email: r.email, plan: r.plan, note: r.note, createdAt: r.createdAt })),
      decidePayment: async (id, approve, by, grant) => {
        const r = await (await import('./mySebAccess.js')).decideRequest(id, approve, by, grant);
        return r ? { ok: true, text: `${approve ? 'Approved' : 'Rejected'}: ${r.name} <${r.email}>.` } : { ok: false, text: 'That request was not found or was already decided.' };
      },
      overview: async () => {
        const acc = await import('./mySebAccess.js');
        const since = new Date(Date.now() - 7 * 86_400_000);
        const [users, newUsers7d, pending, subs, my] = await Promise.all([
          prisma.user.count(), prisma.user.count({ where: { createdAt: { gte: since } } }), acc.listRequests('pending', 100), acc.listSubscribers().catch(() => []),
          (await import('./mySebAdmin.js')).mySebOverview().catch(() => null) as Promise<any>,
        ]);
        const t = my?.overview?.totals;
        return { users, newUsers7d, pendingPayments: pending.length, subscribers: subs.length, liveExams: t ? t.activeExams : null, liveStudents: t ? t.inExam : null };
      },
    },
    // Doing the work in the chat: marking a task, releasing results, classes, marked exams and Excel files (lazy imports, like the services above).
    work: {
      taskResults: async (userId, id) => {
        const a: any = await (await import('./assignments/runtime.js')).assignmentService().get(userId, id);
        return { title: a.title, open: !!a.open, dueAt: a.dueAt ?? null, autoMark: !!a.autoMark, link: a.link, submissions: a.submissions.map((x: any) => ({ id: x.id, studentName: x.studentName, studentId: x.studentId, late: !!x.late, marking: x.marking })) };
      },
      taskSettings: async (userId, id, patch) => {
        const svc = (await import('./assignments/runtime.js')).assignmentService();
        await svc.update(userId, id, patch);
        const a: any = await svc.get(userId, id);
        return { title: a.title, open: !!a.open, dueAt: a.dueAt ?? null };
      },
      markTask: async (userId, id, input) => {
        const svc = (await import('./assignments/runtime.js')).assignmentService();
        const before: any = await svc.get(userId, id);
        if (input.scheme) await svc.setAutoMark(userId, id, { autoMark: true, scheme: [{ name: 'marking-scheme.txt', data: Buffer.from(input.scheme, 'utf8') }] });
        else if (!before.autoMark) await svc.setAutoMark(userId, id, { autoMark: true });
        const r: any = await svc.markNow(userId, id, { confirm: input.confirm === true });
        if (r.kind === 'needs_confirmation' || r.kind === 'invalid') return { kind: r.kind, summary: r.scheme?.summary ?? null, warnings: r.scheme?.warnings ?? [], errors: r.scheme?.errors ?? [] };
        return { kind: r.kind, count: before.submissions.length };
      },
      releaseTask: async (userId, id, ids) => (await import('./assignments/runtime.js')).assignmentService().release(userId, id, ids),
      exportTask: async (userId, id) => (await import('./assignments/runtime.js')).assignmentService().exportWorkbook(userId, id),
      createCourse: async (userId, input) => {
        const c: any = await (await import('./courses/runtime.js')).courseService().create(userId, { name: input.name, code: input.code, term: input.term, roster: input.students });
        return { id: c.id, name: c.name, students: c.students };
      },
      addCourseStudents: async (userId, id, text) => (await import('./courses/runtime.js')).courseService().addStudents(userId, id, text),
      linkCourseWork: async (userId, id, items) => { await (await import('./courses/runtime.js')).courseService().setItems(userId, id, items); },
      exportCourse: async (userId, id) => (await import('./courses/runtime.js')).courseService().exportWorkbook(userId, id),
      examResults: async (userId, examId) => {
        const svc = (await import('./educationRuntime.js')).examService;
        const e: any = await svc.load(userId, examId);
        return { title: e.title, rows: svc.reviewList(e).map((r: any) => ({ candidateId: r.candidateId, candidateName: r.candidateName ?? null, total: r.total, maxTotal: r.maxTotal, percent: r.percent, released: !!r.released, openFlags: r.openFlags ?? 0, lowConfidence: r.lowConfidence ?? 0 })) };
      },
      practiceClasses: async (userId) => (await (await import('./learning/practice.js')).myClasses(userId)).teaching,
      createPracticeClass: async (userId, name) => { const c: any = await (await import('./learning/practice.js')).createClass(userId, name); return { id: c.id, name: c.name, code: c.code }; },
      practiceClassOverview: async (userId, id) => (await import('./learning/practice.js')).classDashboard(userId, id) as any,
      examCandidate: async (userId, examId, candidate) => {
        const v: any = await (await import('./educationRuntime.js')).examService.candidateView(userId, examId, candidate);
        const s = v.summary; if (!s) return null;
        return { candidateId: s.candidateId, candidateName: s.candidateName ?? null, total: s.total, maxTotal: s.maxTotal, percent: s.percent, passed: s.passed, questions: s.questions.map((q: any) => ({ number: q.number, maxMarks: q.maxMarks, marks: q.marks, outcome: q.outcome, flags: q.flags?.length ?? 0 })) };
      },
      changeExamMark: async (userId, examId, candidate, question, marks, reason) => { await (await import('./educationRuntime.js')).examService.overrideMark(userId, examId, { submission: candidate, question }, { marks, reason }); },
      releaseExam: async (userId, examId) => {
        const r: any = await (await import('./educationRuntime.js')).examService.release(userId, examId, 'all');
        return { released: Array.isArray(r.released) ? r.released.length : Number(r.released) || 0, skipped: r.skipped ?? [] };
      },
    },
    // The rest of the platform for the chat: live rooms (MySEB), classes and marked exams (lazy imports, like the services above).
    platform: {
      liveRooms: async (userId) => {
        const { normalizeExam } = await import('../../shared/examRules.js');
        const forms = await prisma.applicationForm.findMany({ where: { userId }, select: { id: true, title: true, schema: true }, orderBy: { updatedAt: 'desc' }, take: 100 });
        const out: Array<{ kind: 'form' | 'task'; id: string; title: string; hasRoom: boolean }> = [];
        for (const f of forms) {
          let ex: any = {};
          try { ex = normalizeExam(JSON.parse(f.schema || '{}').exam); } catch { ex = {}; }
          out.push({ kind: 'form', id: f.id, title: f.title, hasRoom: !!ex.requireMyseb });
        }
        const svc = (await import('./assignments/runtime.js')).assignmentService();
        const tasks = await svc.list(userId).catch(() => []);
        for (const t of tasks.slice(0, 60)) {
          const info = await svc.mysebInfo(userId, t.id).catch(() => null);
          out.push({ kind: 'task', id: t.id, title: t.title, hasRoom: !!info?.requireMyseb });
        }
        return out.sort((a, b) => Number(b.hasRoom) - Number(a.hasRoom));
      },
      roomStatus: async (userId, kind, id) => {
        const my = await import('./mySeb.js');
        return my.monitor(kind === 'form' ? my.formTarget(userId, id) : my.assignmentTarget(userId, id), { frames: false });
      },
      roomCode: async (userId, kind, id) => {
        const my = await import('./mySeb.js');
        const c = await my.generateCode(kind === 'form' ? my.formTarget(userId, id) : my.assignmentTarget(userId, id));
        return { display: c.display, joinUrl: c.joinUrl, expiresAt: c.expiresAt };
      },
      roomSettings: async (userId, kind, id, patch) => {
        const my = await import('./mySeb.js');
        const load = kind === 'form' ? my.formTarget(userId, id) : my.assignmentTarget(userId, id);
        const cur: any = (await my.monitor(load, { frames: false })).exam ?? {};
        const mode = ['off', 'pictures', 'live'].includes(cur.live_mode) ? cur.live_mode : 'off';
        await my.setLiveMode(load, mode, !!cur.live_sound, {
          source: cur.live_source, leaveAction: patch.ifStudentLeaves, allowWeb: patch.allowBrowsers, webStrict: patch.strictBrowsers, multiFace: patch.faces, idCheck: patch.studentCard, webDevices: patch.browserDevices,
        });
      },
      roomStudent: async (userId, kind, id, studentId, action) => {
        const my = await import('./mySeb.js');
        const load = kind === 'form' ? my.formTarget(userId, id) : my.assignmentTarget(userId, id);
        if (action === 'let_back_in') await my.reinstate(load, studentId);
        else await my.sessionAction(load, studentId, action);
      },
      roomAssistant: async (userId, kind, id, patch) => {
        const my = await import('./mySeb.js'); const ag = await import('./mySebAgent.js');
        const load = kind === 'form' ? my.formTarget(userId, id) : my.assignmentTarget(userId, id);
        const { confirmedAutopilot, confirmedVision, ...rules } = patch ?? {};
        const v = patch && Object.values(rules).some((x) => x !== undefined) ? await ag.setAgent(load, rules, userId, { confirmedAutopilot, confirmedVision }) : await ag.getAgent(load);
        return { rules: v.rules, usage: v.usage, report: v.report, resumed: v.resumed, log: v.log };
      },
      roomReview: async (userId, kind, id, decide) => {
        const my = await import('./mySeb.js'); const ag = await import('./mySebAgent.js'); const rv = await import('./mySebReview.js');
        const load = kind === 'form' ? my.formTarget(userId, id) : my.assignmentTarget(userId, id);
        const decided = decide ? await rv.decideReview(load, decide.studentId, { decision: decide.decision, note: decide.note, giveMinutes: decide.giveMinutes }, userId) : undefined;
        const v = await rv.getReview(load, (await ag.getAgent(load)).log);
        return { ...v, ...(decided ? { decided: { gaveMinutes: decided.gaveMinutes } } : {}) } as any;
      },
      roomAction: async (userId, kind, id, a) => {
        const my = await import('./mySeb.js'); const ag = await import('./mySebAgent.js');
        const load = kind === 'form' ? my.formTarget(userId, id) : my.assignmentTarget(userId, id);
        const act = ag.roomActionFrom(a);
        if (!act) return { ok: false, text: 'Unknown action, or the minutes or the message are missing.' };
        return ag.roomAction(load, act, 'lecturer', userId);
      },
      roomViolations: async (userId, kind, id, studentId) => {
        const my = await import('./mySeb.js');
        return (await my.violations(kind === 'form' ? my.formTarget(userId, id) : my.assignmentTarget(userId, id), studentId)) as any;
      },
      roomSavedAnswers: async (userId, kind, id, studentId) => {
        const my = await import('./mySeb.js');
        return my.savedAnswers(kind === 'form' ? my.formTarget(userId, id) : my.assignmentTarget(userId, id), studentId) as any;
      },
      courses: async (userId) => (await import('./courses/runtime.js')).courseService().list(userId),
      courseOverview: async (userId, id) => (await import('./courses/runtime.js')).courseService().dashboard(userId, id) as any,
      markedExams: async (userId) => (await import('./educationRuntime.js')).examService.listExams(userId),
    },
    // Datasets from Admin → Datasets & Curations (lazy import: educationRuntime imports this module).
    datasets: {
      catalog: async (userId) => (await import('./educationRuntime.js')).knowledgeService.assistantCatalog(userId),
      browse: async (userId, id, opts) => (await import('./educationRuntime.js')).knowledgeService.assistantBrowse(userId, id, opts),
      read: async (userId, id, opts) => (await import('./educationRuntime.js')).knowledgeService.assistantRead(userId, id, opts) as any,
      fullText: async (userId, id) => (await import('./educationRuntime.js')).knowledgeService.assistantFullText(userId, id),
      open: async (userId, id) => {
        const { file, stream } = await (await import('./educationRuntime.js')).knowledgeService.openForAnalysis(userId, id);
        const chunks: Buffer[] = [];
        for await (const c of stream as AsyncIterable<Buffer>) chunks.push(Buffer.from(c));
        return { name: file.name, mime: file.mimeType, data: Buffer.concat(chunks) };
      },
    },
    // Lazy import: educationRuntime imports this module.
    outputs: {
      create: async (userId, spec) => (await import('./educationRuntime.js')).outputService.create(userId, spec),
      waitReady: async (userId, id, ms) => (await import('./educationRuntime.js')).outputService.waitReady(userId, id, ms),
      readAnalysis: async (userId, id) => (await import('./educationRuntime.js')).outputService.readAnalysis(userId, id),
      attachmentRef: async (a) => (await import('./educationRuntime.js')).outputService.attachmentRef(a),
    },
    python: {
      async execute(code) {
        const r = await ExecutionSandbox.getInstance().callMcpTool('python/execute', { code });
        if (r.error) throw new Error(r.error.message);
        const out = r.result.output;
        return { stdout: typeof out === 'string' ? out : JSON.stringify(out) };
      },
    },
  },
});
// ──────────────────────────────────────────────────────────────────────────

export class AiService {
  private static instance: AiService;
  private geminiClient: GoogleGenAI | null = null;

  private constructor() {
    this.initializeGemini();
  }

  public static getInstance(): AiService {
    if (!AiService.instance) {
      AiService.instance = new AiService();
    }
    return AiService.instance;
  }

  private initializeGemini() {
    const apiKey = process.env.GEMINI_API_KEY;
    if (apiKey) {
      this.geminiClient = new GoogleGenAI({
        apiKey,
        httpOptions: {
          headers: {
            'User-Agent': 'aistudio-build',
          },
        },
      });
    }
  }

  public async providerAvailable(name: ProviderKey): Promise<boolean> {
    if (name === 'gemini') return Boolean(process.env.GEMINI_API_KEY);
    if (name === 'openai') return Boolean(process.env.OPENAI_API_KEY);
    if (name === 'deepseek') return Boolean(process.env.DEEPSEEK_API_KEY);
    if (name === 'openrouter') return Boolean(process.env.OPENROUTER_API_KEY);
    if (name === 'anthropic') return Boolean(claudeConfig);
    if (name === 'nvidianim') return Boolean(process.env.NVIDIA_NIM_API_KEY);
    if (name === 'ollama') {
      try {
        const baseUrl = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
        const res = await fetchWithTimeout(`${baseUrl}/api/tags`, {}, 5_000);
        return res.ok;
      } catch {
        return false;
      }
    }
    return false;
  }

  public async runProviderRace<T>(
    geminiWork: () => Promise<T>,
    openAIWork: () => Promise<T>,
    deepseekWork?: () => Promise<T>,
    openRouterWork?: () => Promise<T>,
  ) {
    const tasks: Array<{ provider: string; key: ProviderKey; run: () => Promise<T> }> = [
      { provider: 'Gemini', key: 'gemini', run: geminiWork },
      { provider: 'OpenAI', key: 'openai', run: openAIWork },
    ];
    if (deepseekWork) tasks.push({ provider: 'Deepseek', key: 'deepseek', run: deepseekWork });
    if (openRouterWork) tasks.push({ provider: 'OpenRouter', key: 'openrouter', run: openRouterWork });

    const settled = await Promise.allSettled(
      tasks.map(async (t) => {
        if (!(await this.providerAvailable(t.key))) {
          throw new Error(`${t.provider} is not configured.`);
        }
        return t.run();
      }),
    );

    const successes: Array<{ provider: string; value: T }> = [];
    const errors: string[] = [];

    settled.forEach((result, i) => {
      if (result.status === 'fulfilled') {
        successes.push({ provider: tasks[i].provider, value: result.value });
      } else {
        errors.push((result.reason && result.reason.message) || String(result.reason));
      }
    });

    if (!successes.length) {
      throw new Error(errors.join(' | '));
    }

    return { successes, errors };
  }

  public async sendOpenAIChat(prompt: string, options: { json?: boolean; system?: string } = {}) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) throw new Error('OPENAI_API_KEY is not configured.');

    const model = process.env.OPENAI_MODEL || 'gpt-4o-mini';
    const isReasoningModel = /^(gpt-5|o[1-9])/i.test(model);

    const requestBody: Record<string, unknown> = {
      model,
      max_completion_tokens: Number(process.env.OPENAI_MAX_TOKENS || 5000),
      response_format: options.json ? { type: 'json_object' } : undefined,
      messages: [
        { role: 'system', content: options.system || 'You are Marker AI, a precise and fair academic assessment assistant.' },
        { role: 'user', content: prompt },
      ],
    };

    if (!isReasoningModel) {
      requestBody.temperature = 0.1;
      requestBody.max_tokens = requestBody.max_completion_tokens;
      delete requestBody.max_completion_tokens;
    }

    const response = await fetchWithTimeout(process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1/chat/completions', {
      method: 'POST',
      headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(requestBody),
    });

    const data: any = await response.json();
    if (!response.ok) throw new Error(`OpenAI API error: ${data?.error?.message || `${response.status} ${response.statusText}`}`);

    const answer = data?.choices?.[0]?.message?.content;
    if (!answer) throw new Error('OpenAI returned an empty response.');
    return String(answer).trim();
  }

  public async sendOpenRouterChat(prompt: string, options: { system?: string, history?: Array<{ role: 'user' | 'assistant', text: string }> } = {}) {
    const apiKey = process.env.OPENROUTER_API_KEY;
    if (!apiKey) throw new Error('OPENROUTER_API_KEY is not configured.');

    const headers: Record<string, string> = {
      Authorization: `Bearer ${apiKey}`,
      'Content-Type': 'application/json',
    };

    if (process.env.OPENROUTER_SITE_URL) headers['HTTP-Referer'] = process.env.OPENROUTER_SITE_URL;
    if (process.env.OPENROUTER_SITE_NAME) headers['X-Title'] = process.env.OPENROUTER_SITE_NAME;

    const messages = [
      { role: 'system', content: options.system || 'You are Bwenge AI Assistant.' },
      ...(Array.isArray(options.history) ? options.history : []).map(h => ({ role: h.role, content: h.text })),
      { role: 'user', content: prompt },
    ];

    const response = await fetchWithTimeout('https://openrouter.ai/api/v1/chat/completions', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        model: process.env.OPENROUTER_MODEL || 'openai/gpt-4o',
        max_tokens: 1200,
        temperature: 0.2,
        messages,
      }),
    });

    const data = await response.json();
    if (!response.ok) {
      const message = data?.error?.message || data?.error || `${response.status} ${response.statusText}`;
      throw new Error(`OpenRouter API error: ${message}`);
    }

    return (data?.choices?.[0]?.message?.content || '').trim();
  }

  public async sendOllamaChat(prompt: string, options: { model?: string; system?: string; json?: boolean } = {}) {
    const baseUrl = process.env.OLLAMA_BASE_URL || 'http://localhost:11434';
    const model = options.model || process.env.OLLAMA_MODEL || 'qwen2.5:3b';

    const messages = [];
    if (options.system) {
      messages.push({ role: 'system', content: options.system });
    }
    messages.push({ role: 'user', content: prompt });

    const response = await fetchWithTimeout(`${baseUrl}/api/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        model,
        messages,
        stream: false,
        format: options.json ? 'json' : undefined,
      }),
    });

    if (!response.ok) {
      const error = await response.text();
      throw new Error(`Ollama API error: ${error}`);
    }

    const data: any = await response.json();
    return (data.message?.content || '').trim();
  }

  public async completeText(prompt: string, options: {
    system?: string;
    history?: Array<{ role: 'user' | 'assistant'; text: string }>;
    images?: Array<{ base64: string; mediaType: string }>;
    timeoutMs?: number;
    maxTokens?: number;
    model?: string;
    signal?: AbortSignal;
  } = {}) {
    if (!claudeConfig) throw claudeUnavailable();
    const uploads = options.images?.map(img => ({ type: 'image' as const, base64: img.base64, mediaType: img.mediaType }));
    const r = await bwengeAgent.run({
      userId: 'system',
      provider: claudeAdapter,
      model: options.model ?? claudeModel,
      system: options.system || BWENGE_GENERAL_SYSTEM_PROMPT,
      history: options.history,
      prompt,
      uploads,
      toolNames: [],
      vision: true,
      maxTokens: options.maxTokens,
      signal: options.signal ?? (options.timeoutMs ? AbortSignal.timeout(options.timeoutMs) : undefined),
    });
    return r.text;
  }

  public async readScan(userId: string, planId: PlanId, prompt: string, options: {
    system: string;
    images: Array<{ base64: string; mediaType: string }>;
    maxTokens?: number;
  }) {
    const route = chatRouter.route({prompt,hasImages:true,hasFiles:true});
    const target = readingTarget();
    const r = await bwengeAgent.run({
      userId, system: options.system, prompt,
      uploads: options.images.map(image => ({ type: 'image', ...image })),
      toolNames: [], maxTurns: 1, maxTokens: options.maxTokens ?? route.maxOutputTokens,
      provider: target.adapter, model: target.model, fallbackModel: target.fallbackModel,
      vision: true,
    });
    void recordUsage(userId, { kind: 'vision', model: target.model, inputTokens: r.usage.input_tokens, outputTokens: r.usage.output_tokens });
    return r.text;
  }

  public async streamUserChat(prompt: string, options: {
    model?: string; system?: string; history?: any[]; images?: Array<{ base64: string; mediaType: string }>;
    onToken: (token: string) => void; onReset?: () => void; tools?: any[];
    temperature?: number; max_tokens?: number;
    signal?: AbortSignal;
    userId?: string; requestId?: string; routingPrompt?: string; planId?: PlanId; tierRouting?:boolean; localSystem?:string; hasContextFiles?:boolean; preferHaiku?: boolean; localMaxTokens?:number;
  }) {
    const uploads = options.images?.map(img => ({ type: 'image' as const, base64: img.base64, mediaType: img.mediaType }));
    const plan = options.planId ?? (options.tierRouting&&options.userId?(await planFor(options.userId)).id:'FREE');
    const route = userChatTarget(plan, options.routingPrompt ?? prompt, { hasFiles: !!uploads?.length||options.hasContextFiles, hasImages: !!uploads?.length,preserveLegacy:!options.tierRouting,userId:options.userId,preferHaiku:options.preferHaiku });
    const model = route.provider==='ifa'?route.model:(options.model ?? route.model);
    // Ordinary local conversation: no uploads, no tools. It goes straight to the shared fast local path instead of the general
    // agent runtime, which has nothing to do for such a turn. Billing, auth and limits were enforced by the caller before this point.
    if (route.provider === 'ifa' && !uploads?.length && !options.tools?.length) {
      const startedAt = performance.now();
      const local = await streamLocalChat({
        adapter: route.adapter, model, system: composeLocalSystem(options.localSystem ?? options.system ?? ''),
        history: options.history, prompt: options.routingPrompt ?? prompt,
        maxTokens: options.localMaxTokens ?? options.max_tokens ?? route.maxOutputTokens, temperature: options.temperature,
        signal: options.signal, requestId: options.requestId, userId: options.userId || 'system', onToken: options.onToken,
      });
      logger.info('Chat inference completed', { provider: route.provider, model, inputTokens: local.usage.input_tokens, outputTokens: local.usage.output_tokens, firstTokenMs: local.timings.firstTokenMs, path: 'local-direct' });
      // The analytics trace is written after the answer is complete, never before the first token.
      void bwengeAgentTrace({ userId: options.userId || 'system', model, usage: local.usage, latencyMs: Math.round(performance.now() - startedAt) });
      return { model, provider: route.provider, usage: local.usage };
    }
    const result = await bwengeAgent.run({
      userId: options.userId || 'system',
      provider: route.adapter,
      system: route.provider==='ifa'?composeLocalSystem(options.localSystem??options.system??''):(options.system || BWENGE_GENERAL_SYSTEM_PROMPT),
      history: options.history,
      prompt: route.provider==='ifa' ? (options.routingPrompt ?? prompt) : prompt,
      uploads,
      toolNames: [],
      temperature: options.temperature,
      // An explicit caller limit wins; the class cap applies only when none is given.
      maxTokens: route.provider==='ifa' ? (options.localMaxTokens ?? options.max_tokens ?? route.maxOutputTokens) : (options.max_tokens ?? route.maxOutputTokens),
      model,
      fallbackModel: options.model ? null : route.fallbackModel,
      requestId: options.requestId,
      vision: route.provider!=='ifa',
      signal: options.signal,
      onEvent: (e) => {
        if (e.type === 'text') {
          options.onToken(e.data.text);
        } else if (e.type === 'turn_reset') {
          options.onReset?.();
        }
      },
    });
    logger.info('Chat inference completed', { provider: route.provider, model, inputTokens: result.usage.input_tokens, outputTokens: result.usage.output_tokens });
    return { model, provider: route.provider, usage: result.usage };
  }

  public async runTextAgentLoop(options: {
    prompt: string;
    system: string;
    history?: any[];
    tools: any[];
    executeTool: (name: string, input: any) => Promise<string>;
    onEvent: (event: { type: 'text' | 'tool_call' | 'tool_result' | 'done' | 'usage' | 'attachment' | 'sources' | 'turn_reset'; data: any }) => void;
    model?: string;
    signal?: AbortSignal;
    requestId?: string;
  }) {
    const route = routeChat(options.prompt, { hasTools: true, requestId: options.requestId });
    const r = await bwengeAgent.run({
      userId: 'system',
      system: options.system,
      history: options.history,
      prompt: options.prompt,
      model: route.model,
      fallbackModel: route.fallbackModel,
      onEvent: options.onEvent as any,
      signal: options.signal,
    });
    return [
      ...(options.history || []).map((h: any) => ({ role: h.role, content: h.text })),
      { role: 'user', content: options.prompt },
      { role: 'assistant', content: r.text },
    ];
  }

  public async streamNvidiaNimChat(options: {
    model?: string; system?: string; history?: any[]; onToken: (token: string) => void; tools?: any[];
    temperature?: number; max_tokens?: number; signal?: AbortSignal; prompt?: string;
  }) {
    const promptText = options.prompt || (options.history?.length ? options.history[options.history.length - 1].text : '');
    const history = options.history?.slice(0, -1);
    await this.streamUserChat(promptText, {
      system: options.system,
      history,
      onToken: options.onToken,
      tools: options.tools,
      temperature: options.temperature,
      max_tokens: options.max_tokens,
      signal: options.signal,
    });
  }

  public async runNvidiaAgentLoop(options: {
    prompt: string;
    system: string;
    history?: any[];
    tools: any[];
    executeTool: (name: string, input: any) => Promise<string>;
    onEvent: (event: any) => void;
    model?: string;
    signal?: AbortSignal;
  }) {
    return this.runTextAgentLoop(options);
  }

  public async runDeepResearch(options: {
    query: string;
    userId: string;
    onEvent: (event: any) => void;
    signal?: AbortSignal;
  }) {
    const { query, userId, onEvent, signal } = options;
    onEvent({ type: 'text', data: { text: `\n> 🌐 **Deep Research**: Initiating recursive research for "${query}"...\n`, isThinking: true } });

    const r = await bwengeAgent.run({
      userId,
      system: 'You are a Senior Research Analyst. Provide a comprehensive, multi-perspective report using available knowledge and tools.',
      prompt: `Perform deep research on: ${query}`,
      onEvent,
      signal,
    });
    return r.text;
  }

  public async streamOllamaChat(prompt: string, options: { model?: string; system?: string; onToken: (token: string) => void; signal?: AbortSignal }) {
    await this.streamUserChat(prompt, {
      system: options.system,
      onToken: options.onToken,
      signal: options.signal,
    });
  }

  public async runAgenticWorkflow(options: {
    draftPrompt: string;
    reviewPrompt: string;
    draftSystemInstruction: string;
    reviewSystemInstruction: string;
    responseSchema: any;
    model?: string;
  }) {
    const r = await bwengeAgent.run({
      userId: 'system',
      system: options.draftSystemInstruction,
      prompt: options.draftPrompt,
      toolNames: [],
    });
    return this.parseModelJson(r.text);
  }

  public parseModelJson(rawText: string): any {
    if (!rawText) return {};
    const content = extractJsonFragment(rawText);
    if (!content) return {};

    try {
      return JSON.parse(content);
    } catch {
      const stripped = content.trim().replace(/^\s*JSON\s*[:=]\s*/i, '');
      if (stripped !== content) {
        try {
          return JSON.parse(stripped);
        } catch {}
      }
      return {};
    }
  }

  public async generateContent(options: { model?: string; contents: any; config?: any; signal?: AbortSignal }) {
    let promptText = '';
    if (typeof options.contents === 'string') {
      promptText = options.contents;
    } else if (Array.isArray(options.contents)) {
      promptText = options.contents.map((c: any) => {
        if (typeof c === 'string') return c;
        if (c?.parts) return c.parts.map((p: any) => p.text || '').join('\n');
        return JSON.stringify(c);
      }).join('\n');
    } else if (typeof options.contents === 'object') {
      promptText = JSON.stringify(options.contents);
    }
    const systemPrompt = options.config?.systemInstruction || '';
    const text = await this.completeText(promptText, { system: systemPrompt, signal: options.signal });
    return { text };
  }

  public async createInteraction(options: {
    model?: string;
    userInput: string;
    previousInteractionId?: string;
    systemInstruction?: string;
    store?: boolean;
    config?: any;
    signal?: AbortSignal;
  }) {
    const text = await this.completeText(options.userInput, { system: options.systemInstruction, signal: options.signal });
    return { text };
  }

  public async streamClaudeChat(options: { system: string; messages: any[]; max_tokens?: number; model?: string; signal?: AbortSignal; onToken?: (token: string) => void }) {
    const promptText = options.messages.map((m: any) => extractPlainText(m.content)).join('\n');
    await this.streamUserChat(promptText, {
      system: options.system,
      onToken: options.onToken || (() => {}),
      signal: options.signal,
    });
  }

  public async sendClaudeChat(promptOrOptions: string | any, options: { system?: string; model?: string; max_tokens?: number; signal?: AbortSignal } = {}) {
    let promptText = '';
    let systemPrompt = options.system || '';
    if (typeof promptOrOptions === 'string') {
      promptText = promptOrOptions;
    } else if (promptOrOptions && Array.isArray(promptOrOptions.messages)) {
      promptText = promptOrOptions.messages.map((m: any) => m.content).join('\n');
      systemPrompt = promptOrOptions.system || systemPrompt;
    } else if (promptOrOptions) {
      promptText = typeof promptOrOptions === 'object' ? JSON.stringify(promptOrOptions) : String(promptOrOptions);
    }

    const text = await this.completeText(promptText, { system: systemPrompt, model: options.model, maxTokens: options.max_tokens, signal: options.signal });
    return {
      text,
      usage: { input_tokens: 0, output_tokens: 0 },
      model: options.model ?? claudeModel,
      content: [{ type: 'text', text }],
    };
  }

  public async analyzeImage(options: {
    base64: string;
    mediaType: string;
    question: string;
    model?: string;
    max_tokens?: number;
    signal?: AbortSignal;
  }): Promise<string> {
    const r = await bwengeAgent.run({
      userId: 'system',
      system: 'You are an accurate visual analysis assistant. Analyze the supplied image and follow the user instructions.',
      prompt: options.question,
      uploads: [{ type: 'image', base64: options.base64, mediaType: options.mediaType }],
      toolNames: [],
      vision: true,
      signal: options.signal,
    });
    return r.text;
  }

  public async streamGeminiContent(options: { model?: string; contents: any; config?: any }) {
    let promptText = '';
    if (typeof options.contents === 'string') promptText = options.contents;
    else promptText = JSON.stringify(options.contents);
    const r = await bwengeAgent.run({ userId: 'system', system: options.config?.systemInstruction || '', prompt: promptText, toolNames: [] });
    return [{ text: r.text }];
  }

  public async runAgentLoop(options: {
    messages: Anthropic.MessageParam[];
    tools: Anthropic.Tool[];
    systemPrompt: string;
    executeTool: (name: string, input: any) => Promise<string>;
    onEvent: (event: any) => void;
    model?: string;
    maxTurns?: number;
    signal?: AbortSignal;
  }): Promise<Anthropic.MessageParam[]> {
    const history = options.messages.slice(0, -1).map(m => ({ role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant', text: extractPlainText(m.content) }));
    const prompt = extractPlainText(options.messages[options.messages.length - 1]?.content || '');
    const r = await bwengeAgent.run({
      userId: 'system',
      system: options.systemPrompt,
      history,
      prompt,
      onEvent: options.onEvent,
      signal: options.signal,
    });
    return [
      ...options.messages,
      { role: 'assistant', content: [{ type: 'text', text: r.text }] as any },
    ];
  }

  /**
   * One small camera picture of a student, looked at by the agent model for the picture checks of a live test: how many people, whether a
   * face is visible, whether a phone is clearly in view. Returns the model's JSON text; the caller decides what it means. No memory, no tools.
   */
  public async describeProctorPicture(userId: string, dataUrl: string, system: string): Promise<string> {
    const m = /^data:(image\/jpeg|image\/png);base64,([A-Za-z0-9+/=]+)$/.exec(dataUrl);
    if (!m || m[2].length > 200_000) throw new Error('Not a usable picture.');
    const route = await userAgentTarget(userId, '', { hasImages: true });
    const r = await bwengeAgent.run({
      userId, system, prompt: 'Look at this picture and answer with the JSON only.', uploads: [{ type: 'image', base64: m[2], mediaType: m[1] }],
      toolNames: [], vision: true, maxTurns: 1,
      provider: route.adapter, model: route.model, fallbackModel: route.fallbackModel,
    });
    return r.text ?? '';
  }

  public async generalAssist(options: {
    userId: string;
    /** Effective plan from the server-side usage check. Other callers look up the plan. */
    planId?: PlanId;
    preferHaiku?: boolean;
    messages: Anthropic.MessageParam[];
    files?: { type: 'image' | 'document'; base64: string; mediaType: string; name?: string }[];
    pinnedSyllabus?: string | null;
    extractSchema?: string;
    tools?: Anthropic.Tool[];
    executeTool?: (name: string, input: any) => Promise<string>;
    onEvent?: (event: any) => void;
    signal?: AbortSignal;
    /** The user's own message for output planning, when the last message also carries injected context. */
    planText?: string;
    /** Where the request came from, for usage records. */
    channel?: 'web' | 'telegram';
    /** Socratic guide or roleplay for this conversation. */
    learning?: import('./learning/modes.js').LearningSettings;
    /** Files attached earlier in this conversation (stored ids), readable with read_attachment. */
    contextFiles?: Array<{ fileId: string; name: string }>;
    /** A scheduled run with nobody watching: only these tools, and this extra instruction (see agenda/runner.ts). */
    unattended?: { toolNames: string[]; system: string };
  }) {

    // Output planner: decides whether this turn must produce files/charts or computed numbers (tool turn).
    // Plan on the user's own words, never on attached-document text or injected context.
    const planText = options.planText ?? extractPlainText(options.messages[options.messages.length - 1]?.content || '');
    const userText = planText.includes('USER MESSAGE:') ? planText.slice(planText.lastIndexOf('USER MESSAGE:') + 13) : planText;
    const plan = !options.extractSchema && userText.trim()
      ? planOutput({ message: userText, attachments: (options.files ?? []).map((f) => ({ name: '', mime: f.mediaType })), hasDataset: (options.files ?? []).some((f) => /csv|spreadsheet|excel|json/i.test(f.mediaType)) || /\.(csv|xlsx|xls|tsv)\b/i.test(userText) })
      : null;
    // Questions the curated datasets may answer also need the tools (search, browse, read, analyse).
    // Library questions and research questions (current facts, "find sources") need the tools and the web.
    // Assignments (set a task, who handed in, mark the class) are tool work too.
    const assignmentTurn = /\b(assignments?|homework|hand[- ]?ins?|handed in|submissions?|devoirs?|umukoro|imikoro)\b/i.test(userText);
    // The checks before the model starts run side by side (each may wait on the database or an embedding).
    const planId = options.planId ?? (await planFor(options.userId)).id;
    const memoryService = MemoryService.getInstance();
    const currentQuery = extractPlainText(options.messages[options.messages.length - 1]?.content || '');
    const dataTurnP = options.extractSchema ? Promise.resolve(false)
      : assignmentTurn || needsPlatformTools(userText) || needsResearch(userText) ? Promise.resolve(true) : asksAboutDatasets(userText, ifaRoutingForUser(options.userId)&&planId==='FREE'&&!options.unattended&&!options.extractSchema?undefined:options.userId).catch(() => false);
    // Memory across chats (PRO): save what the user states or asks to keep (facts and the episode trace are saved
    // in the background), then recall what is relevant.
    const memoryP = (async () => {
      const captured = options.extractSchema ? { saved: [], forgotten: 0 } : await memoryService.capture(options.userId, userText, { deferAuto: true });
      const recalled = await memoryService.getLongTermContext(options.userId, currentQuery);
      return { captured, recalled };
    })().catch((err) => {
      logger.warn('generalAssist: memory unavailable, continuing without memory context', err);
      return { captured: { saved: [] as Array<{ source: string; content: string }>, forgotten: 0 }, recalled: '' };
    });
    const dataTurn = await dataTurnP;
    const toolTurn = !!plan && (plan.artifact || plan.needsComputation) || dataTurn;
    const visualUpload = (options.files ?? []).some(f => f.type === 'image' || /^image\/|application\/pdf/.test(f.mediaType));
    const earlierFiles = (options.contextFiles ?? []).slice(-5);
    const textFileRequest=/\b(create|write|generate|make)\b.{0,50}\b(text file|markdown file|csv file|json file)\b/i.test(userText);
    const arithmeticRequest=ifaArithmeticExpression(userText)!==null;
    const localTools=localToolNames(textFileRequest,undefined,arithmeticRequest);
    const requiresPremium=!!(options.extractSchema||options.unattended||options.pinnedSyllabus||earlierFiles.length||dataTurn||((toolTurn||textFileRequest||arithmeticRequest)&&!localTools.length));
    const route = userChatTarget(planId,userText,{userId:options.userId,hasFiles:!!options.files?.length,hasImages:visualUpload,requiresPremium,hasTools:toolTurn||textFileRequest||arithmeticRequest,localSafeTools:localTools.length>0,preserveLegacy:!!(options.unattended||options.extractSchema),preferHaiku:options.preferHaiku});
    const local=route.provider==='ifa';
    const vision = !local;
    // The compact local system does not use platform context; do not build and discard it.
    const platformP = local || options.extractSchema ? Promise.resolve('') : platformContext(options.userId, options.channel === 'telegram' ? 'telegram' : 'web').catch(() => '');

    let memoryContext = '';
    try {
      const { captured, recalled } = await memoryP;
      memoryContext = recalled;
      if (memoryContext) memoryContext = `\n\n${memoryContext}`;
      if (captured.saved.some((m) => m.source === 'user')) memoryContext += `\n\n[Memory] The user's request was saved to memory: "${captured.saved.find((m) => m.source === 'user')!.content}". Confirm briefly that you will remember it.`;
      if (captured.forgotten) memoryContext += `\n\n[Memory] ${captured.forgotten} matching memor${captured.forgotten > 1 ? 'ies were' : 'y was'} deleted at the user's request. Confirm briefly.`;
    } catch (err) {
      logger.warn('generalAssist: getLongTermContext failed, continuing without memory context', err);
    }

    const platform = await platformP;
    let systemPrompt = options.extractSchema
      ? `${BWENGE_GENERAL_SYSTEM_PROMPT}${memoryContext}\n\nFor this request, respond with ONLY valid JSON matching this shape, no other text: ${options.extractSchema}`
      : `${BWENGE_GENERAL_SYSTEM_PROMPT}${memoryContext}${platform ? `\n\n${platform}` : ''}\n\n${BWENGE_CHAT_RESPONSE_RULES}${options.learning ? (learningModePrompt(options.learning) ? `\n\n${learningModePrompt(options.learning)}` : '') : ''}`;
    if (!options.extractSchema && looksMathematical(currentQuery || '')) systemPrompt += `\n\n${mathStyle(options.channel === 'telegram' ? 'telegram' : 'web')}`;
    if (options.pinnedSyllabus) {
      systemPrompt += `\n\n[MASTER CONTEXT]: ${options.pinnedSyllabus}\n(Note: This is the primary curriculum/rubric source. Prioritize this document above all other context.)`;
    }

    // Earlier turns; a turn given as { role, text } (chat history shape) is read too, never sent empty.
    const history = options.messages.slice(0, -1).map((m) => ({
      role: (m.role === 'assistant' ? 'assistant' : 'user') as 'user' | 'assistant',
      text: extractPlainText(m.content ?? (m as { text?: string }).text ?? ''),
    })).filter((h) => h.text.trim() !== '');
    const lastMsg = options.messages[options.messages.length - 1];
    const earlierNote = earlierFiles.length
      ? `\n\n[Files the user attached earlier in this conversation (not re-attached to this message): ${earlierFiles.map((f) => `${f.name} (fileId ${f.fileId})`).join('; ')}. If the request is about one of them, read it with read_attachment; for a long file such as a book, pass find (e.g. "Chapter 5") or offset. Never say a file is missing when it is listed here.]`
      : '';
    const prompt = lastMsg ? `${extractPlainText(lastMsg.content)}${earlierNote}` : '';
    const uploads = options.files?.map((f) => ({ type: f.type, base64: f.base64, mediaType: f.mediaType, ...(f.name ? { name: f.name } : {}) })) || [];

    // Steer this turn toward prose, a computed table, or the requested deliverables.
    if (plan && (plan.artifact || plan.needsComputation || plan.needsRetrieval)) systemPrompt += `\n\n${planHint(plan)}`;
    if (toolTurn) systemPrompt += `\n\n${TOOL_TURN_RULES}`;

    if (options.extractSchema) {
      const r = await bwengeAgent.run({
        userId: options.userId,
        provider: route.adapter, model: route.model, fallbackModel: route.fallbackModel,
        maxTokens: route.maxOutputTokens, vision,
        system: `${systemPrompt}\n\nRespond with ONLY valid JSON matching: ${options.extractSchema}`,
        history,
        prompt,
        uploads,
        toolNames: [],
        signal: options.signal,
      });
      void recordUsage(options.userId, { kind: 'tool', model: route.model, inputTokens: r.usage?.input_tokens, outputTokens: r.usage?.output_tokens, channel: options.channel });
      return { ...this.parseModelJson(r.text), _usage: r.usage };
    }

    if(local)systemPrompt=IFA_SYSTEM+memoryContext+(options.learning?'\n'+learningModePrompt(options.learning):'')+(localTools.includes('create_text_file')?'\nUse create_text_file only for the user’s explicitly requested downloadable text file.':'')+(localTools.includes('calculate_arithmetic')?'\nUse calculate_arithmetic for the exact arithmetic expression. Report its result; do not calculate independently.':'');
    if (options.unattended) systemPrompt += `\n\n${options.unattended.system}`;
    const run = (correction?: { previousText: string; note: string }) => bwengeAgent.run({
      userId: options.userId,
      system: systemPrompt,
      ...(local ? {toolNames:localTools,maxTurns:localTools.length?2:1} : options.unattended ? { toolNames: options.unattended.toolNames, maxTurns: 12 } : {}),
      history: correction ? [...history, { role: 'user', text: prompt }, { role: 'assistant', text: correction.previousText || '(no reply)' }] : history,
      prompt: correction ? correction.note : prompt,
      uploads: correction ? [] : uploads,
      onEvent: options.onEvent,
      signal: options.signal,
      vision,
      provider: route.adapter, model: route.model, fallbackModel: route.fallbackModel,
      maxTokens: route.maxOutputTokens,
    });
    // A requested file only counts when a tool created it; otherwise one corrective turn, then an honest note.
    const checked = plan?.artifact && !local ? await runDeliverableTurn({ plan, run, onEvent: options.onEvent }) : null;
    const r = checked ?? await run();
    if(local&&textFileRequest&&!r.attachments.length){const note='\n\nNo downloadable file was created. Please try a shorter text-file request.';r.text+=note;options.onEvent?.({type:'text',data:{text:note}});}
    const usedModel = route.model;
    const credits = await recordUsage(options.userId, {
      kind: visualUpload ? 'vision' : plan?.artifact ? 'artifact' : toolTurn ? 'tool' : 'chat',
      model: usedModel, inputTokens: r.usage?.input_tokens, outputTokens: r.usage?.output_tokens, channel: options.channel,
    });
    options.onEvent?.({ type: 'usage', data: { input_tokens: r.usage?.input_tokens ?? 0, output_tokens: r.usage?.output_tokens ?? 0, model: usedModel, credits } as any });
    if (toolTurn) logger.info('[AI chat] tool turn', { model: route.model, deliverables: plan?.deliverables.length ?? 0, attachments: r.attachments.length, missing: checked?.missing.length ?? 0 });

    return {
      content: [{ type: 'text', text: r.text }],
      model: route.model,
      attachments: r.attachments,
      sources: r.sources,
      _usage: r.usage,
    };
  }
}
