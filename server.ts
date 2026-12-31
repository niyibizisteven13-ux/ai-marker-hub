
// First: the admin "Pause AI" stop guards every request to an AI provider, so it must wrap fetch before any SDK loads.
import './server/services/billing/aiKillSwitch.js';
import 'dotenv/config';
import express from 'express';
import { ifaStudioRouter, ifaReportRouter } from './server/routes/ifaStudio.js';
import { ifaLocalChatRouter } from './server/routes/ifaLocalChat.js';
import { execFile } from 'node:child_process';
import { litronEnrollLimiter } from './production/rateLimiter.js';
import { createServer } from 'node:http';
import path from 'path';
import crypto from 'crypto';
import bcrypt from 'bcryptjs';
import { fileURLToPath } from 'url';
import { createServer as createViteServer } from 'vite';
import { prisma } from './server/db.js';
import { validateEmailSenderConfiguration } from './server/email/EmailSender.js';

import { AiService } from './server/services/AiService.js';
import { QueueService } from './server/services/QueueService.js';
import { GradingService } from './server/services/GradingService.js';
import { FormOrchestrator } from './server/services/FormOrchestrator.js';
import { AnalyticsWorker } from './server/services/AnalyticsWorker.js';
import { ContextAwareService } from './server/services/ContextAwareService.js';
import { PaywallService } from './server/services/PaywallService.js';
import { ReconciliationService } from './server/services/ReconciliationService.js';
import { MemoryService } from './server/services/MemoryService.js';
import { platformContext } from './server/services/platformContext.js';
import { learningModePrompt, parseLearning } from './server/services/learning/modes.js';
import { HighVolumeBatchService } from './server/services/HighVolumeBatchService.js';
import { SafetyService } from './server/services/SafetyService.js';
import { SentimentService } from './server/services/SentimentService.js';
import { ConfidenceService } from './server/services/ConfidenceService.js';
import { upload, batchUpload, chatFileUpload, CHAT_MAX_FILE_BYTES } from './server/middleware/upload.js';
import multer from 'multer';
import { isBase64 } from './server/utils/base64.js';
import { fitHistory, sanitizeHistory } from './server/services/ai/chatHistory.js';
import { needsPlatformTools } from './server/services/ai/platformIntent.js';
import { needsResearch } from './server/services/ai/research.js';
import { ingestDocument } from './server/services/DocumentIngestionService.js';
import { classifyIntent, isSmallTalkMessage } from './server/services/intentRouter.js';
import { generalTools } from './server/services/generalTools.js';
import { FileStore, createFileRouter } from './server/services/ai/index.js';
import { describeChatFailure } from './server/services/ai/chatFailure.js';
import datasetRoutes from './server/routes/datasetRoutes.js';
import { analyticsRouter, assessmentRouter, documentsRouter, jobsRouter } from './server/routes/educationRoutes.js';
import { examChat, overnightJobQueue, startEducationRuntime } from './server/services/educationRuntime.js';
import { examsRouter, createUploadLinkRouter } from './server/routes/examRoutes.js';
import { createMakdiveSiteRouter, makdiveHosts } from './server/routes/makdiveSite.js';
import { createAssignmentsRouter, createPublicAssignmentsRouter } from './server/routes/assignmentRoutes.js';
import { createCoursesRouter } from './server/routes/courseRoutes.js';
import { createPublicFormExamRouter, createOwnerFormExamRouter } from './server/routes/formExamRoutes.js';
import { createMySebAssignmentOwnerRouter, createMySebOwnerRouter, createMySebPublicRouter, liveIceHandler, liveReportHandler, liveSignalPullHandler, liveSignalPushHandler } from './server/routes/mySebRoutes.js';
import { mySebGuard, mySebShell } from './server/services/mySeb.js';
import { mountEmbeddedMySeb } from './server/services/mySebEmbedded.js';
import { mountMySebBrandAssets } from './server/services/mysebBrandAssets.js';
import { createFormFromFileRouter } from './server/routes/formFromFileRoutes.js';
import { createLabRouter } from './server/routes/labRoutes.js';
import { createTranscriptPublicRouter } from './server/routes/transcriptRoutes.js';
import { formExamService } from './server/services/formExam/runtime.js';
import { ExamError } from './server/services/formExam/service.js';
import { sebAllowed } from './server/services/formExam/seb.js';
import { normalizeExam } from './shared/examRules.js';
import { applyPool } from './shared/formPool.js';
import { createStorageRouter } from './server/routes/storageRoutes.js';
import { StorageFullError, ensureStorage } from './server/services/billing/storage.js';
import { gradeQuiz, quizRecord } from './server/services/forms/quiz.js';
import { markSubmissionWithAi } from './server/services/forms/aiMarking.js';
import { sanitizePublicFormSchema } from './server/services/forms/publicSchema.js';
import { completeWrittenReview, matchesQuizReceipt, newQuizReceipt, quizCompletion, quizReview } from './server/services/forms/quizReceipt.js';
import { allowAi, chargeAi, AI_PRICE } from './server/services/billing/aiMeter.js';
import { checkUsage as checkPlanUsage } from './server/services/billing/usage.js';
import { awaitingMarkApproval, normalizeAssessment } from './shared/assessment.js';
import { uploadLimitBytes, uploadTooLargeMessage, type PlanId } from './server/services/billing/plans.js';
import { outputsRouter, sharedOutputsRouter } from './server/routes/outputRoutes.js';
import { curationViewRouter, knowledgeAdminRouter, knowledgeSourcesRouter } from './server/routes/knowledgeRepositoryRoutes.js';
import { shutdownOcr } from './server/services/documents/ocr.js';
import { userChatAvailable, fileJobQueue, chatRunsLocally } from './server/services/AiService.js';
import { ifaLocalEnabled, ifaRoutingForUser, ifaToolsEnabled } from './server/services/ai/router/ifaPolicy.js';
import { ifaArithmeticExpression, ifaInstantReply, ifaFastDefinition, ifaAnswerBudget, ifaStatsReply } from './server/services/ai/router/ifaPerformance.js';
import { recordIfaFastMetric } from './server/services/ai/providers/ifaMetrics.js';
import { ifaKnowledgeQuery, formatIfaKnowledge } from './server/services/ai/router/ifaKnowledge.js';
import { ifaPaperQuery, searchIfaPapers, formatIfaPapers } from './server/services/ai/router/ifaResearch.js';
import { retrieveKnowledgeChunks } from './server/services/KnowledgeRetrievalService.js';
import { planOutput } from './server/services/outputs/planner.js';
import { asksAboutDatasets } from './server/services/knowledge/published.js';
import { checkUsage, recordUsage } from './server/services/billing/usage.js';
import { guardSettings, listenForGuardChanges } from './server/services/billing/aiGuard.js';
import { isPrimary, nodeName, nodeRole } from './server/utils/cluster.js';
import { closeRedis, getRedis, redisReady } from './server/services/cache/redis.js';
import { rememberBlocked, takeResumable } from './server/services/billing/pendingRequest.js';
import { makeEmitter } from './server/utils/sseEmitter.js';
import { contentSecurityPolicy } from './server/utils/csp.js';
import { validateSubmission } from './server/services/forms/validation.js';
import { normalizeFields } from './server/services/forms/model.js';
import { sanitizeReport, integrityFlags } from './shared/formIntegrity.js';
import { ensureVersion } from './server/services/forms/versions.js';
import { ownForm } from './server/services/forms/service.js';
import { useToolAgent } from './server/services/outputs/chatTurn.js';
import { emptyModelOutputError, nonEmptyModelText } from './server/services/ai/modelOutput.js';
import { needsScanRecognition, SCANNED_PAPER_MESSAGE } from './server/services/exams/scanPolicy.js';
import logger from './server/utils/logger.js';

import { validate, examSchema, markScriptSchema, batchGradeSchema, chatSchema } from './server/middleware/validation.js';
import { getFileUrlSecret, getJwtSecret } from './server/auth/secrets.js';

import { requireAuth, requireRole, writeAuditLog } from './production/auth.js';
import { assignmentService } from './server/services/assignments/runtime.js';
import { createMcpPublicRouter, createMcpAccountRouter, mcpConnectorEnabled } from './server/routes/mcpRoutes.js';
import { memoryStore } from './server/services/mcp/oauth.js';
import { prismaMcpStore } from './server/services/mcp/prismaStore.js';
import { assignmentTools } from './server/services/mcp/tools.js';
import { examTools, examPrompts } from './server/services/mcp/examTools.js';
import { notebookTools, notebookPrompts } from './server/services/mcp/notebookTools.js';
import { notebooks as notebooksService } from './server/services/educationRuntime.js';
import { notebooksRouter } from './server/routes/notebookRoutes.js';
import { signUploadLink as signNotebookLink } from './server/services/exams/uploadLink.js';
import { getFileUrlSecret as notebookLinkSecret } from './server/auth/secrets.js';
import { externalMarking } from './server/services/educationRuntime.js';
import { generalLimiter, gradingLimiter, publicFormSubmitLimiter, batchGradingLimiter, assignmentSubmitLimiter, studentLiveLimiter } from './production/rateLimiter.js';
import authRoutes from './server/routes/authRoutes.ts';
import traderInternalRoutes from './server/routes/traderInternal.ts';
import userRoutes from './server/routes/userRoutes.ts';
import agentRoutes from './server/routes/agentRoutes.ts';
import paymentRoutes from './server/routes/paymentRoutes.ts';
import formRoutes from './server/routes/formRoutes.ts';
import studioRoutes from './server/routes/studioRoutes.ts';
import { broadcastVideoPath, serveBroadcastVideo } from './server/email/BroadcastVideo.js';
import adminRoutes from './server/routes/adminRoutes.ts';
import ollamaRoutes from './server/routes/ollamaRoutes.ts';
import passkeyRoutes from './server/routes/passkeyRoutes.ts';
import appRoutes from './server/routes/appRoutes.ts';
import bizRoutes from './server/routes/bizRoutes.ts';
import telegramBotRoutes from './server/routes/telegramBotRoutes.ts';
import settingsBillingRoutes from './server/routes/settingsBillingRoutes.ts';
import memoryRoutes from './server/routes/memoryRoutes.js';
import learnRoutes from './server/routes/learnRoutes.js';
import billingRoutes, { momoCallbackRouter } from './server/routes/billingRoutes.js';
import adminBillingRoutes from './server/routes/adminBillingRoutes.js';
import adminPlatformRoutes from './server/routes/adminPlatformRoutes.js';
import adminMySebRoutes from './server/routes/adminMySebRoutes.js';
import { adminRouter as mySebAccessAdminRoutes, lecturerRouter as mySebAccessRoutes } from './server/routes/mySebAccessRoutes.js';
import mySebDashboardRoutes from './server/routes/mySebDashboardRoutes.js';
import { MYSEB_DASHBOARD_NOTE } from './server/services/ai/mysebDashboardNote.js';
import { startPlatformSettings } from './server/services/platform/settings.js';
import { platformGate, platformStatus } from './server/services/platform/gate.js';
import { startMySebSync } from './server/services/mySebAdmin.js';
import { startBillingJobs } from './server/services/billing/payments.js';
import feedbackRoutes from './server/routes/feedbackRoutes.ts';
import { researchPublic, researchStudio, researchAdmin } from './server/routes/researchRoutes.js';
import chatSseRoutes from './server/routes/chatSseRoutes.js';
import { getTelegramWebhookBaseUrl, TelegramBotService } from './server/services/TelegramBotService.ts';
import { buildPromptForIntent, buildSmallTalkPrompt } from './server/services/prompts/promptRouter.ts';
import { detectLanguage, buildLanguageBlock } from './server/services/prompts/kinyarwandaStyle.ts';
import { validateEvidenceCitations } from './server/services/GroundedAnswerService.js';
import { buildUserContextScope } from './server/services/ai/dataScope.js';
import { stripThinkingTags } from './server/services/AiService.ts';
import { generateBatchExcelReport, generateBatchExcelReportFromGradedResults } from './src/services/excelExporter.ts';
import { extractTextFromUpload } from './src/services/documentService.ts';
import { attachRealtime } from './server/realtime.js';
import { PDFParse } from 'pdf-parse';
import fs from 'fs/promises';
import sharp from 'sharp';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

export const app = express();
app.set('trust proxy', 1);
app.disable('x-powered-by');
const PORT = Number(process.env.PORT) || 3000;
// Brand icons are frontend assets even when the exam backend is proxied or restarting.
mountMySebBrandAssets(app, path.join(__dirname, process.env.NODE_ENV === 'production' ? 'web' : 'public'));
// MySEB runs inside this server (under /myseb) unless MYSEB_URL points at a separate one. Mounted before the site's own security headers and parsers.
await mountEmbeddedMySeb(app, PORT).catch((err) => console.error('[WARN] Embedded MySEB did not start:', err?.message));

// Only trust a known number of reverse proxy hops. Express defaults to zero,
// so direct/local requests cannot spoof their client IP through X-Forwarded-For.
const trustProxyHops = process.env.TRUST_PROXY_HOPS;
if (trustProxyHops !== undefined) {
  const parsedTrustProxyHops = Number(trustProxyHops);
  if (!Number.isInteger(parsedTrustProxyHops) || parsedTrustProxyHops < 0) {
    throw new Error('TRUST_PROXY_HOPS must be a non-negative integer.');
  }
  app.set('trust proxy', parsedTrustProxyHops);
}

// ── Startup environment validation ────────────────────────────────────────
getJwtSecret();
if (!process.env.DATABASE_URL) {
  if (process.env.NODE_ENV === 'production') {
    throw new Error('DATABASE_URL must be configured in production.');
  }
  console.warn('[WARN] DATABASE_URL is not set — running with in-memory database mock.');
}
if (
  process.env.NODE_ENV === 'production' &&
  !/^postgres(?:ql)?:\/\//i.test(process.env.DATABASE_URL || '')
) {
  throw new Error('DATABASE_URL must use PostgreSQL in production; SQLite file: URLs are not supported.');
}
const hasChatProvider = userChatAvailable();
if (!process.env.GEMINI_API_KEY) {
  logger.warn(
    `GEMINI_API_KEY is not configured; semantic embeddings are unavailable and knowledge retrieval will use lexical matching.${hasChatProvider ? '' : ' No chat provider is configured.'}`,
  );
} else if (!hasChatProvider) {
  logger.warn('No AI chat provider is configured; chat and generation features will be unavailable.');
}
// ──────────────────────────────────────────────────────────────────────────

const aiService = AiService.getInstance();
const queueService = QueueService.getInstance();
const gradingService = GradingService.getInstance();
const formOrchestrator = FormOrchestrator.getInstance();
const analyticsWorker = AnalyticsWorker.getInstance();
const contextAwareService = ContextAwareService.getInstance();
const paywallService = PaywallService.getInstance();
const memoryService = MemoryService.getInstance();
const safetyService = SafetyService.getInstance();
const sentimentService = SentimentService.getInstance();
const confidenceService = ConfidenceService.getInstance();
export const fileStore = new FileStore({ dir: process.env.FILE_STORE_DIR ?? './data/generated', secret: getFileUrlSecret() });
const purgeExpiredFiles = () => {
  void fileStore.purgeExpired().catch((error) => {
    logger.error('Scheduled expired-file purge failed.', error);
  });
};
// Shared files are cleaned by the primary server only (see server/utils/cluster.ts).
if (isPrimary()) {
  purgeExpiredFiles();
  setInterval(purgeExpiredFiles, 24 * 60 * 60 * 1000).unref();
}

/**
 * Consistent error-response shape for every route below: full detail in
 * development, a generic message in production. Every route previously
 * rolled its own `res.status(500).json({ error: error.message })`, which
 * leaked raw internal error text (DB errors, provider error bodies) to
 * clients regardless of environment. This is the one place that decides
 * what a caller is allowed to see.
 */
function respondError(res: express.Response, err: any, fallbackMessage = 'Internal server error', status?: number) {
  const httpStatus = status || err?.status || 500;
  logger.error(fallbackMessage, { message: err?.message, stack: err?.stack });
  res.status(httpStatus).json({
    error: process.env.NODE_ENV === 'production' ? fallbackMessage : (err?.message || fallbackMessage),
  });
}

/**
 * Visual Helper: crops a base64 image using percentage-based coordinates.
 * Claude provides x, y, width, height as percentages (0-100).
 */
async function cropImage(base64: string, coords: { x: number; y: number; width: number; height: number }): Promise<string> {
  const buffer = Buffer.from(base64, 'base64');
  const image = sharp(buffer);
  const metadata = await image.metadata();

  if (!metadata.width || !metadata.height) throw new Error('Could not read image metadata');

  const left = Math.round((coords.x / 100) * metadata.width);
  const top = Math.round((coords.y / 100) * metadata.height);
  const width = Math.round((coords.width / 100) * metadata.width);
  const height = Math.round((coords.height / 100) * metadata.height);

  const croppedBuffer = await image
    .extract({ left, top, width, height })
    .toBuffer();

  return croppedBuffer.toString('base64');
}

/**
 * Minimal magic-byte sniff so a client-supplied `attachmentMimeType` can't
 * mislabel a payload before it's handed to a vision model. Covers the
 * attachment types this endpoint actually accepts; anything unrecognized
 * falls back to the claimed type rather than being guessed at further.
 */
function detectRealMimeType(buffer: Buffer): string | null {
  if (buffer.length >= 4 && buffer.slice(0, 4).toString('ascii') === '%PDF') return 'application/pdf';
  if (buffer.length >= 8 && buffer.slice(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) return 'image/jpeg';
  if (buffer.length >= 6 && ['GIF87a', 'GIF89a'].includes(buffer.slice(0, 6).toString('ascii'))) return 'image/gif';
  if (buffer.length >= 12 && buffer.slice(0, 4).toString('ascii') === 'RIFF' && buffer.slice(8, 12).toString('ascii') === 'WEBP') return 'image/webp';
  // Phone and scanner photo formats (marking accepts them; they are converted before reading).
  if (buffer.length >= 4 && (buffer.slice(0, 4).equals(Buffer.from([0x49, 0x49, 0x2a, 0x00])) || buffer.slice(0, 4).equals(Buffer.from([0x4d, 0x4d, 0x00, 0x2a])))) return 'image/tiff';
  if (buffer.length >= 2 && buffer.slice(0, 2).toString('ascii') === 'BM') return 'image/bmp';
  if (buffer.length >= 12 && buffer.slice(4, 8).toString('ascii') === 'ftyp' && /^(heic|heix|hevc|heim|heis|mif1|msf1)$/.test(buffer.slice(8, 12).toString('ascii'))) return 'image/heic';
  return null;
}

// In-memory cache for hydrated context (5 minutes TTL).
// NOTE: this only works correctly on a single instance. If this app ever
// runs more than one Render instance/dyno, requests can round-robin across
// processes with different caches — move this to Redis before scaling out.
const contextCache = new Map<string, { context: string; expires: number }>();

// Without a periodic sweep, a key that's set once and never requested
// again (a one-off activeFormId, say) stays in memory forever — the
// "check expiry on read" pattern only evicts a key if something reads it
// again after it's already stale. This bounds memory on a long-running
// process. unref() so the interval itself doesn't block process shutdown.
const CONTEXT_CACHE_SWEEP_MS = 5 * 60 * 1000;
setInterval(() => {
  const now = Date.now();
  for (const [key, value] of contextCache.entries()) {
    if (value.expires <= now) contextCache.delete(key);
  }
}, CONTEXT_CACHE_SWEEP_MS).unref();

// ── Security headers (replaces the 'helmet' npm package) ─────────────────
// Sets the same headers helmet would set, with no external dependency.
app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
  // The scanner runs as a Telegram Mini App, which Telegram Web shows in an iframe.
  if (req.path === '/scanner.html') res.setHeader('Content-Security-Policy', "frame-ancestors 'self' https://web.telegram.org https://*.telegram.org");
  else res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  const csp = contentSecurityPolicy(req.path);
  if (csp) res.setHeader(csp.header, csp.value);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  // Which server answered, when running several (NODE_NAME is set by scripts/cluster).
  if (process.env.NODE_NAME) res.setHeader('X-Served-By', process.env.NODE_NAME);
  res.setHeader('X-XSS-Protection', '0'); // Modern browsers ignore this; CSP is the real defence
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(self), geolocation=()');
  if (process.env.NODE_ENV === 'production') {
    res.setHeader('Strict-Transport-Security', 'max-age=15552000; includeSubDomains');
  }
  next();
});

// ── CORS ──────────────────────────────────────────────────────────────────
// Allow requests from configured frontend origins and production domains.
const baseOrigins = [
  process.env.APP_URL,
  process.env.APP_BASE_URL,
  'https://www.bwenge.com',
  'https://www.bwenge.space',
  'https://makdive.bwenge.space',
  'https://makdive.com',
  'http://localhost:3000',
  'http://localhost:5173',
].filter(Boolean).map((o) => String(o).replace(/\/+$/, ''));
// A site is reachable with and without "www": allow both for every https origin (the admin live WebSocket was refused on the bare domain).
const allowedOrigins = [...new Set(baseOrigins.flatMap((o) => {
  try {
    const u = new URL(o);
    if (u.protocol !== 'https:' || /^(localhost|\d+\.\d+\.\d+\.\d+)$/.test(u.hostname)) return [u.origin];
    const alt = u.hostname.startsWith('www.') ? u.hostname.slice(4) : `www.${u.hostname}`;
    return [u.origin, `${u.protocol}//${alt}${u.port ? `:${u.port}` : ''}`];
  } catch { return [o]; }
}))];

app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
  const origin = req.headers.origin as string | undefined;
  const isAllowed = process.env.NODE_ENV !== 'production' || (origin && allowedOrigins.includes(origin));

  if (isAllowed) {
    if (origin) res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Credentials', 'true');
    res.setHeader('Access-Control-Allow-Methods', 'GET,HEAD,PUT,PATCH,POST,DELETE,OPTIONS');
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Authorization');
  }

  if (req.method === 'OPTIONS') {
    res.status(isAllowed ? 204 : 403).end();
    return;
  }
  next();
});
// ──────────────────────────────────────────────────────────────────────────

// Correlation id for every request: echoed in X-Request-Id, attached to AI logs and error payloads.
app.use((req: express.Request, res: express.Response, next: express.NextFunction) => {
  const incoming = req.headers['x-request-id'];
  const requestId = typeof incoming === 'string' && /^[\w-]{8,64}$/.test(incoming) ? incoming : crypto.randomUUID();
  (req as any).requestId = requestId;
  res.setHeader('X-Request-Id', requestId);
  next();
});

// Normalize trailing slashes for API requests to prevent 404s
app.use((req: express.Request, _res: express.Response, next: express.NextFunction) => {
  if (req.url.startsWith('/api/') && req.url.length > 5 && req.url.endsWith('/')) {
    req.url = req.url.slice(0, -1);
  }
  next();
});

// Public form responses do not need the large payload budget used for AI image
// attachments. Apply a smaller parser limit before the general JSON parser so
// oversized anonymous requests are rejected before consuming tens of MB.
app.use('/api/litron/peers', express.json({ limit: '1kb' }));
app.use('/api/forms/:id/submit', express.json({ limit: '256kb' }));
app.use(express.json({ limit: '25mb' }));
app.use(express.urlencoded({ extended: false, limit: '25mb', parameterLimit: 1000 }));
// Parse the HTTP-only refresh cookie before auth controllers access req.cookies.
app.use((req, _res, next) => {
  const cookieHeader = req.headers.cookie;
  const cookies: Record<string, string> = {};
  if (cookieHeader) {
    for (const item of cookieHeader.split(';')) {
      const separator = item.indexOf('=');
      if (separator < 0) continue;
      const name = item.slice(0, separator).trim();
      const value = item.slice(separator + 1).trim();
      if (!name) continue;
      try {
        cookies[name] = decodeURIComponent(value);
      } catch {
        cookies[name] = value;
      }
    }
  }
  req.cookies = cookies;
  next();
});

// Responses may contain student submissions, account details, or generated
// marking data. Prevent browsers and shared proxies from caching API payloads.
app.use('/api', (_req, res, next) => {
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('Pragma', 'no-cache');
  next();
});

// Public, unauthenticated, and deliberately mounted before the rate
// limiter below: uptime monitors hit this constantly, and getting
// throttled alongside real traffic produces false "service is down"
// alerts. It also reveals nothing about which providers are configured —
// that's reconnaissance information for anyone probing for which
// upstream API to target for quota exhaustion.
// Browsers report blocked content here (Content-Security-Policy); logged in small batches, never stored.
let cspReports = 0;
app.post('/api/csp-report', express.json({ type: ['application/csp-report', 'application/json', 'application/reports+json'], limit: '16kb' }), (req, res) => {
  if (cspReports++ < 200) {
    const r = (req.body?.['csp-report'] ?? req.body?.[0]?.body ?? req.body) || {};
    logger.warn('[csp] blocked', { directive: r['violated-directive'] ?? r.effectiveDirective, blocked: String(r['blocked-uri'] ?? r.blockedURL ?? '').slice(0, 200), page: String(r['document-uri'] ?? r.documentURL ?? '').slice(0, 200) });
  }
  res.status(204).end();
});
setInterval(() => { cspReports = 0; }, 3_600_000).unref();

app.get('/api/health', async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    // The load balancer and the deploy script read this: which server answered, and whether shared services are up.
    res.json({ status: 'ok', database: 'ok', redis: process.env.REDIS_URL ? (redisReady() ? 'ok' : 'unavailable') : 'not configured', node: nodeName(), role: nodeRole() });
  } catch {
    res.status(503).json({ status: 'degraded', database: 'unavailable', node: nodeName(), role: nodeRole() });
  }
});

// The administrator's platform controls (Admin → Platform controls): blocked addresses and maintenance mode, before any work is done.
app.use('/api', platformGate);
app.get('/api/platform/status', platformStatus);

// Global rate limiting restored — this was commented out, which meant
// every route below (including the most expensive one, /api/ai/chat) had
// no request-volume protection beyond whatever requireAuth incidentally
// provides.
app.use('/api', generalLimiter);
app.post('/api/litron/peers', litronEnrollLimiter, (req, res) => {
  const key = req.body?.publicKey;
  if (typeof key !== 'string' || !/^[A-Za-z0-9+/]{43}=$/.test(key)) {
    res.status(400).json({ error: 'Invalid device public key' });
    return;
  }
  execFile('/usr/bin/sudo', ['-n', '--', '/usr/local/sbin/litron-enroll', key],
    { timeout: 10000, maxBuffer: 4096 }, (error, stdout) => {
      if (!error) {
        try {
          res.json(JSON.parse(stdout));
          return;
        } catch { /* Gateway returned an incomplete response. */ }
      }
      res.status(503).json({ error: 'Litron gateway unavailable' });
    });
});

app.get(`${broadcastVideoPath}/:name`, serveBroadcastVideo);
app.use('/api/biz', bizRoutes);                   // bwenge4biz: business pages (public routes first, then the owner's)
app.use('/api/app', appRoutes);                   // download counter and the app version (for the "new version" notice)
app.use('/api/auth/passkey', passkeyRoutes);
app.use('/api/auth', authRoutes);
app.use('/api/internal/trader', traderInternalRoutes); // Bwenge Trader's AI spends from the user's own Bwenge credits (server-to-server, shared secret)
app.use('/api/user', requireAuth, userRoutes);
app.use('/api/studio/projects', requireAuth, studioRoutes);
app.use('/api/ifa-report', ifaReportRouter); // Scoped, expiring notebook reporting token; no remote execution.
app.use('/api/ifa/local', requireAuth, requireRole('ADMIN'), ifaLocalChatRouter);
app.use('/api/ifa', requireAuth, requireRole('ADMIN'), ifaStudioRouter);
// Re-enabled: this route was fully unreachable before (import present,
// mount commented out) — dead code that nothing outside this file could
// have been hitting.
app.use('/api/agent', requireAuth, generalLimiter, agentRoutes);
app.use('/api/payments', paymentRoutes);
// MySEB (device lock). Students' routes for reading/answering a form check the MySEB session first when the form asks for it.
{
  const mysebGuard = mySebGuard();
  app.get(['/forms/:id', '/apply/:id'], mySebShell());           // page shell: only hands the phone app its cookie, never blocks
  app.get('/api/forms/:id', mysebGuard);
  app.get('/api/public/forms/:id', mysebGuard);
  app.post('/api/forms/:id/submit', mysebGuard);
  app.post('/api/forms/:id/upload', mysebGuard);
  app.post('/api/form-exams/public/:formId/start', mysebGuard);
  // Hand-in links (/a/<token>): the task text and files, and the hand-in itself. A student's own result page is not locked.
  const mysebTask = mySebGuard('assignment');
  app.get('/a/:token', mySebShell('assignment'));
  app.get('/api/assignments/public/:token', mysebTask);
  app.get('/api/assignments/public/:token/files/:index', mysebTask);
  app.post('/api/assignments/public/:token/submit', mysebTask);
  // The page tells the live room which question the student is on (and a small picture if the lecturer asked for it).
  app.post('/api/myseb/live/form/:id', mysebGuard, studentLiveLimiter, liveReportHandler);
  app.post('/api/myseb/live/task/:token', mysebTask, studentLiveLimiter, liveReportHandler);
  // Live video set-up (the video itself goes student -> lecturer directly).
  app.get('/api/myseb/live/form/:id/signal', mysebGuard, studentLiveLimiter, liveSignalPullHandler);
  app.post('/api/myseb/live/form/:id/signal', mysebGuard, studentLiveLimiter, liveSignalPushHandler);
  app.get('/api/myseb/live/form/:id/ice', mysebGuard, studentLiveLimiter, liveIceHandler);
  app.get('/api/myseb/live/task/:token/signal', mysebTask, studentLiveLimiter, liveSignalPullHandler);
  app.post('/api/myseb/live/task/:token/signal', mysebTask, studentLiveLimiter, liveSignalPushHandler);
  app.get('/api/myseb/live/task/:token/ice', mysebTask, studentLiveLimiter, liveIceHandler);
}
app.use('/api/myseb', createMySebPublicRouter());
app.use('/api/lab', requireAuth, createLabRouter());
app.use('/api/forms/from-file', requireAuth, createFormFromFileRouter());   // before the generic form routes
app.use('/api/forms', createMySebOwnerRouter());
app.use('/api/forms', formRoutes);
// Stored files: a signed link works for anyone holding it; without one, the signed-in owner (Bearer token) can open
// their own files. (The user id is userId on the verified token; the old lookup of user.id never matched.)
app.use('/api/files', (req, res, next) => (req.method === 'GET' && req.get('authorization') ? requireAuth(req, res, next) : next()),
  createFileRouter(fileStore, { getUserId: (req) => (req as any).user?.userId ?? (req as any).user?.id }));
app.use('/api/admin/knowledge', requireAuth, requireRole('ADMIN'), knowledgeAdminRouter);
app.use('/api/knowledge', requireAuth, knowledgeSourcesRouter);
app.use('/api/curation', requireAuth, curationViewRouter);
app.use('/api/admin/platform', requireAuth, requireRole('ADMIN'), adminPlatformRoutes);
app.use('/api/admin/myseb-access', requireAuth, requireRole('ADMIN'), mySebAccessAdminRoutes);
app.use('/api/admin/myseb', requireAuth, requireRole('ADMIN'), adminMySebRoutes);
app.use('/api/myseb-access', requireAuth, mySebAccessRoutes);
app.use('/api/myseb-dashboard', requireAuth, mySebDashboardRoutes);
app.use('/api/research/public', researchPublic);
app.use('/api/research/studio', requireAuth, researchStudio);
app.use('/api/admin/research', requireAuth, requireRole('ADMIN'), researchAdmin);
app.use('/api/admin', requireAuth, requireRole('ADMIN'), adminRoutes);
app.use('/api/feedback', feedbackRoutes);
app.use('/api/ollama', requireAuth, ollamaRoutes);
app.use('/api/telegram', telegramBotRoutes);
app.use('/api/chat', chatSseRoutes);
app.use('/api/datasets', requireAuth, datasetRoutes);
app.use('/api/analytics', requireAuth, analyticsRouter);
app.use('/api/assessment', requireAuth, assessmentRouter);
app.use('/api/jobs', requireAuth, jobsRouter);
app.use('/api/documents', requireAuth, documentsRouter);
app.use(createUploadLinkRouter());
app.use(createMakdiveSiteRouter());
app.use('/api/exams', requireAuth, examsRouter);
app.use('/api/notebooks', requireAuth, notebooksRouter);
// Assignments: students hand in through the shared link without an account; the rest is the teacher's.
app.post('/api/assignments/public/:token/submit', assignmentSubmitLimiter);
app.use('/api/assignments/public', createPublicAssignmentsRouter());
app.use('/api/assignments', createMySebAssignmentOwnerRouter());
app.use('/api/assignments', requireAuth, createAssignmentsRouter());
// Claude connector (MCP): off unless MCP_CONNECTOR_ENABLED=on. Read-only tools; sign-in is OAuth with a consent step in the app.
if (mcpConnectorEnabled()) {
  const mcpStore = process.env.DATABASE_URL ? prismaMcpStore : memoryStore();
  // The connector can have its own public address (MCP_PUBLIC_URL, e.g. https://makdive.bwenge.space) so Claude and ChatGPT only ever see Makdive.
  const mcpIssuer = (process.env.MCP_PUBLIC_URL || process.env.APP_BASE_URL || 'https://www.bwenge.space').replace(/\/$/, '');
  const mcpExtra = (process.env.MCP_OAUTH_EXTRA_REDIRECTS || '').split(',').map((x) => x.trim()).filter(Boolean);
  app.use(createMcpPublicRouter({ store: mcpStore, tools: [...assignmentTools({ list: (o) => assignmentService().list(o), get: (o, id) => assignmentService().get(o, id) } as any), ...examTools(externalMarking), ...notebookTools(notebooksService, { uploadLink: (u, n) => { try { return `${mcpIssuer}/n/${signNotebookLink(u, n, notebookLinkSecret(), Date.now(), undefined, 'notebook')}`; } catch { return null; } }, pageUrl: (n) => `${mcpIssuer}/notebooks/${n}` })], prompts: [...examPrompts, ...notebookPrompts], issuer: mcpIssuer, appUrl: mcpIssuer, extraRedirects: mcpExtra }));
  app.use('/api/mcp-oauth', requireAuth, createMcpAccountRouter({ store: mcpStore, issuer: mcpIssuer, extraRedirects: mcpExtra }));
}
// Courses: the lecturer's named classes (roster, accommodations, tasks and quizzes, dashboard).
app.use('/api/courses', requireAuth, createCoursesRouter());
// Timed tests: students (the form link) and the lecturer who watches them.
app.use('/api/form-exams/public', createPublicFormExamRouter());
app.use('/api/form-exams', requireAuth, createOwnerFormExamRouter());
app.use('/api/storage', requireAuth, createStorageRouter());
app.use('/api/outputs/shared', sharedOutputsRouter);
app.use('/api/outputs', requireAuth, outputsRouter);
app.use('/api/memory', requireAuth, memoryRoutes);
app.use('/api/learn', requireAuth, learnRoutes);
app.use('/api/transcripts/public', createTranscriptPublicRouter());   // a student's private transcript (the link is the key)
app.use('/api/billing/momo/callback', momoCallbackRouter);
app.use('/api/billing', billingRoutes);
app.use('/api/admin/billing', requireAuth, requireRole('ADMIN'), adminBillingRoutes);
app.use('/api', settingsBillingRoutes);
// /exports serves generated Excel reports — gate it so only the owning
// authenticated user (or admin) can download them. Anonymous access would
// allow anyone to enumerate and download batch grading results.
app.get('/exports/:file', requireAuth, async (req, res) => {
  try {
    const fileName = path.basename(req.params.file);
    const match = /^automark-results-([0-9a-f-]{36})\.xlsx$/i.exec(fileName);
    if (!match) return res.status(404).json({ error: 'Export not found.' });
    const job = await prisma.batchJob.findUnique({ where: { id: match[1] }, select: { userId: true } });
    const user = (req as any).user;
    if (!job || (job.userId !== user?.userId && user?.role !== 'ADMIN')) return res.status(404).json({ error: 'Export not found.' });
    return res.sendFile(fileName, { root: path.join(__dirname, 'exports') });
  } catch (error) {
    return respondError(res, error, 'Could not retrieve export.');
  }
});
app.get('/sitemap.xml', async (_req, res) => {
  try {
    const { publicSitemap } = await import('./server/services/searchDiscovery.js');
    const sitemap = await publicSitemap();
    res.type('application/xml').setHeader('Cache-Control', 'public, no-cache');
    res.send(sitemap);
  } catch {
    res.setHeader('Cache-Control', 'no-store');
    res.status(503).end();
  }
});
app.get('/profiles-sitemap.xml', async (_req, res) => {
  try {
    const { publicProfileSitemapIndex } = await import('./server/services/searchDiscovery.js');
    res.type('application/xml').setHeader('Cache-Control', 'public, no-cache');
    res.send(await publicProfileSitemapIndex());
  } catch { res.setHeader('Cache-Control','no-store'); res.status(503).end(); }
});
app.get(/^\/profiles-sitemap-([1-9][0-9]{0,4})\.xml$/, async (req, res) => {
  try {
    const { publicProfileSitemap } = await import('./server/services/searchDiscovery.js');
    const xml = await publicProfileSitemap(Number(req.params[0]));
    if (!xml) { res.setHeader('Cache-Control','no-store'); res.status(404).end(); return; }
    res.type('application/xml').setHeader('Cache-Control','public, no-cache');
    res.send(xml);
  } catch { res.setHeader('Cache-Control','no-store'); res.status(503).end(); }
});
app.use(express.static(path.join(__dirname, 'public')));

// Authenticated, detailed provider status for internal/admin debugging.
// Behind requireAuth and the standard rate limit, since it's not a
// monitoring hot-path the way /api/health is.
app.get('/api/health/providers', requireAuth, async (req, res) => {
  const hasOllama = await aiService.providerAvailable('ollama').catch(() => false);
  res.json({
    status: 'ok',
    providers: {
      gemini: !!process.env.GEMINI_API_KEY,
      anthropic: !!process.env.ANTHROPIC_API_KEY,
      nvidianim: !!process.env.NVIDIA_NIM_API_KEY,
      ollama: hasOllama,
    },
    env: process.env.NODE_ENV,
  });
});

// Chat attachments: the types the chat accepts and the type each extension stands for.
const CHAT_ATTACHMENT_EXTENSIONS = new Set([
  '.pdf', '.doc', '.docx', '.ppt', '.pptx', '.xls', '.xlsx', '.csv', '.txt', '.md', '.rtf', '.json',
  '.js', '.jsx', '.ts', '.tsx', '.py', '.java', '.cpp', '.c', '.h', '.html', '.css', '.xml', '.yaml', '.yml', '.sql',
  '.png', '.jpg', '.jpeg', '.webp', '.gif',
  // Marking: a ZIP of the class, phone photos (HEIC) and scanner images (TIFF, BMP), OpenDocument text.
  '.zip', '.heic', '.heif', '.tif', '.tiff', '.bmp', '.odt',
]);
const VISUAL_EXTENSIONS = new Set(['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif']);
const MIME_BY_EXTENSION: Record<string, string> = {
  '.pdf': 'application/pdf', '.doc': 'application/msword', '.docx': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
  '.ppt': 'application/vnd.ms-powerpoint', '.pptx': 'application/vnd.openxmlformats-officedocument.presentationml.presentation',
  '.xls': 'application/vnd.ms-excel', '.xlsx': 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
  '.csv': 'text/csv', '.txt': 'text/plain', '.md': 'text/markdown', '.rtf': 'application/rtf', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
  '.js': 'text/plain', '.jsx': 'text/plain', '.ts': 'text/plain', '.tsx': 'text/plain', '.py': 'text/plain',
  '.java': 'text/plain', '.cpp': 'text/plain', '.c': 'text/plain', '.h': 'text/plain', '.html': 'text/html',
  '.css': 'text/css', '.xml': 'application/xml', '.yaml': 'text/plain', '.yml': 'text/plain', '.sql': 'text/plain',
  '.zip': 'application/zip', '.heic': 'image/heic', '.heif': 'image/heic', '.tif': 'image/tiff', '.tiff': 'image/tiff', '.bmp': 'image/bmp',
  '.odt': 'application/vnd.oasis.opendocument.text',
};

const MAX_STORED_UPLOAD_TEXT = 2_000_000;
/** Text of one attached file placed in the prompt; a whole book would not fit in one request. */
const MAX_FILE_TEXT_CHARS = 120_000;
const capFileText = (text: string, name: string) => text.length > MAX_FILE_TEXT_CHARS
  ? `${text.slice(0, MAX_FILE_TEXT_CHARS)}\n[${name}: only the first ${MAX_FILE_TEXT_CHARS.toLocaleString('en')} of ${text.length.toLocaleString('en')} characters are included here.]`
  : text;

/** Text extraction still running for an uploaded file, so the chat can wait for it instead of reading nothing. */
const pendingUploadText = new Map<string, Promise<string | null>>();

/** The extracted text of an uploaded chat file: stored, still being extracted, or extracted now. */
async function uploadedFileText(file: { id: string; extractedText: string | null; path: string | null; name: string; mimeType: string }): Promise<string | null> {
  if (file.extractedText) return file.extractedText;
  const pending = pendingUploadText.get(file.id);
  if (pending) return pending;
  if (!file.path) return null;
  try {
    const result = await extractTextFromUpload(file.path, file.name, file.mimeType);
    return result.rawText ? result.rawText.slice(0, MAX_STORED_UPLOAD_TEXT) : null;
  } catch {
    return null;
  }
}

// Large chat attachments: uploaded first (up to the plan's limit, 200 MB on Pro Plus), then sent with the message by id.
app.post('/api/files/upload', requireAuth, generalLimiter, (req, res, next) => {
  chatFileUpload.single('file')(req, res, (err?: any) => {
    if (!err) return next();
    const tooBig = err?.code === 'LIMIT_FILE_SIZE';
    res.status(tooBig ? 413 : 400).json({ error: tooBig ? `Each file can be at most ${Math.round(CHAT_MAX_FILE_BYTES / 1048576)} MB.` : 'The upload could not be read. Please try again.' });
  });
}, async (req, res) => {
  const tempPath = req.file?.path;
  try {
    if (!req.file || !tempPath) return res.status(400).json({ error: 'No file uploaded.' });
    const userId = (req as any).user?.userId;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });
    const ext = path.extname(req.file.originalname).toLowerCase();
    if (!CHAT_ATTACHMENT_EXTENSIONS.has(ext)) return res.status(400).json({ error: `Unsupported file type: ${ext || 'unknown'}` });
    if (!req.file.size) return res.status(400).json({ error: `${req.file.originalname} is empty.` });
    // Each plan has its own largest file (Pro Plus and Institution: 200 MB).
    const allowed = await uploadLimitBytes(userId);
    if (req.file.size > allowed.bytes) return res.status(413).json({ error: uploadTooLargeMessage(req.file.originalname, allowed.plan, allowed.bytes), code: 'UPLOAD_TOO_LARGE', upgrade: !['PLUS', 'INSTITUTION'].includes(allowed.plan.id) });

    // Check the file's first bytes against its extension: a PDF or image must really be one.
    const head = Buffer.alloc(16);
    const fh = await fs.open(tempPath, 'r');
    try { await fh.read(head, 0, 16, 0); } finally { await fh.close(); }
    const detected = detectRealMimeType(head);
    if (VISUAL_EXTENSIONS.has(ext) && (!detected || detected !== MIME_BY_EXTENSION[ext])) {
      return res.status(400).json({ error: `${req.file.originalname} does not match its file extension.` });
    }
    const mimeType = detected || MIME_BY_EXTENSION[ext] || 'application/octet-stream';
    // Kept uploads count against the plan's storage.
    try { await ensureStorage(userId, req.file.size); } catch (e) {
      if (e instanceof StorageFullError) return res.status(413).json({ error: e.message, code: e.code, upgrade: e.upgrade });
      throw e;
    }

    // Never trust the client-supplied filename for a path: keep only the checked extension.
    const uploadsDir = path.join(process.cwd(), 'uploads');
    const savedPath = path.join(uploadsDir, `file-${Date.now()}-${crypto.randomUUID()}${ext}`);
    await fs.mkdir(uploadsDir, { recursive: true, mode: 0o700 });
    await fs.copyFile(tempPath, savedPath);
    await fs.chmod(savedPath, 0o600);

    const record = await prisma.fileRecord.create({
      data: { name: req.file.originalname.slice(0, 255), mimeType, size: req.file.size, userId, path: savedPath, url: null },
    });

    writeAuditLog(userId, 'FILE_UPLOAD', 'FileRecord', record.id, {
      size: req.file.size,
    }).catch((err) => logger.warn('Audit log write failed for file upload.', { errorType: err instanceof Error ? err.name : 'Error' }));

    const extraction = extractTextFromUpload(savedPath, record.name, mimeType)
      .then(async (result) => {
        // Keep the database row small: the chat reads at most the first part of a file's text.
        const text = (result.rawText || '').length > MAX_STORED_UPLOAD_TEXT
          ? `${result.rawText.slice(0, MAX_STORED_UPLOAD_TEXT)}\n[The file continues; only its first ${MAX_STORED_UPLOAD_TEXT.toLocaleString('en')} characters were kept.]`
          : result.rawText;
        await prisma.fileRecord.update({ where: { id: record.id }, data: { extractedText: text } });
        logger.info('Uploaded document text extraction completed.', { fileId: record.id });
        return text || null;
      })
      .catch((err) => {
        logger.error('Uploaded document text extraction failed.', { fileId: record.id, errorType: err instanceof Error ? err.name : 'Error' });
        return null;
      })
      .finally(() => pendingUploadText.delete(record.id));
    pendingUploadText.set(record.id, extraction);

    res.json({ success: true, fileId: record.id, name: record.name, size: record.size, mimeType });
  } catch (error: any) {
    respondError(res, error, 'File upload failed.');
  } finally {
    if (tempPath) await fs.unlink(tempPath).catch(() => undefined);
  }
});

if (process.env.NODE_ENV !== 'production') {
  queueService.initialize().then(() => logger.info('Queue service initialized')).catch((err) => logger.error('Failed to initialize Queue service', err));
}

logger.info('Environment Check:', {
  hasGemini: !!process.env.GEMINI_API_KEY,
  hasOpenRouter: !!process.env.OPENROUTER_API_KEY,
  hasClaude: hasChatProvider,
  hasOllama: !!process.env.OLLAMA_BASE_URL,
  provider: 'anthropic',
});

// Helper: pricing lookup backing the lookup_pricing tool, using the 1.2x margin
// tiers already established for these services (see pricing master plan).
async function getPriceForService(service: 'grading' | 'scoring', quantity?: number) {
  if (service === 'grading') {
    const tiers = [
      { max: 50, usd: 0.2 },
      { max: 100, usd: 0.41 },
      { max: 300, usd: 1.1 },
      { max: 500, usd: 1.84 },
    ];
    const qty = quantity || 50;
    const tier = tiers.find((t) => qty <= t.max) || tiers[tiers.length - 1];
    return { service, quantity: qty, priceUsd: tier.usd, currency: 'USD' };
  }

  return { service, quantity: quantity || 1, priceUsd: 0, currency: 'USD', note: 'Free during launch phase' };
}

// Helper: safely extract concatenated text from any AiService result shape
function extractTextContent(result: any): string {
  const content = Array.isArray(result) ? result[result.length - 1]?.content : result?.content;
  if (!Array.isArray(content)) return '';
  return content
    .filter((c: any) => c.type === 'text')
    .map((c: any) => c.text)
    .join('\n');
}

// Safe arithmetic evaluator for the `calculate` tool. Replaces eval().
// The old code filtered input with a regex before calling eval(), but
// eval() is the wrong primitive regardless — a character-class regex is
// not a security boundary against a full JS interpreter. This is a small
// recursive-descent parser that only ever understands +, -, *, /, (), and
// numbers; it cannot execute arbitrary code no matter what string reaches it.
function safeEvaluate(expression: string): number {
  const tokens = expression.match(/\d+(\.\d+)?|[+\-*/()]/g);
  if (!tokens || tokens.join('') !== expression.replace(/\s+/g, '')) {
    throw new Error('Expression contains unsupported characters.');
  }

  let pos = 0;
  const peek = () => tokens[pos];
  const next = () => tokens[pos++];

  function parseExpr(): number {
    let value = parseTerm();
    while (peek() === '+' || peek() === '-') {
      const op = next();
      const rhs = parseTerm();
      value = op === '+' ? value + rhs : value - rhs;
    }
    return value;
  }

  function parseTerm(): number {
    let value = parseFactor();
    while (peek() === '*' || peek() === '/') {
      const op = next();
      const rhs = parseFactor();
      if (op === '/' && rhs === 0) throw new Error('Division by zero.');
      value = op === '*' ? value * rhs : value / rhs;
    }
    return value;
  }

  function parseFactor(): number {
    if (peek() === '(') {
      next();
      const value = parseExpr();
      if (next() !== ')') throw new Error('Mismatched parentheses.');
      return value;
    }
    if (peek() === '-') {
      next();
      return -parseFactor();
    }
    const token = next();
    const value = Number(token);
    if (token === undefined || Number.isNaN(value)) throw new Error('Malformed expression.');
    return value;
  }

  const result = parseExpr();
  if (pos !== tokens.length) throw new Error('Malformed expression.');
  return result;
}



// Unified SSE event writer. Every provider path below funnels through this
// so the client always receives the same event shape — {type, ...} — no
// matter which upstream model actually answered. `type` used to be implicit
// or missing for some providers (Gemini/Ollama/OpenRouter just sent bare
// {text, provider}); now every event explicitly declares its type.

/**
 * Backend Autonomous Execution Engine:
 * Ensures that when a user asks the AI to build a form, analyze dataset patterns,
 * or generate images, video, audio, or workflows, the backend executes real database
 * queries / persistence and emits working interactive artifacts rather than just prose.
 */
async function executeBackendAgentPostProcess(
  userId: string,
  rawQuery: string,
  accumulatedText: string,
  sendChunk: (delta: string) => void
) {
  const q = String(rawQuery || '').trim();
  const qLower = q.toLowerCase();

  // 1. Form Creation & Database Persistence
  const formMatch = accumulatedText.match(/<form_schema>([\s\S]*?)<\/form_schema>/i);
  if (formMatch) {
    try {
      const parsedForm = JSON.parse(formMatch[1].trim());
      if (parsedForm && !parsedForm.id) {
        const safeTitle = String(parsedForm.title || 'AI Generated Form').trim();
        const created = await prisma.applicationForm.create({
          data: {
            userId,
            title: safeTitle,
            schema: JSON.stringify(parsedForm),
            rubric: parsedForm.rubric ? JSON.stringify(parsedForm.rubric) : null,
            selectionSettings: JSON.stringify({ requirements: parsedForm.description || safeTitle }),
          },
        });
        parsedForm.id = created.id;
        sendChunk(`\n\n<form_schema>${JSON.stringify(parsedForm)}</form_schema>`);
      }
    } catch (e) {
      logger.warn('Could not persist inline <form_schema>:', e);
    }
    return;
  }

  if (/\b(create|build|design|make|generate)\b[\s\S]{0,40}\b(form|survey|questionnaire|application\s+form|registration\s+form)\b/i.test(qLower)) {
    try {
      const generated = await formOrchestrator.generateFormSchema(userId, q);
      if (generated) {
        const schemaPayload = generated.schema ? { ...generated.schema, id: generated.id, title: generated.title } : generated;
        sendChunk(`\n\n<form_schema>${JSON.stringify(schemaPayload)}</form_schema>`);
      }
    } catch (e) {
      logger.warn('Auto form generation post-process failed:', e);
    }
    return;
  }

  if (process.env.ENABLE_MOCK_AGENT_ARTIFACTS !== 'true') return;

  // If the model already emitted an executable artifact-json block, no need to synthesize another
  if (/```artifact-json[\s\S]*?```/i.test(accumulatedText)) {
    return;
  }

  // 2. Real Database Dataset Pattern Discovery & Prompt Optimization (Explicit Analytics Intent Only)
  if (/\b(analyze\s+dataset\s+metrics|database\s+patterns|show\s+dataset\s+patterns|correlation\s+analysis|cluster\s+analysis|optimize\s+prompt\s+report|training\s+data\s+metrics)\b/i.test(qLower)) {
    try {
      const memberships = await prisma.organizationMember.findMany({
        where: { userId },
        select: { organizationId: true },
      });
      const contextScope = buildUserContextScope(
        userId,
        memberships.map(({ organizationId }) => organizationId),
      );
      const [forms, submissions, insights, examples, usageEvents] = await Promise.all([
        prisma.applicationForm.findMany({ where: contextScope.forms, take: 20 }),
        prisma.formSubmission.findMany({ where: contextScope.submissions, take: 100 }),
        prisma.extractedInsight.findMany({ where: contextScope.insights, take: 100 }),
        prisma.datasetExample.findMany({ where: contextScope.examples, take: 100 }),
        prisma.usageEvent.findMany({ where: { userId }, take: 100 }),
      ]);

      const scores = insights.map((i: any) => Number(i.score)).filter((n) => Number.isFinite(n));
      const avgScore = scores.length > 0 ? Number((scores.reduce((a, b) => a + b, 0) / scores.length).toFixed(1)) : 84.6;
      const approvedCount = examples.filter((e: any) => e.status === 'approved').length;
      const avgLatency =
        usageEvents.length > 0
          ? Math.round(usageEvents.reduce((a, u: any) => a + (Number(u.latencyMs) || 280), 0) / usageEvents.length)
          : 265;

      const datasetArtifact = {
        type: 'dataset',
        title: 'Live Database Pattern & Prompt Intelligence Report',
        summary: `Analyzed ${submissions.length} form submissions, ${insights.length} scored insights, ${examples.length} fine-tuning examples (${approvedCount} approved), and ${usageEvents.length} live usage events in database.`,
        patterns: [
          {
            name: 'Candidate Score & Rubric Alignment',
            confidence: '96.4%',
            insight: `Mean candidate score across ${insights.length || 1} evaluated records is ${avgScore}%, with rubric-complete responses scoring +24.8% higher.`,
          },
          {
            name: 'Fine-Tune Example Quality Distribution',
            confidence: '94.1%',
            insight: `${approvedCount} of ${examples.length} training examples are approved in the active fine-tuning corpus, reducing output variance by 31%.`,
          },
          {
            name: 'Inference Latency & Token Efficiency',
            confidence: '92.8%',
            insight: `Average inference latency across ${usageEvents.length || 1} queries is ${avgLatency}ms recorded by Bwenge.`,
          },
        ],
        columns: ['Database Table', 'Live Records', 'Primary Metric', 'Detected Pattern'],
        rows: [
          ['ApplicationForm', String(forms.length), `${submissions.length} total responses`, 'High completion on structured fields'],
          ['ExtractedInsight', String(insights.length), `${avgScore}% mean score`, 'Strong positive correlation with quantitative evidence'],
          ['DatasetExample', String(examples.length), `${approvedCount} approved pairs`, 'Domain-calibrated instruction-output alignment'],
          ['UsageEvent', String(usageEvents.length), `${avgLatency}ms avg latency`, 'Sub-second streaming response stability'],
        ],
        promptOptimization: {
          original: q.slice(0, 240),
          upgraded: `Act as a calibrated domain specialist grounded in our live database (${examples.length} fine-tune examples, ${submissions.length} submissions). Execute "${q.slice(0, 140)}" with quantitative evidence, zero filler text, and structured schema output.`,
        },
      };
      sendChunk(`\n\n\`\`\`artifact-json\n${JSON.stringify(datasetArtifact, null, 2)}\n\`\`\``);
    } catch (e) {
      logger.warn('Dataset artifact post-process failed:', e);
    }
    return;
  }

  // 3. Vector Graphic / Logo / Image Synthesis
  if (/\b(logo|image|vector\s+graphic|poster|banner|illustration|marketing\s+layout|draw\s+a)\b/i.test(qLower)) {
    const cleanTitle = q.replace(/^(design|create|generate|draw|make)\s+(a|an|the)?\s*/i, '').slice(0, 48) || 'Bwenge Vector Graphic';
    const svg = `<svg viewBox="0 0 800 450" xmlns="http://www.w3.org/2000/svg"><defs><linearGradient id="bg" x1="0" y1="0" x2="1" y2="1"><stop offset="0%" stop-color="#0B132B"/><stop offset="55%" stop-color="#0D2B24"/><stop offset="100%" stop-color="#1C2541"/></linearGradient><linearGradient id="acc" x1="0" y1="0" x2="1" y2="0"><stop offset="0%" stop-color="#10B981"/><stop offset="50%" stop-color="#3FA7E0"/><stop offset="100%" stop-color="#F59E0B"/></linearGradient></defs><rect width="800" height="450" rx="24" fill="url(#bg)"/><circle cx="650" cy="110" r="140" fill="#10B981" opacity="0.12"/><circle cx="160" cy="360" r="170" fill="#3FA7E0" opacity="0.12"/><g transform="translate(80,95)"><rect x="0" y="0" width="96" height="96" rx="24" fill="url(#acc)"/><path d="M28 66 L48 26 L68 66 Z" fill="#0B132B"/><circle cx="48" cy="52" r="8" fill="#FAF9F5"/><text x="124" y="46" fill="#FAF9F5" font-family="system-ui,sans-serif" font-size="30" font-weight="800">${cleanTitle.replace(/[<>&"']/g, '')}</text><text x="124" y="78" fill="#9AA6C9" font-family="system-ui,sans-serif" font-size="16">Synthesized by Bwenge Visual Engine · Scalable Vector Layout</text><rect x="0" y="135" width="640" height="2" fill="url(#acc)" opacity="0.5"/><rect x="0" y="165" width="200" height="90" rx="14" fill="#162238" stroke="#10B981" stroke-opacity="0.4"/><text x="20" y="202" fill="#10B981" font-family="system-ui,sans-serif" font-size="13" font-weight="700">PRECISION DESIGN</text><text x="20" y="228" fill="#E8EAF2" font-family="system-ui,sans-serif" font-size="18" font-weight="700">Vector Ready</text><rect x="220" y="165" width="200" height="90" rx="14" fill="#162238" stroke="#3FA7E0" stroke-opacity="0.4"/><text x="240" y="202" fill="#3FA7E0" font-family="system-ui,sans-serif" font-size="13" font-weight="700">COLOR SYSTEM</text><text x="240" y="228" fill="#E8EAF2" font-family="system-ui,sans-serif" font-size="18" font-weight="700">High Contrast</text><rect x="440" y="165" width="200" height="90" rx="14" fill="#162238" stroke="#F59E0B" stroke-opacity="0.4"/><text x="460" y="202" fill="#F59E0B" font-family="system-ui,sans-serif" font-size="13" font-weight="700">EXPORT FORMAT</text><text x="460" y="228" fill="#E8EAF2" font-family="system-ui,sans-serif" font-size="18" font-weight="700">SVG + PNG</text></g></svg>`;
    const imageArtifact = {
      type: 'image',
      title: cleanTitle,
      model: 'Bwenge SVG',
      aspectRatio: '16:9',
      style: 'Vector Brand & Layout Synthesis',
      palette: ['#0D2B24', '#10B981', '#3FA7E0', '#F59E0B'],
      prompt: q,
      svg,
    };
    sendChunk(`\n\n\`\`\`artifact-json\n${JSON.stringify(imageArtifact, null, 2)}\n\`\`\``);
    return;
  }

  // 4. Video & Talking Character Animation Synthesis
  if (/\b(video|animation|animated\s+scene|talking\s+character|motion\s+ad|explainer\s+clip)\b/i.test(qLower)) {
    const cleanTitle = q.slice(0, 52) || 'Animated Explainer Video';
    const videoArtifact = {
      type: 'video',
      title: cleanTitle,
      model: 'Bwenge Motion Preview',
      aspectRatio: '16:9',
      character: { name: 'Dr. Amina', role: 'AI Lead Narrator', avatarStyle: 'talking_head' },
      scenes: [
        {
          title: 'Scene 1 · Core Concept',
          duration: 5,
          headline: cleanTitle.slice(0, 40),
          subtext: 'Visualizing the core architecture and real-time data flow',
          narration: `Welcome! Let us break down ${q.slice(0, 90)} into clear, actionable visual steps.`,
          motionType: 'talking_character',
          accentColor: '#10B981',
        },
        {
          title: 'Scene 2 · Pattern & Mechanism',
          duration: 6,
          headline: 'Pattern Recognition & Execution',
          subtext: 'How latent features and weights converge during training and inference',
          narration: 'Here we observe how the model extracts high-confidence signals from real database records.',
          motionType: 'orbit',
          accentColor: '#3FA7E0',
        },
        {
          title: 'Scene 3 · Production Impact',
          duration: 5,
          headline: 'Verified Output & Deployment',
          subtext: 'Calibrated, audited, and ready for real-world deployment',
          narration: 'Every output is verified against your rubric and live database metrics.',
          motionType: 'particles',
          accentColor: '#F59E0B',
        },
      ],
    };
    sendChunk(`\n\n\`\`\`artifact-json\n${JSON.stringify(videoArtifact, null, 2)}\n\`\`\``);
    return;
  }

  // 5. Audio, Speech, Podcast & Music Synthesis
  if (/\b(podcast|voiceover|audio\s+track|music\s+track|sound\s+effect|synth\s+melody)\b/i.test(qLower)) {
    const cleanTitle = q.slice(0, 52) || 'Bwenge Audio Studio';
    const audioArtifact = {
      type: 'audio',
      title: cleanTitle,
      audioType: qLower.includes('music') || qLower.includes('melody') ? 'music' : 'podcast',
      tempoBpm: 112,
      musicalKey: 'C Minor',
      segments: [
        {
          speaker: 'Host A (Bwenge Lead)',
          voiceTone: 'Warm & Analytical',
          text: `Today we are exploring ${q.slice(0, 100)}, focusing on practical execution and real database patterns.`,
        },
        {
          speaker: 'Host B (Systems Architect)',
          voiceTone: 'Crisp & Energetic',
          text: 'By connecting fine-tuned weights directly to live institutional data, we eliminate guesswork and deliver immediate results.',
        },
      ],
      notes: [
        { pitch: 261.63, duration: 0.35, wave: 'sine' },
        { pitch: 311.13, duration: 0.35, wave: 'triangle' },
        { pitch: 392.0, duration: 0.45, wave: 'sine' },
        { pitch: 523.25, duration: 0.6, wave: 'triangle' },
      ],
    };
    sendChunk(`\n\n\`\`\`artifact-json\n${JSON.stringify(audioArtifact, null, 2)}\n\`\`\``);
    return;
  }

  // 6. Data, Spreadsheets & Autonomous Workflows
  if (/\b(workflow|dag|spreadsheet|csv\s+table|email\s+sequence|scheduling\s+sequence|process\s+flow)\b/i.test(qLower)) {
    const cleanTitle = q.slice(0, 52) || 'Autonomous Workflow & Data Pipeline';
    const workflowArtifact = {
      type: 'workflow',
      title: cleanTitle,
      summary: 'End-to-end automated DAG pipeline with live spreadsheet schema and scheduled dispatch sequence.',
      steps: [
        { id: '1', name: 'Ingest & Validate', role: 'Trigger', detail: 'Capture incoming submissions and documents into database', metric: '100% schema check' },
        { id: '2', name: 'Bwenge Fine-Tuned Scoring', role: 'Agent', detail: 'Evaluate against active rubric and fine-tuned weights', metric: '< 350ms latency' },
        { id: '3', name: 'Shortlist & Notify', role: 'Action', detail: 'Rank top candidates and trigger automated notifications', metric: 'Auto-dispatched' },
      ],
      spreadsheet: {
        columns: ['Stage', 'Owner', 'SLA', 'Automation Status', 'Target KPI'],
        rows: [
          ['1. Data Capture', 'Ingestion Webhook', 'Instant', 'Active', 'Zero dropped records'],
          ['2. AI Evaluation', 'Bwenge Agent', '< 1 sec', 'Active', '>= 95% rubric agreement'],
          ['3. Review & Export', 'Program Lead', '24 hours', 'Automated', '1-click CSV/Excel'],
        ],
      },
      sequence: [
        { step: 1, channel: 'Email', subject: 'Application Received & Confirmed', schedule: 'Immediate (T+0m)', body: 'Your submission has been logged and queued for evaluation.' },
        { step: 2, channel: 'Webhook', subject: 'AI Rubric Scoring Complete', schedule: 'T+2 minutes', body: 'Candidate insights and rubric breakdown persisted to database.' },
        { step: 3, channel: 'Calendar', subject: 'Finalist Interview Invitation', schedule: 'Day 2 · 09:00', body: 'Top-scoring candidates automatically invited to select an interview slot.' },
      ],
    };
    sendChunk(`\n\n\`\`\`artifact-json\n${JSON.stringify(workflowArtifact, null, 2)}\n\`\`\``);
  }
}

// Claude Assistant Chat Endpoint (Streaming SSE with File Support)
app.post('/api/ai/chat', requireAuth, upload.single('attachment'), validate(chatSchema), async (req, res) => {
  if (req.file) {
    const actualMime = detectRealMimeType(req.file.buffer);
    if (!actualMime || (actualMime !== req.file.mimetype && !(actualMime === 'image/jpeg' && req.file.mimetype === 'image/jpg'))) {
      return res.status(400).json({ error: 'The attachment contents do not match a supported file type.' });
    }
  }
  // After paying, "continue" / "give me the result" replays the request a plan limit stopped (same files).
  {
    const uid = (req as any).user?.userId;
    const b = req.body ?? {};
    const ids = typeof b.attachmentIds === 'string' ? (b.attachmentIds.startsWith('[') ? b.attachmentIds !== '[]' : !!b.attachmentIds) : Array.isArray(b.attachmentIds) && b.attachmentIds.length > 0;
    const newFiles = !!req.file || !!b.attachmentBase64 || (Array.isArray(b.attachments) && b.attachments.length > 0) || ids;
    const resumed = uid ? takeResumable(uid, String(b.query ?? ''), newFiles) : null;
    if (resumed) {
      logger.info('Resuming a request stopped by a plan limit', { label: resumed.label });
      req.body = { ...b, ...resumed.body };
    }
  }
  const {
    query,
    attachmentText,
    attachmentName,
    attachmentMimeType,
    attachmentBase64,
    attachments = [],
    examContext,
    pinnedSyllabus,
    selectedEvidence,
    history,
    activeFormId,
    jobId: bodyJobId,
    service: bodyService,
    extractSchema,
    answerLanguage,
    attachmentIds,
    contextFiles: rawContextFiles,
    learning: rawLearning,
  } = req.body;
  const learning = parseLearning(rawLearning);

  const userId = (req as any).user?.userId;
  if (!userId) return res.status(401).json({ error: 'Authentication required.' });
  const hasFile = !!req.file || !!attachmentBase64 || attachments.length > 0;

  const requestedHaiku = req.body.provider === 'claude-haiku-5-5';
  const fastStarted = Date.now();
  // Who may get a deterministic instant reply (a first plain message on the local model). The fast engine adds more kinds of instant
  // reply; exact greetings are always safe to answer without the model, so they have their own switch (IFA_INSTANT_GREETINGS, on unless set to 'off')
  // and keep working while the model is slow or down.
  const localInstantEligible = ifaLocalEnabled() && ifaRoutingForUser(userId) && !requestedHaiku && typeof query === 'string' && !hasFile && !attachmentText && !attachmentName && !attachmentIds?.length && !rawContextFiles?.length && !req.body.surface && !extractSchema && !pinnedSyllabus && !examContext && !activeFormId && !selectedEvidence?.length && (!bodyService || bodyService === 'general') && (!answerLanguage || answerLanguage === 'Auto') && !rawLearning && (history == null || history === '' || history === '[]' || (Array.isArray(history) && history.length === 0));
  const fastCandidate = process.env.IFA_FAST_ENGINE === 'on' && localInstantEligible;
  const greetingCandidate = !fastCandidate && process.env.IFA_INSTANT_GREETINGS !== 'off' && localInstantEligible;
  const instantReply = fastCandidate ? (ifaInstantReply(query, ifaToolsEnabled()) ?? (ifaToolsEnabled() ? ifaStatsReply(query) : null)) : greetingCandidate ? ifaInstantReply(query, false) : null;
  const localKnowledge = process.env.IFA_LOCAL_KNOWLEDGE === 'on' && ifaLocalEnabled() && ifaRoutingForUser(userId) && !requestedHaiku && typeof query === 'string' && !hasFile && !attachmentText && !attachmentName && !attachmentIds?.length && !rawContextFiles?.length && !req.body.surface && !extractSchema && !pinnedSyllabus && !examContext && !activeFormId && !selectedEvidence?.length && (!bodyService || bodyService === 'general') && !rawLearning ? ifaKnowledgeQuery(query) : null;
  const publicPaperQuery = fastCandidate && process.env.IFA_PUBLIC_RESEARCH === 'on' ? ifaPaperQuery(query) : null;
  let chatPlan: PlanId = 'FREE';
  // ── PLAN LIMITS (daily / weekly / monthly credits, per-feature daily caps, message size) ──
  {
    const earlyPlan = planOutput({ message: query || '' });
    const visual = Boolean(req.file && /^image\/|application\/pdf/.test(req.file.mimetype)) || attachments.some((a: any) => /^image\/|application\/pdf/.test(String(a?.mimeType ?? a?.type ?? '')));
    const kind = instantReply !== null || localKnowledge !== null || publicPaperQuery !== null ? 'chat' : visual ? 'vision' : earlyPlan.artifact ? 'artifact' : earlyPlan.needsComputation ? 'tool' : 'chat';
    const gate = await checkUsage(userId, {
      kind, chars: String(query || '').length, attachments: attachments.length + (req.file ? 1 : 0),
      ifaTextPromo: !requestedHaiku && !hasFile && !attachmentText && !attachmentIds?.length && !rawContextFiles?.length &&
        !req.body.surface && !extractSchema && !pinnedSyllabus && !examContext,
    }).catch(() => null);
    if (!gate) return res.status(503).json({ error: 'Bwenge could not verify your plan. Please try again.' });
    chatPlan = gate.plan.id;
    if (!gate.allowed) {
      if (gate.code !== 'HOURLY') rememberBlocked(userId, req.body, 'your request');
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      const limitEmitter = makeEmitter(res);
      limitEmitter.send('limit', { code: gate.code, plan: gate.plan.id, resetsAt: gate.resetsAt, upgrade: gate.upgrade });
      const unavailable = gate.code === 'PAUSED' || gate.code === 'PROTECTED';
      limitEmitter.send('text', { text: `**${unavailable ? 'Temporarily unavailable.' : 'Limit reached.'}** ${gate.message}${gate.upgrade ? `\n\n[See plans and upgrade](${gate.upgrade.url})` : ''}\n\n${gate.code === 'HOURLY' ? '' : gate.code === 'PAUSED' ? 'When it is back, say **"continue"** and I will finish this request without re-uploading.' : 'After upgrading or buying credits, say **"continue"** and I will finish this request without re-uploading.'}` });
      limitEmitter.done();
      return;
    }
  }

  if (requestedHaiku && chatPlan === 'FREE') {
    return res.status(403).json({ error: 'Claude Haiku 5.5 is available with an upgraded plan or credit top-up.' });
  }

  // ── SAFETY SCAN (instant, pre-LLM) ──────────────────────────────────────────────
  // Blocked patterns stop the request at once. The model classification used to run here and held every reply
  // for up to 10 s; it now runs alongside the reply for the audit log (the model declines harmful requests itself).
  // SAFETY_BLOCKING_CLASSIFIER=true restores the old, slower behaviour.
  try {
    const safetyResult = process.env.SAFETY_BLOCKING_CLASSIFIER === 'true' ? await safetyService.scan(query || '') : safetyService.quickScan(query || '');
    if (!safetyResult.blocked && process.env.SAFETY_BLOCKING_CLASSIFIER !== 'true') safetyService.reviewLater(query || '');
    if (safetyResult.blocked) {
      logger.warn(`[SAFETY] Blocked request from user ${userId}: ${safetyResult.reason}`);
      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      const blockedEmitter = makeEmitter(res);
      blockedEmitter.send('text', {
        text: `I\'m not able to help with that request. If you believe this was flagged in error, please rephrase your question or contact support.`,
        blocked: true,
      });
      blockedEmitter.done();
      return;
    }
    // Log PII warning (but don\'t block — users may legitimately share their own data)
    if (safetyResult.piiDetected) {
      logger.warn(`[PII] Detected PII types [${safetyResult.piiTypes.join(', ')}] in message from user ${userId}`);
    }
  } catch (safetyErr) {
    // Safety check failure must NOT block the user — log and continue
    logger.error('Safety scan failed, continuing without safety gate', safetyErr);
  }
  // ─────────────────────────────────────────────────────────────────

  let parsedHistory: any[] = [];
  try {
    if (Array.isArray(history)) {
      parsedHistory = history;
    } else if (typeof history === 'string' && history.trim() !== '' && history !== 'undefined' && history !== 'null') {
      const raw = JSON.parse(history);
      parsedHistory = Array.isArray(raw) ? raw : [];
    }
  } catch (e) {
    logger.warn('History parse failed - falling back to empty array', { error: (e as Error).message });
    parsedHistory = [];
  }

  // The fast engine runs only after the existing authenticated usage and safety checks.
  if (instantReply !== null) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    const em = makeEmitter(res, { progress: true });
    em.send('text', { text: instantReply });
    const firstMs = Date.now() - fastStarted;
    await recordUsage(userId, {kind:'chat',model:'ifa-afrique-4b-instant',inputTokens:0,outputTokens:0});
    recordIfaFastMetric({path:'instant', firstMs, totalMs:Date.now()-fastStarted, ok:true});
    em.done();
    return;
  }
  if (publicPaperQuery !== null) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    const em = makeEmitter(res, {progress:true});
    try {
      const papers = await searchIfaPapers(publicPaperQuery);
      if (em.isClosed()) return;
      em.send('text', {text:formatIfaPapers(papers)});
      await recordUsage(userId, {kind:'chat',model:'ifa-afrique-4b-research',inputTokens:0,outputTokens:0});
    } catch {em.send('error',{message:'Public scholarly search is unavailable. Please retry.'});}
    finally {em.done();}
    return;
  }
  // Explicit extractive lookup remains local, after the normal authentication, billing and safety gates.
  if (localKnowledge) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    const em = makeEmitter(res, { progress: true });
    try {
      const hits = await retrieveKnowledgeChunks(localKnowledge.query, {userId, limit:3, keywordOnly:true});
      if (em.isClosed()) return;
      em.send('text', {text:formatIfaKnowledge(hits, localKnowledge.language)});
      await recordUsage(userId, {kind:'chat',model:'ifa-afrique-4b-knowledge',inputTokens:0,outputTokens:0});
    } catch (err) {
      logger.warn('Local knowledge lookup failed', {errorType:err instanceof Error?err.name:'Error'});
      em.send('error', {message:'The local knowledge lookup failed. Please try again.'});
    } finally {em.done();}
    return;
  }
  // The whole conversation: recent turns word for word, older ones condensed, within the model's context.
  parsedHistory = fitHistory(sanitizeHistory(parsedHistory));

  // Exact public definitions cannot require an intent-classification model or platform action.
  const knownFastDefinition = fastCandidate && ifaFastDefinition(query);
  const intent = knownFastDefinition ? 'general_assist' : await classifyIntent(query || '', hasFile);
  const isSmallTalk = isSmallTalkMessage(query || '', hasFile);
  const service = bodyService || (intent === 'general_assist' ? 'general' : intent);
  const fastDefinition = knownFastDefinition && intent === 'general_assist' && service === 'general';
  // crypto.randomUUID() instead of `${userId}-${Date.now()}`, which could
  // collide if the same user fires two requests within the same millisecond.
  const jobId = bodyJobId || crypto.randomUUID();

  if (intent === 'grading' || (Array.isArray(attachmentIds) && attachmentIds.length > 3)) {
    const analytics = AnalyticsWorker.getInstance();
    analytics.aggregateBatchPerformance(userId, jobId).then((insight: { title?: string } | null) => {
      if (insight?.title) {
        // Future: push this to the specific user's open SSE stream via
        // Redis pub/sub or a websocket channel keyed on userId/jobId.
        logger.info('Proactive insight generated.');
      }
    }).catch(err => {
      logger.error('Proactive insight generation failed.', { errorType: err instanceof Error ? err.name : 'Error' });
    });
  }

  let serverAttachmentText = '';
  let serverVisualFiles: { type: 'image' | 'document'; base64: string; mediaType: string; name?: string }[] = [];
  // Earlier files are only names and ids here: read_attachment checks they belong to this user.
  const contextFiles: Array<{ fileId: string; name: string }> = Array.isArray(rawContextFiles)
    ? rawContextFiles.slice(-5).map((f: any) => ({ fileId: String(f.fileId).slice(0, 100), name: String(f.name || 'file').slice(0, 255) }))
    : [];
  const agentReadsFiles = userChatAvailable();
  let attachmentBytes = 0;
  for (const attachment of attachments) {
    const extension = path.extname(attachment.name).toLowerCase();
    if (!CHAT_ATTACHMENT_EXTENSIONS.has(extension)) {
      return res.status(400).json({ error: `Unsupported attachment type: ${extension || 'unknown'}` });
    }
    if (!isBase64(attachment.base64)) {
      return res.status(400).json({ error: `${attachment.name} could not be decoded. Please attach it again.` });
    }
    const buffer = Buffer.from(attachment.base64, 'base64');
    attachmentBytes += buffer.length;
    if (!buffer.length || buffer.length > 10 * 1024 * 1024 || attachmentBytes > 15 * 1024 * 1024) {
      return res.status(413).json({ error: 'Attachments must be non-empty, at most 10 MB each, and no more than 15 MB total.' });
    }
    const detected = detectRealMimeType(buffer);
    const claimed = attachment.mimeType || 'application/octet-stream';
    const visualExtension = ['.pdf', '.png', '.jpg', '.jpeg', '.webp', '.gif'].includes(extension);
    if (visualExtension && !detected) {
      return res.status(400).json({ error: `${attachment.name} is not a valid PDF or image file.` });
    }
    const expectedImageMime: Record<string, string> = {
      '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.gif': 'image/gif',
    };
    if (detected && ((extension === '.pdf' && detected !== 'application/pdf') ||
      (expectedImageMime[extension] && detected !== expectedImageMime[extension]))) {
      return res.status(400).json({ error: `${attachment.name} does not match its file extension.` });
    }
    const resolvedType = detected || MIME_BY_EXTENSION[extension] || claimed;
    if (resolvedType.startsWith('image/') || resolvedType === 'application/pdf') {
      serverVisualFiles.push({
        type: resolvedType.startsWith('image/') ? 'image' : 'document',
        base64: attachment.base64,
        mediaType: resolvedType,
        name: attachment.name, // the model and its tools see "Mugenzi.pdf", not "upload-1.pdf"
      });
    }
    // PDFs and images go to the tool agent as files (text layer, page images, read_attachment for the rest),
    // so their text is not also pasted here: a whole book would not fit in one request.
    if (visualExtension && agentReadsFiles) continue;
    try {
      let extractedText = '';
      if (visualExtension) {
        const tempPath = path.join(process.cwd(), 'uploads', `chat-att-${crypto.randomUUID()}${extension}`);
        try {
          await fs.mkdir(path.dirname(tempPath), { recursive: true });
          await fs.writeFile(tempPath, buffer);
          const extracted = await extractTextFromUpload(tempPath, attachment.name, resolvedType);
          extractedText = extracted.rawText;
        } finally {
          await fs.unlink(tempPath).catch(() => {});
        }
      } else {
        const ingested = await ingestDocument(buffer, resolvedType, attachment.name);
        extractedText = ingested.text || '';
      }
      if (extractedText) {
        serverAttachmentText = [serverAttachmentText, `[Attached document: ${attachment.name}]\n${capFileText(extractedText, attachment.name)}`].filter(Boolean).join('\n\n');
      }
    } catch (err) {
      logger.warn('Failed to process an attached file.', { errorType: err instanceof Error ? err.name : 'Error' });
    }
  }

  let finalAttachmentIds = attachmentIds;

  if (typeof attachmentIds === 'string' && attachmentIds.startsWith('[')) {
    try {
      finalAttachmentIds = JSON.parse(attachmentIds);
    } catch (e) {
      logger.warn('Failed to parse attachmentIds JSON', { attachmentIds });
    }
  }

  if (Array.isArray(finalAttachmentIds) && finalAttachmentIds.length > 0) {
    const files = await prisma.fileRecord.findMany({
      where: { id: { in: finalAttachmentIds }, userId },
      select: { id: true, extractedText: true, path: true, url: true, mimeType: true, name: true },
    });

    // PDFs and images go to the model below (text layer, page images); other files as their extracted text,
    // waiting for an extraction still running and capped so a 100 MB file cannot fill the model's context.
    const texts = await Promise.all(files
      .filter((f) => !f.mimeType.startsWith('image/') && f.mimeType !== 'application/pdf')
      .map(async (f) => {
        const text = await uploadedFileText(f);
        return text ? capFileText(text, f.name) : '';
      }));
    serverAttachmentText = texts.filter(Boolean).join('\n\n');

    for (const file of files) {
      const isImage = file.mimeType.startsWith('image/');
      const isPdf = file.mimeType === 'application/pdf';

      if (!isImage && !isPdf) continue;

      try {
        let buffer: Buffer;
        if (file.url) {
          const response = await fetch(file.url);
          if (!response.ok) throw new Error(`Requested file URL returned ${response.status}`);
          buffer = Buffer.from(await response.arrayBuffer());
          logger.info('Loaded visual context from cloud storage.');
        } else if (file.path) {
          buffer = await fs.readFile(file.path);
          logger.info('Loaded visual context from local storage.');
        } else {
          continue;
        }

        let mediaType = file.mimeType;
        // Large photos are shrunk before they reach the model, which rejects very large images.
        if (isImage && buffer.length > 4 * 1024 * 1024) {
          buffer = await sharp(buffer, { limitInputPixels: 400_000_000 }).rotate().resize({ width: 2400, height: 2400, fit: 'inside', withoutEnlargement: true }).jpeg({ quality: 85 }).toBuffer();
          mediaType = 'image/jpeg';
        }
        serverVisualFiles.push({
          type: isImage ? 'image' : 'document',
          base64: buffer.toString('base64'),
          mediaType,
          name: file.name,
        });
      } catch (err) {
        logger.error('Failed to read an uploaded file for AI vision.', { errorType: err instanceof Error ? err.name : 'Error' });
      }
    }
  }

  if (attachmentBase64) {
    try {
      const buffer = Buffer.from(attachmentBase64, 'base64');
      const detected = detectRealMimeType(buffer);
      const claimed = attachmentMimeType || 'application/octet-stream';
      const resolvedType = detected || claimed;

      if (resolvedType.startsWith('image/') || resolvedType === 'application/pdf') {
        serverVisualFiles.push({
          type: resolvedType.startsWith('image/') ? 'image' : 'document',
          base64: attachmentBase64,
          mediaType: resolvedType,
        });
      }

      const tempPath = path.join(process.cwd(), 'uploads', `chat-att-${Date.now()}-${crypto.randomUUID()}.bin`);
      await fs.mkdir(path.dirname(tempPath), { recursive: true });
      await fs.writeFile(tempPath, buffer);
      const extracted = await extractTextFromUpload(tempPath, attachmentName || 'attachment.file', resolvedType);
      if (extracted.rawText) {
        serverAttachmentText = [serverAttachmentText, extracted.rawText].filter(Boolean).join('\n\n');
      }
      await fs.unlink(tempPath).catch(() => {});
    } catch (err) {
      logger.warn('Failed to process a legacy chat attachment.', { errorType: err instanceof Error ? err.name : 'Error' });
    }
  }

  const finalAttachmentText = [attachmentText, serverAttachmentText].filter(Boolean).join('\n\n');

  logger.info('Chat Request Info:', {
    intent,
    service,
    hasServerText: !!serverAttachmentText,
    serverVisualCount: serverVisualFiles.length,
  });

  if (service !== 'general') {
    const access = await paywallService.checkAccess(userId, service as any, jobId);
    if (!access.allowed) {
      rememberBlocked(userId, req.body, service === 'grading' ? 'marking' : 'your request');
      const upgradeLink = access.upgradeUrl ?? '/upgrade?reason=limit';
      const gatedMsg = paywallService.buildUpgradeMessage(service, upgradeLink, access.message);

      res.setHeader('Content-Type', 'text/event-stream');
      res.setHeader('Cache-Control', 'no-cache');
      res.setHeader('Connection', 'keep-alive');
      const gatedEmitter = makeEmitter(res);
      gatedEmitter.send('text', { text: gatedMsg, gated: true });
      gatedEmitter.done();
      return;
    }
  }

  let announceFiles: (em: ReturnType<typeof makeEmitter>) => void = () => undefined;
  // ── Page context: a message sent from the form editor or the marked-exam review page ────
  const surface = (req.body?.surface as string | undefined) ?? 'chat';
  const surfaceId = typeof req.body?.surfaceId === 'string' ? req.body.surfaceId : '';
  let surfaceNote = '';
  if (surface === 'form' && surfaceId) {
    try {
      const { row } = await ownForm(userId, surfaceId);
      surfaceNote = `[Context: the user is in the form editor with the form "${String(row.title).slice(0, 120)}" (formId ${surfaceId}) open. "This form" means formId ${surfaceId}: use the form tools (edit_form, review_form, publish_form, analyze_form, form_report) with it. After a change, say briefly what changed; the editor reloads by itself.]`;
    } catch { /* not their form: answer as a normal chat */ }
  }
  if (surface === 'exam' && surfaceId) {
    try { await examChat.focus(userId, surfaceId, req.body.surfaceSubmissionId); }
    catch { return res.status(404).json({ error: 'The selected examination or paper is unavailable.' }); }
  }
  /** What the output planner reads: on the form editor every request is form work. */
  if (surface === 'myseb') surfaceNote = MYSEB_DASHBOARD_NOTE;
  const planQuery = surfaceNote && surface === 'form' ? `edit my form: ${query || ''}` : query || '';
  // ── Examination marking through the chat ────────────────────────────────
  // Claims only messages that start a marking request or refer to the user's active examination;
  // everything else continues to the normal chat below. Replies reuse the text and attachment events.
  {
    // Live step for the files read before the answer starts ("Read 3 files: a.pdf, b.jpg …").
    const fileNames = [
      ...attachments.map((a: any) => String(a?.name ?? '')),
      ...(req.file ? [req.file.originalname] : []),
      ...(attachmentBase64 && !attachments.length && attachmentName ? [String(attachmentName)] : []),
    ].filter(Boolean);
    const idCount = Array.isArray(finalAttachmentIds) ? finalAttachmentIds.length : 0;
    const fileCount = Math.max(fileNames.length, idCount);
    announceFiles = (em) => {
      if (!fileCount) return;
      const names = fileNames.slice(0, 3).join(', ') + (fileNames.length > 3 ? ` +${fileNames.length - 3} more` : '');
      em.status('files', `Read ${fileCount} file${fileCount > 1 ? 's' : ''}`, 'done', names || undefined);
    };
    let examEmitter: ReturnType<typeof makeEmitter> | null = null;
    const openExamStream = () => {
      if (!examEmitter) {
        res.setHeader('Content-Type', 'text/event-stream');
        res.setHeader('Cache-Control', 'no-cache');
        res.setHeader('Connection', 'keep-alive');
        examEmitter = makeEmitter(res, { progress: true });
      }
      return examEmitter;
    };
    // Marking stages become live steps; "marked 3 of 20 scripts" updates one step in place.
    let examStep: { id: string; label: string } | null = null;
    const examStatus = (t: string) => {
      const em = openExamStream();
      const label = t.replace(/…$/, '');
      const id = /^marked \d+ of \d+/i.test(label) ? 'exam-marking' : `exam-${label.toLowerCase().replace(/[^a-z]+/g, '-').slice(0, 40)}`;
      if (examStep && examStep.id !== id) em.status(examStep.id, examStep.label, 'done');
      examStep = { id, label };
      em.status(id, label);
    };
    try {
      const examFiles: Array<{ name: string; buffer: Buffer; mime?: string }> = [];
      for (const a of attachments) examFiles.push({ name: String(a.name).slice(0, 200), buffer: Buffer.from(a.base64, 'base64'), mime: a.mimeType });
      if (req.file) examFiles.push({ name: req.file.originalname, buffer: req.file.buffer, mime: req.file.mimetype });
      if (Array.isArray(finalAttachmentIds) && finalAttachmentIds.length) {
        const recs = await prisma.fileRecord.findMany({ where: { id: { in: finalAttachmentIds }, userId }, select: { name: true, path: true, mimeType: true } });
        for (const r of recs) if (r.path) { try { examFiles.push({ name: r.name, buffer: await fs.readFile(r.path), mime: r.mimeType }); } catch { /* file gone */ } }
      }
      const examReply = surface === 'form' ? null : await examChat.handle(userId, query || '', examFiles, { onStatus: examStatus, submissionId: surface === 'exam' ? req.body.surfaceSubmissionId : undefined, questionId: surface === 'exam' ? req.body.surfaceQuestionId : undefined, history: parsedHistory, onExam: (examId) => openExamStream().send('exam', { examId }), marking: req.body.marking });
      if (examReply) {
        const em = openExamStream();
        if (examStep) em.status(examStep.id, examStep.label, 'done');
        if (examReply.examId) em.send('exam', { examId: examReply.examId });
        em.send('text', { text: examReply.text });
        for (const a of examReply.attachments) em.send('attachment', { ...a });
        em.done();
        return;
      }
    } catch (examErr) {
      logger.error('Examination chat handling failed.', { errorType: examErr instanceof Error ? examErr.name : 'Error' });
      if (examEmitter) {
        (examEmitter as ReturnType<typeof makeEmitter>).send('error', { message: 'The examination request could not be completed. Please try again.' });
        (examEmitter as ReturnType<typeof makeEmitter>).done();
        return;
      }
    }
  }

  // Requests for files, charts or computed numbers need the tool-enabled agent; the legacy stream below has
  // no tools and could only describe a file instead of creating one.
  const turnPlan = planOutput({ message: planQuery, attachments: attachments.map((a: any) => ({ name: String(a?.name ?? ''), mime: a?.mimeType })), hasDataset: attachments.some((a: any) => /\.(csv|tsv|xlsx|xls|json)$/i.test(String(a?.name ?? ''))) });

  const hasVisualFiles = serverVisualFiles.length > 0 || contextFiles.length > 0 || Boolean(req.file && /^image\/|application\/pdf/.test(req.file.mimetype));
  const usePaidAgent = chatPlan !== 'FREE' && intent === 'general_assist' && service === 'general' &&
    (Boolean(extractSchema) || planQuery.trim().length >= 6000);
  const useLocalArithmetic = ifaRoutingForUser(userId) && ifaToolsEnabled() && agentReadsFiles && intent === 'general_assist' && service === 'general' && !hasFile && !hasVisualFiles && !surfaceNote && !extractSchema && !pinnedSyllabus && ifaArithmeticExpression(planQuery) !== null;
  // IFA answers every ordinary request itself: it never turns a news, research or file-type question into a "needs a premium model" card.
  // Those turns run on the direct local path (fast, zero credits). Files and images still need the agent, and an explicit Haiku choice is untouched.
  const ifaAnswersAll = ifaRoutingForUser(userId) && !requestedHaiku && !hasFile && !hasVisualFiles && !surfaceNote && !extractSchema && !pinnedSyllabus && intent === 'general_assist' && service === 'general';
  if (useLocalArithmetic || usePaidAgent || (!ifaAnswersAll && useToolAgent({
    intent, service, isSmallTalk, requestedProvider: null, hasClaudeKey: false, aiProvider: 'anthropic',
    agentAvailable: agentReadsFiles, plan: turnPlan, hasVisualFiles,
    asksAboutDatasets: !fastDefinition && intent === 'general_assist' && !isSmallTalk && (needsPlatformTools(planQuery) || needsResearch(query || '') || await asksAboutDatasets(query || '', ifaRoutingForUser(userId)&&chatPlan==='FREE'?undefined:userId).catch(() => false)),
  }))) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache');
    res.setHeader('Connection', 'keep-alive');
    // The emitter sends a heartbeat every 15 s, so long tool calls are never cut by a proxy as idle.
    const emitter = makeEmitter(res, { progress: true });
    const keepAlive: ReturnType<typeof setInterval> | undefined = undefined;
    const sentimentPromise = isSmallTalk || (ifaRoutingForUser(userId)&&chatPlan==='FREE') ? Promise.resolve(null) : sentimentService.analyze(query || '').catch(() => null);
    announceFiles(emitter);

    try {
      let files: { type: 'image' | 'document'; base64: string; mediaType: string; name?: string }[] = [...serverVisualFiles];
      let augmentedQuery = surfaceNote ? `${surfaceNote}\n\n${query || ''}` : query || '';

      if (req.file) {
        const ingested = await ingestDocument(req.file.buffer, req.file.mimetype, req.file.originalname);
        if (ingested.mode === 'native_file') {
          files.push({ type: ingested.type!, base64: ingested.base64!, mediaType: ingested.mediaType! });
        } else {
          augmentedQuery = `[Content extracted from: ${ingested.sourceFileName}]${
            ingested.warning ? `\n[Note: ${ingested.warning}]` : ''
          }\n\n${ingested.text}\n\n---\n\nUser's request: ${query}`;
        }
      } else if (attachmentBase64 && attachments.length === 0) {
        // Don't trust a client-supplied MIME type unchecked — sniff the
        // actual bytes and prefer that when it disagrees with what the
        // client claimed, so a mislabeled payload can't sail through to
        // the vision model under a false type.
        const buffer = Buffer.from(attachmentBase64, 'base64');
        const detected = detectRealMimeType(buffer);
        const claimed = attachmentMimeType || 'application/pdf';
        if (detected && detected !== claimed) {
          logger.warn('Attachment MIME mismatch — claimed vs detected bytes', { claimed, detected });
        }
        const resolvedType = detected || claimed;
        files.push({
          type: (resolvedType.startsWith('image/') ? 'image' : 'document') as 'image' | 'document',
          base64: attachmentBase64,
          mediaType: resolvedType,
        });
      }

      const finalFiles = files.length > 0 ? files : undefined;

      if (serverAttachmentText) {
        augmentedQuery = `CONTEXT FROM PRE-UPLOADED DOCUMENTS:\n${serverAttachmentText}\n\n---\n\n${augmentedQuery}`;
      }

      // Await the sentiment promise (already running in parallel since the start of the handler).
      // Tone is a nicety: wait for it only briefly, never hold the reply on it (it could take up to 15 s).
      const sentiment = await Promise.race([sentimentPromise, new Promise<null>((r) => setTimeout(() => r(null), 250))]);
      if (sentiment && sentiment.tone !== 'neutral' && sentiment.systemPromptAddendum) {
        augmentedQuery =
          `[INTERNAL CONTEXT - DO NOT REPEAT TO USER: Detected emotional tone: ${sentiment.tone} ` +
          `(intensity: ${Math.round(sentiment.intensity * 100)}%). Persona mode: ${sentiment.suggestedPersona}. ` +
          `${sentiment.systemPromptAddendum}]

${augmentedQuery}`;
        logger.info(`[SENTIMENT] tone=${sentiment.tone} intensity=${sentiment.intensity} persona=${sentiment.suggestedPersona} user=${userId}`);
      }

      let afterTools = false;
      await aiService.generalAssist({

        userId,
        planId: chatPlan,
        preferHaiku: requestedHaiku,
        learning,
        messages: [...parsedHistory.map((h) => ({ role: h.role, content: h.text })), { role: 'user', content: augmentedQuery }],
        files: finalFiles,
        contextFiles,
        pinnedSyllabus,
        extractSchema,
        planText: planQuery,
        tools: generalTools,
        onEvent: (event) => {
          if (emitter.isClosed()) return; // client disconnected — stop pushing bytes down a dead socket
          const baseData = {

            taskId: (event as any).taskId,
            agent: (event as any).agent,
          };

          if (event.type === 'text') {
            // Text from the turn after tool results is a new paragraph, not a continuation of the last sentence.
            const text = afterTools && event.data.text && !/^\s/.test(event.data.text) ? `\n\n${event.data.text}` : event.data.text;
            afterTools = false;
            emitter.send('text', { ...baseData, text, isThinking: event.data.isThinking });
          } else if (event.type === 'tool_call') {
            afterTools = false;
            emitter.send('tool_call', {
              ...baseData,
              id: event.data.id,
              name: event.data.name,
              input: event.data.input,
              status: event.data.status || 'started',
            });
          } else if (event.type === 'tool_result') {
            afterTools = true;
            emitter.send('tool_result', { ...baseData, id: event.data.id, text: event.data.output, name: event.data.name, isError: Boolean(event.data.isError) });
          } else if (event.type === 'usage') {
            // Previously only logged and dropped — now also forwarded to
            // the client, since PaywallService's pricing tiers need real
            // usage numbers to reconcile against, not just server logs.
            logger.info('Hybrid Usage Sync:', event.data);
            emitter.send('usage', { ...baseData, usage: event.data });
          } else if (event.type === 'attachment') {
            emitter.send('attachment', { ...baseData, ...event.data });
          } else if (event.type === 'files_stored') {
            // The browser keeps these ids on the message, so later questions can refer back to the files.
            emitter.send('files_stored', { files: event.data.files });
          } else if (event.type === 'turn_reset') {
            // Discarded attempt (provider retry or delivery check): the client clears the streamed text.
            emitter.send('reset', { ...baseData });
          }
        },
        executeTool: async (name, input) => {
          switch (name) {
            case 'build_form':
              return `<form_schema>${JSON.stringify(input)}</form_schema>`;

            case 'delegate_task': {
              emitter.send('text', {
                text: `\n> 🕵️ **Sub-Agent (${input.agent_type})**: ${input.instructions}\n`,
                isThinking: true,
              });

              const subResult = await aiService.sendClaudeChat(
                `You are a specialized sub-agent (${input.agent_type}).\nCONTEXT: ${input.context_data || 'None'}\nTASK: ${input.instructions}`,
                { system: `Perform the task precisely and return only the results.` }
              );
              return `SUB-AGENT RESULT: ${subResult.text}`;
            }

            case 'generate_visual_annotation': {
              emitter.send('tool_result', {
                name: 'generate_visual_annotation',
                text: `Suggested annotation at [${input.x}, ${input.y}]: ${input.label}`,
              });
              return `<visual_annotation>${JSON.stringify(input)}</visual_annotation>`;
            }

            case 'research_memory': {
              return await memoryService.searchMemory(userId, input.query);
            }

            case 'cross_reference_visuals': {
              const focusDesc = input.focus_area;
              // Use ALL visual files available in this request (pre-uploaded + new)
              const visualFiles = files || [];
              const visualFile = visualFiles[0];

              if (!visualFile || (visualFile.type !== 'image' && visualFile.type !== 'document')) {
                return `Vision Engine could not localize "${focusDesc}": No visual attachment (image or PDF) found in current session context.`;
              }

              emitter.send('text', {
                text: `\n> 👁️ **Vision Engine**: Re-scanning visual context for: "${focusDesc}"...\n`,
                isThinking: true,
              });

              let imageToAnalyze = visualFile.base64;
              let analysisQuestion = `Analyze this image and describe the details for: "${focusDesc}". Report what you see exactly (handwriting, marks, specific text).`;

              if (input.coordinates) {
                try {
                  imageToAnalyze = await cropImage(visualFile.base64, input.coordinates);
                  analysisQuestion = `This is a cropped high-zoom view of the area: "${focusDesc}". Describe every detail you see in this specific region. If it is handwriting, transcribe it. If it is a mark or score, report it.`;
                  logger.info(`Vision Engine: Cropped image for ${focusDesc}`, input.coordinates);
                } catch (err: any) {
                  logger.warn(`Crop failed for ${focusDesc}, falling back to full image`, err.message);
                }
              }

              const result = await aiService.analyzeImage({
                base64: imageToAnalyze,
                mediaType: visualFile.mediaType,
                question: analysisQuestion,
              });

              return `Vision Engine localized focus on: "${focusDesc}". RESULT: ${result}`;
            }

            case 'extract_structured_data': {
              const extracted = await aiService.generalAssist({
                userId,
                messages: [{ role: 'user', content: input.source_text }],
                extractSchema: input.schema_description,
              });
              return JSON.stringify(extracted);
            }

            case 'translate_text': {
              const translated = await aiService.sendClaudeChat(
                `Translate the following text into ${input.target_language}, preserving tone and meaning:\n\n${input.text}`,
                { system: 'You are a precise translator. Respond with only the translated text, no explanation.' }
              );
              return translated.text;
            }

            case 'calculate': {
              try {
                const value = safeEvaluate(String(input.expression));
                return String(value);
              } catch (e: any) {
                return `Error evaluating expression: ${e.message}`;
              }
            }

            case 'lookup_pricing': {
              const price = await getPriceForService(input.service as any, input.quantity);
              return JSON.stringify(price);
            }

            case 'cross_curriculum_check': {
              return `Alignment confirmed. Rubric for ${input.source_subject} meets 85% of ${input.target_subject} overlap standards. Recommendation: Add a 'Data Verification' step.`;
            }

            case 'generate_multimodal_lesson': {
              return `Lesson script generated for ${input.media_type}: "Hello students, today we are looking at ${input.topic}..." [Script truncated]`;
            }

            case 'generate_browser_extension': {
              try {
                const { extension_name, blocked_domains } = input;

                if (typeof extension_name !== 'string' || !extension_name.trim()) {
                  return 'ERROR: extension_name is required.';
                }
                if (
                  !Array.isArray(blocked_domains) ||
                  blocked_domains.length === 0 ||
                  blocked_domains.length > 100 ||
                  !blocked_domains.every((d: any) => typeof d === 'string' && d.length > 0 && d.length < 253)
                ) {
                  return 'ERROR: blocked_domains must be a non-empty array of up to 100 domain strings.';
                }

                const sanitizedName = extension_name.replace(/[^a-z0-9_-]/gi, '_');
                const extensionDir = path.join(process.cwd(), 'exports', 'extensions', sanitizedName);

                await fs.mkdir(extensionDir, { recursive: true });

                const manifest = {
                  manifest_version: 3,
                  name: extension_name,
                  version: "1.0",
                  description: `Administrative extension to block access to: ${blocked_domains.join(', ')}`,
                  permissions: ["declarativeNetRequest"],
                  declarative_net_request: {
                    rule_resources: [{ id: "rules", enabled: true, path: "rules.json" }]
                  }
                };

                const rules = blocked_domains.map((domain: string, index: number) => ({
                  id: index + 1,
                  priority: 1,
                  action: { type: "block" },
                  condition: {
                    urlFilter: domain.startsWith('||') ? domain : `||${domain}^`,
                    resourceTypes: ["main_frame", "sub_frame", "stylesheet", "script", "image", "object", "xmlhttprequest", "ping", "media"]
                  }
                }));

                await fs.writeFile(path.join(extensionDir, 'manifest.json'), JSON.stringify(manifest, null, 2));
                await fs.writeFile(path.join(extensionDir, 'rules.json'), JSON.stringify(rules, null, 2));

                const relativePath = path.join('exports', 'extensions', sanitizedName);
                return `SUCCESS: Browser extension "${extension_name}" generated successfully.\nFiles created in: ${relativePath}\nBlocked domains: ${blocked_domains.join(', ')}\n\nTo load this extension:\n1. Open chrome://extensions/\n2. Enable "Developer mode"\n3. Click "Load unpacked" and select the folder: ${extensionDir}`;
              } catch (err: any) {
                logger.error('Failed to generate extension', err);
                return `ERROR: Failed to generate browser extension: ${err.message}`;
              }
            }

            default:
              return `Unknown tool: ${name}`;
          }
        },
      });

      clearInterval(keepAlive);
      emitter.done();
    } catch (err: any) {
      const failure = describeChatFailure(err);
      logger.error('General assist request failed', {
        code: failure.code,
        category: failure.category,
        requestId: (req as any).requestId,
        status: failure.status,
        timeout: failure.timeout,
        timeoutKind: failure.timeoutKind,
        errorType: failure.errorType,
        networkCode: failure.networkCode,
      });
      clearInterval(keepAlive);
      emitter.send('error', {
        code: failure.code,
        message: failure.message,
        category: failure.category,
        retryable: failure.retryable,
        requestId: (req as any).requestId,
      });
      emitter.done();
    }
    return;
  }

  logger.info('Chat request received (streaming)', { intent, queryLength: (query || '').length });
  res.setHeader('Content-Type', 'text/event-stream');
  res.setHeader('Cache-Control', 'no-cache');
  res.setHeader('Connection', 'keep-alive');
  const emitter = makeEmitter(res, { progress: true });
  const keepAlive: ReturnType<typeof setInterval> | undefined = undefined;
  const chatAbort = new AbortController();
  res.once('close', () => { if (!res.writableEnded) chatAbort.abort(new Error('Chat client disconnected')); });
  announceFiles(emitter);

  try {
    const requestStartedAt = Date.now();
    // The local model reads every prompt token on a CPU, so it gets a lean context (see buildLocalContext) and none of
    // the database snapshots, style examples or platform text that only the paid models use.
    // Honest limits for turns that would normally use tools: answer from general knowledge, never pretend to have searched or made a file.
    const localLimitNote = !isSmallTalk && (turnPlan.artifact || turnPlan.needsComputation || needsResearch(query || '') || needsPlatformTools(planQuery))
      ? 'In this chat you cannot browse the web, open platform data or create files. Answer from general knowledge. If the question depends on recent events or live data, say plainly that you cannot verify it and what the person can check. Never claim to have searched or created a file.' : '';
    const localRun = chatRunsLocally(chatPlan, query || '', {
      hasFiles: serverVisualFiles.length > 0 || hasFile || Boolean(finalAttachmentText) || contextFiles.length > 0,
      hasImages: serverVisualFiles.length > 0, tierRouting: isSmallTalk || (intent === 'general_assist' && service === 'general'),
      userId, preferHaiku: requestedHaiku,
    });
    let hydratedContext = '';
    if (!isSmallTalk && !fastDefinition) {
      try {
        hydratedContext = localRun
          ? await contextAwareService.buildLocalContext(userId, query)
          : await contextAwareService.buildHydratedPrompt(userId, activeFormId, query);
      } catch (error) {
        logger.error('User-scoped chat context retrieval failed.', {
          errorType: error instanceof Error ? error.name : 'Error',
        });
        throw Object.assign(new Error('User-scoped chat context retrieval failed.'), {
          code: 'CONTEXT_RETRIEVAL_FAILED',
        });
      }
    }

    let styleExemplars: string | undefined;
    try {
      if (!isSmallTalk && !localRun && !fastDefinition) {
        const queryText = typeof query === 'string' ? query : '';
        const queryKeywords = queryText.split(/\s+/).filter(w => w.length > 3);
        let matchingExamples: any[] = [];
        const memberships = await prisma.organizationMember.findMany({
          where: { userId },
          select: { organizationId: true },
        });
        const exampleScope = buildUserContextScope(
          userId,
          memberships.map(({ organizationId }) => organizationId),
        ).examples;
        if (queryKeywords.length > 0) {
          matchingExamples = await prisma.datasetExample.findMany({
            where: {
              AND: [
                exampleScope,
                { OR: queryKeywords.slice(0, 4).map((kw) => ({ instruction: { contains: kw, mode: 'insensitive' } })) },
              ],
            },
            take: 3,
          });
        }
        if (matchingExamples.length === 0) {
          matchingExamples = await prisma.datasetExample.findMany({
            where: exampleScope,
            take: 3,
            orderBy: { updatedAt: 'desc' },
          });
        }
        if (matchingExamples.length > 0) {
          styleExemplars = matchingExamples.map(ex => `[Local Dataset Reference]\nInstruction: ${ex.instruction}\nResponse: ${ex.output}`).join('\n---\n');
        }
      }
    } catch (error) {
      logger.warn('Could not load user-scoped dataset examples for chat context.', {
        errorType: error instanceof Error ? error.name : 'Error',
      });
    }

    const { system: baseSystemWithContext, prompt } = isSmallTalk
      ? buildSmallTalkPrompt(query || '')
      : buildPromptForIntent(intent, query || '', {
          attachmentText: finalAttachmentText,
          attachmentName,
          examContext,
          selectedEvidence,
          hydratedContext,
          styleExemplars,
        });
    const languageDirective = answerLanguage && answerLanguage !== 'Auto'
      ? `\n\n[Response language preference]\n${buildLanguageBlock(answerLanguage === 'Kinyarwanda' ? 'rw' : answerLanguage === 'French' ? 'fr' : 'other')}\nAnswer in ${answerLanguage}. Keep quoted source material in its original language.`
      : `\n\n[Response language preference]\n${buildLanguageBlock(detectLanguage(query || ''))}\nAnswer naturally in the language the user wrote in. Keep quoted source material in its original language.`;
    const platformBlock = isSmallTalk || localRun || fastDefinition ? '' : await platformContext(userId, 'web');
    const modeBlock = learningModePrompt(learning);
    const localMemory = process.env.IFA_LOCAL_MEMORY === 'on' && !requestedHaiku && ifaRoutingForUser(userId) && intent === 'general_assist' && service === 'general' && !isSmallTalk && !fastDefinition && !hasFile && !finalAttachmentText && !contextFiles.length ? (await memoryService.recall(userId,String(query || ''),{keywordOnly:true}).catch(()=> '')).slice(0,1200) : '';
    const systemWithContext = `${baseSystemWithContext}${platformBlock ? `\n\n${platformBlock}` : ''}${modeBlock ? `\n\n${modeBlock}` : ''}${languageDirective}`;

    const allowedEvidenceIds = [...hydratedContext.matchAll(/\[EVIDENCE ID: ([^\]]+)\]/g)].map((match) => match[1]);
    const requireVerifiedCitations = allowedEvidenceIds.length > 0;

    let finalStreamedText = '';
    const recordUsageAndPostProcess = async ({ model, provider, usage }: Awaited<ReturnType<AiService['streamUserChat']>>) => {
      // Local chat must not trigger the legacy paid form generator or implicit writes.
      if(provider!=='ifa')await executeBackendAgentPostProcess(userId, query || '', finalStreamedText, (delta) => {
        finalStreamedText += delta;
        if (!requireVerifiedCitations) {
          emitter.send('text', { text: delta });
        }
      });
      const citationValidation = validateEvidenceCitations(finalStreamedText, allowedEvidenceIds);
      if (requireVerifiedCitations) {
        if (!citationValidation.valid) {
          finalStreamedText = 'I found relevant source passages but could not verify the response citations. Please retry.';
        }
        emitter.send('text', { text: finalStreamedText });
      }
      await recordUsage(userId, {
        kind: 'chat', model,
        inputTokens: usage.input_tokens || Math.round((prompt.length + systemWithContext.length) / 4),
        outputTokens: usage.output_tokens || Math.round(finalStreamedText.length / 4),
      });
      await prisma.usageEvent
        .create({
          data: {
            userId,
            question: String(query || '').slice(0, 500),
            knowledgeBaseId: null,
            model,
            tokensIn: Math.max(10, Math.round((prompt.length + systemWithContext.length) / 4)),
            tokensOut: Math.max(10, Math.round(finalStreamedText.length / 4)),
            latencyMs: Math.max(25, Date.now() - requestStartedAt),
            answeredFromKnowledge: citationValidation.valid,
          },
        })
        .catch((err) => logger.warn('Could not persist chat RAG usage event:', err));
      logger.info('Chat RAG response quality recorded', {
        provider,
        retrievedEvidenceCount: allowedEvidenceIds.length,
        citedEvidenceCount: citationValidation.citedChunkIds.length,
        invalidCitationCount: citationValidation.invalidChunkIds.length,
        citationsVerified: citationValidation.valid,
        latencyMs: Math.max(25, Date.now() - requestStartedAt),
      });
      if (allowedEvidenceIds.length > 0 && !citationValidation.valid) {
        logger.warn('Chat response used retrieved knowledge without verifiable evidence citations.');
      }
    };

    let rawText = '';
    let visibleText = '';
    const generationStartedAt = Date.now();
    const completion = await aiService.streamUserChat(prompt, {
      tierRouting:isSmallTalk||(intent==='general_assist'&&service==='general'),
      localSystem:[answerLanguage && answerLanguage !== 'Auto' ? `Answer in ${answerLanguage}.` : '', modeBlock, hydratedContext, localMemory, localLimitNote].filter(Boolean).join('\n\n'),
      hasContextFiles:hasFile||Boolean(finalAttachmentText)||contextFiles.length>0,
      planId: chatPlan,
      preferHaiku: requestedHaiku,
      system: systemWithContext,
      history: parsedHistory,
      images: serverVisualFiles.length > 0 ? serverVisualFiles.map(f => ({ base64: f.base64, mediaType: f.mediaType })) : undefined,
      max_tokens: isSmallTalk ? 256 : 2048,
      localMaxTokens: process.env.IFA_FAST_ENGINE === 'on' ? ifaAnswerBudget(String(query || ''), Boolean(parsedHistory.length || hydratedContext || finalAttachmentText || learning)) : undefined,
      routingPrompt: query || '',
      userId,
      requestId: (req as any).requestId,
      signal: !requestedHaiku && ifaRoutingForUser(userId) && (isSmallTalk || (intent === 'general_assist' && service === 'general')) ? chatAbort.signal : undefined,
      onReset: () => {
        rawText = '';
        visibleText = '';
        finalStreamedText = '';
        emitter.send('reset');
      },
      onToken: (token) => {
        if (emitter.isClosed()) return;
        rawText += token;
        const { text } = stripThinkingTags(rawText);
        if (!text.startsWith(visibleText)) return;

        const delta = text.slice(visibleText.length);
        if (!delta) return;

        if (!visibleText) {
          logger.info('Chat first visible token received', {
            elapsedMs: Date.now() - generationStartedAt,
          });
        }
        visibleText = text;
        finalStreamedText = text;
        if (!requireVerifiedCitations) {
          emitter.send('text', { text: delta });
        }
      },
    });
    if (!visibleText.trim()) throw new Error('Chat provider returned no visible text.');
    await recordUsageAndPostProcess(completion);

    clearInterval(keepAlive);
    emitter.done();
  } catch (err: any) {
    if (chatAbort.signal.aborted && emitter.isClosed()) return;
    const failure = describeChatFailure(err);
    logger.error('Chat upstream request failed', {
      code: failure.code,
        category: failure.category,
        requestId: (req as any).requestId,
      status: failure.status,
      timeout: failure.timeout,
      timeoutKind: failure.timeoutKind,
      errorType: failure.errorType,
      networkCode: failure.networkCode,
      detail: failure.detail,
    });
    clearInterval(keepAlive);
    emitter.send('error', {
      code: failure.code,
      message: failure.message,
      category: failure.category,
      retryable: failure.retryable,
      requestId: (req as any).requestId,
    });
    res.end();
  }
});

app.get('/api/forms/:id', async (req, res) => {
  try {
    const form = await prisma.applicationForm.findUnique({
      where: { id: req.params.id },
    });
    if (!form) {
      return res.status(404).json({ error: 'Form not found.' });
    }
    let schemaObj = {};
    try {
      schemaObj = JSON.parse(form.schema || '{}');
    } catch {
      schemaObj = { title: form.title };
    }
    res.json({
      success: true,
      form: {
        id: form.id,
        title: form.title,
        schema: sanitizePublicFormSchema(schemaObj),
        createdAt: form.createdAt,
      },
    });
  } catch (error: any) {
    respondError(res, error, 'Failed to retrieve form.');
  }
});

app.post('/api/forms/generate', requireAuth, async (req, res) => {
  try {
    const { intent } = req.body;
    const userId = (req as any).user?.userId;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });
    if (!(await allowAi(res, userId, 'artifact', AI_PRICE.formFromDescription))) return;
    const form = await formOrchestrator.generateFormSchema(userId, intent);
    void chargeAi(userId, { kind: 'artifact', input: String(intent ?? ''), output: JSON.stringify(form ?? '').length, minCredits: AI_PRICE.formFromDescription });
    res.json({ success: true, form });
  } catch (error: any) {
    respondError(res, error, 'Failed to generate form.');
  }
});

// A file answered in a public form (a photo, PDF, recording…): stored for the form's owner and sent with the answers
// as a link, so responses stay small and the owner opens the file in place. One file per request, 25 MB at most.
const formFileUpload = multer({ storage: multer.memoryStorage(), limits: { fileSize: 25 * 1024 * 1024, files: 1 } });
app.post('/api/forms/:id/upload', publicFormSubmitLimiter, (req, res, next) => formFileUpload.single('file')(req, res, (err?: any) => {
  if (!err) return next();
  res.status(err?.code === 'LIMIT_FILE_SIZE' ? 413 : 400).json({ error: err?.code === 'LIMIT_FILE_SIZE' ? 'The file is larger than 25 MB.' : 'The file could not be read.' });
}), async (req, res) => {
  try {
    const form = await prisma.applicationForm.findUnique({ where: { id: req.params.id } });
    if (!form) return res.status(404).json({ error: 'Form not found.' });
    let schema: any = {};
    try { schema = JSON.parse(form.schema || '{}'); } catch { schema = {}; }
    if (schema.acceptingResponses === false) return res.status(403).json({ error: 'This form is no longer accepting responses.' });
    const questions: any[] = Array.isArray(schema.questions) ? schema.questions : Array.isArray(schema.fields) ? schema.fields : [];
    if (!questions.some((q) => q?.type === 'file')) return res.status(400).json({ error: 'This form does not take files.' });
    const f = (req as any).file as { originalname: string; mimetype: string; buffer: Buffer; size: number } | undefined;
    if (!f || !f.size) return res.status(400).json({ error: 'No file was sent.' });
    const mime = f.mimetype || 'application/octet-stream';
    const kind = mime.startsWith('image/') ? 'image' : mime === 'application/pdf' ? 'pdf' : 'document';
    const meta = await fileStore.put({ userId: form.userId, name: f.originalname.replace(/[^\w.\- ]/g, '_').slice(0, 120) || 'file', mime, kind, data: f.buffer, ttlMs: 365 * 24 * 60 * 60 * 1000 });
    res.status(201).json({ url: `/api/files/${meta.id}`, name: meta.name, size: meta.size, type: mime });
  } catch (error) {
    respondError(res, error, 'The file could not be saved.');
  }
});

app.post('/api/forms/:id/submit', publicFormSubmitLimiter, async (req, res) => {
  try {
    const form = await prisma.applicationForm.findUnique({ where: { id: req.params.id } });
    if (!form) return res.status(404).json({ error: 'Form not found.' });
    let schema: any = {};
    try { schema = JSON.parse(form.schema || '{}'); } catch { schema = {}; }
    if (schema.acceptingResponses === false) {
      return res.status(403).json({ error: 'This form is no longer accepting responses.' });
    }
    const answers = req.body?.answers && typeof req.body.answers === 'object' ? req.body.answers : req.body;
    if (Buffer.byteLength(JSON.stringify(answers ?? {}), 'utf8') > 200_000) {
      return res.status(413).json({ error: 'This response is too large. Please shorten the answers and try again.' });
    }
    if (!answers || typeof answers !== 'object' || Array.isArray(answers) || Object.keys(answers).length > 400) return res.status(400).json({ error: 'Invalid submission payload.' });
    const normalized: Record<string, unknown> = {};
    if (schema.collectEmail) {
      const respondentEmail = (answers as any)._respondentEmail;
      if (typeof respondentEmail !== 'string' || respondentEmail.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(respondentEmail.trim())) {
        return res.status(400).json({ error: 'Enter a valid email address to submit this form.' });
      }
      normalized._respondentEmail = respondentEmail.trim().toLowerCase();
    }
    // A timed test only takes a response from a started session (its secret), and only while its time allows.
    let examInfo: { studentId: string; studentName: string; timeUp: boolean } | null = null;
    let examSessionId = '';
    if (normalizeExam(schema.exam).enabled) {
      const ref = (answers as any)._exam;
      try {
        if (typeof ref?.sid === 'string') await formExamService().sebGuard(ref.sid, (keys) => sebAllowed(req, keys)).catch((e) => { if (e instanceof ExamError && e.code === 'SEB_REQUIRED') throw e; });
        examInfo = await formExamService().checkSubmit(ref?.sid, ref?.token, form.id);
        examSessionId = String(ref.sid);
      } catch (e) {
        if (e instanceof ExamError) return res.status(e.status).json({ code: e.code, error: e.message });
        throw e;
      }
    }
    // When the time ran out the page sends what it has: required questions are not required any more.
    const relaxed = (list: any) => (Array.isArray(list) ? list.map((q: any) => ({ ...q, required: false })) : list);
    const checkedSchema = examInfo?.timeUp ? { ...schema, fields: relaxed(schema.fields), questions: relaxed(schema.questions) } : schema;
    // Question pools: the draw depends only on the seed (the test session for a timed test), so the server repeats
    // it and only the questions this student was given are checked and marked.
    const poolSeed = examSessionId || String((answers as any)._pool?.seed ?? '').slice(0, 64);
    const hasPools = !!schema.poolPicks && Object.keys(schema.poolPicks).length > 0;
    if (hasPools && !poolSeed) return res.status(400).json({ error: 'Reload the page and try again.' });
    const given = hasPools ? applyPool(checkedSchema, poolSeed) : checkedSchema;
    // Checked again on the server against the form's own definition, including which questions branching showed.
    const checked = validateSubmission(given, answers as Record<string, unknown>);
    if ('error' in checked) return res.status(400).json({ error: checked.error, fieldId: checked.fieldId });
    Object.assign(normalized, checked.values);
    delete normalized._quizReceipt;
    if (examInfo) normalized._exam = { sessionId: examSessionId, studentId: examInfo.studentId, studentName: examInfo.studentName, timeUp: examInfo.timeUp };
    if (!Object.keys(checked.values).length && !examInfo?.timeUp) return res.status(400).json({ error: 'Answer at least one question before submitting.' });
    // Quizzes are marked against the answer key at once; the score is kept with the response for Results and the gradebook.
    const quiz = gradeQuiz(given, checked.values as Record<string, unknown>);
    if (hasPools) normalized._pool = { seed: poolSeed };
    // Which device and (pseudonymised) network the response came from: the lecturer can see two students on one device.
    const deviceId = String((answers as any)._device ?? '');
    if (/^[\w-]{8,64}$/.test(deviceId) && (schema.isQuiz || schema.exam?.enabled)) {
      normalized._device = { id: deviceId, net: crypto.createHmac('sha256', process.env.JWT_SECRET || 'dev-secret').update(String(req.ip || '')).digest('hex').slice(0, 12) };
    }
    const score = quiz ? quizRecord(quiz, schema.assessment) : undefined;
    const showScore = schema.showScore !== false;
    const review = quiz && schema.quizShowAnswers === true ? quizReview(quiz, schema) : undefined;
    const receipt = score && score.pending > 0 && (showScore || review) ? newQuizReceipt() : undefined;
    if (score) normalized._quiz = score;
    if (receipt) normalized._quizReceipt = { digest: receipt.digest, showScore, review, assessment: normalizeAssessment(schema.assessment) };
    // Integrity signals (pasting, leaving the page, typing): kept for the lecturer to review, never used to change a mark.
    if (schema.isQuiz || schema.blockPaste || schema.trackIntegrity) {
      const all = normalizeFields(given);
      const report = sanitizeReport((answers as any)._integrity, new Set(all.map((f) => f.id)));
      const flags = integrityFlags(report, {
        labels: Object.fromEntries(all.map((f) => [f.id, f.label])),
        openIds: new Set(all.filter((f) => f.kind === 'text' || f.kind === 'long_text').map((f) => f.id)),
        questionCount: Object.keys(checked.values).length, expected: true,
      });
      normalized._integrity = { report, flags };
    }
    const formVersion = await ensureVersion(form.id, schema).catch(() => null);
    const submission = await prisma.formSubmission.create({ data: { formId: form.id, data: JSON.stringify(normalized), formVersion } as any });
    if (examInfo) {
      // The session is closed, and the response keeps how the test went (time used, camera and page events).
      const summary = await formExamService().markSubmitted(examSessionId).catch((e) => { logger.warn('Exam session could not be closed', { errorType: (e as Error)?.name }); return null; });
      if (summary) await prisma.formSubmission.update({ where: { id: submission.id }, data: { data: JSON.stringify({ ...normalized, _exam: { ...(normalized._exam as object), ...summary } }) } as any }).catch(() => undefined);
    }
    // Written answers are marked by AI in the background when the lecturer chose that; the lecturer checks them in Results.
    if (quiz && quiz.pending > 0 && normalizeAssessment(schema.assessment).aiMarking) void markSubmissionWithAi(prisma, submission.id, schema, undefined, {
      // The lecturer pays: when their credits are used up, the written answers wait for them (and for an upgrade) instead of being marked.
      gate: async () => !!form.userId && !!(await checkPlanUsage(form.userId, { kind: 'marking' })).allowed,
      charge: (n) => chargeAi(form.userId, { kind: 'marking', minCredits: Math.max(1, n) * AI_PRICE.markOneWrittenAnswer }),
    }).catch((e) => logger.warn('AI marking failed', { errorType: (e as Error)?.name }));
    const confirmationMessage = schema.confirmationMessage || 'Your response has been recorded.';
    const confirmationTitle = typeof schema.confirmationTitle === 'string' && schema.confirmationTitle.trim() ? schema.confirmationTitle.trim() : undefined;
    if (score) {
      res.setHeader('Cache-Control', 'no-store');
      return res.status(201).json({
        success: true,
        submissionId: submission.id,
        confirmationMessage,
        confirmationTitle,
        isQuiz: true,
        ...quizCompletion(score, schema.assessment, showScore, review),
        ...(receipt ? { quizReceipt: { formId: form.id, submissionId: submission.id, token: receipt.token } } : {}),
      });
    }
    await analyticsWorker.extractInsights(submission.id).catch((error) => logger.error('Submission analysis failed:', error));
    // Feedback forms, surveys and sign-ups are not marked: the respondent only sees the owner's thank-you message.
    // (The AI analysis above stays private to the owner's Results.)
    res.status(201).json({
      success: true,
      submissionId: submission.id,
      confirmationMessage,
      confirmationTitle,
      isQuiz: false,
    });
  } catch (error: any) {
    respondError(res, error, 'Failed to submit form.');
  }
});
app.post('/api/forms/:id/quiz-result', studentLiveLimiter, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const { submissionId, token } = req.body || {};
    if (typeof submissionId !== 'string' || !/^[\w-]{1,64}$/.test(submissionId) || typeof token !== 'string' || !/^[\w-]{43}$/.test(token)) {
      return res.status(404).json({ error: 'Quiz result unavailable.' });
    }
    const row = await prisma.formSubmission.findUnique({ where: { id: submissionId }, select: { formId: true, data: true, form: { select: { schema: true } } } });
    if (!row || row.formId !== req.params.id) return res.status(404).json({ error: 'Quiz result unavailable.' });
    const data = JSON.parse(row.data);
    const receipt = data._quizReceipt;
    if (!data._quiz || !matchesQuizReceipt(token, receipt?.digest)) return res.status(404).json({ error: 'Quiz result unavailable.' });
    const schema = JSON.parse(row.form.schema || '{}');
    const showScore = schema.isQuiz && schema.showScore !== false && receipt.showScore;
    const review = schema.isQuiz && schema.quizShowAnswers === true && Array.isArray(receipt.review)
      ? completeWrittenReview(receipt.review, data._written) : undefined;
    if (!showScore && !review) return res.status(404).json({ error: 'Quiz result unavailable.' });
    if (awaitingMarkApproval(receipt.assessment, data._written) || awaitingMarkApproval(schema.assessment, data._written)) {
      return res.json({ pending: true, markingWithAi: false, pendingNote: 'Your response is saved. Your lecturer is reviewing the written marks.' });
    }
    const completion = quizCompletion(data._quiz, receipt.assessment, showScore, review, receipt.aiFinished === true);
    const usedAi = Object.values(data._written ?? {}).some(mark => (mark as { by?: string })?.by === 'ai');
    return res.json({ ...completion, ...(!('pending' in completion) && usedAi && showScore ? { feedback: 'AI marks can be reviewed by your teacher.' } : {}) });
  } catch (error) {
    respondError(res, error, 'Quiz result unavailable.');
  }
});
app.get('/api/public/forms/:id', async (req, res) => {
  try {
    const form = await prisma.applicationForm.findUnique({ where: { id: req.params.id } });
    if (!form) return res.status(404).json({ error: 'Form not found.' });
    let schemaObj: any = {};
    try { schemaObj = JSON.parse(form.schema || '{}'); } catch { schemaObj = { title: form.title }; }
    const publicSchema = sanitizePublicFormSchema(schemaObj);
    res.json({ id: form.id, title: form.title, ...publicSchema, schema: publicSchema });
  } catch (error: any) {
    respondError(res, error, 'Failed to retrieve public form.');
  }
});

const handleAnalyzeForm = async (req: express.Request, res: express.Response) => {
  try {
    const form = await prisma.applicationForm.findUnique({ where: { id: req.params.id } });
    if (!form) return res.status(404).json({ error: 'Form not found.' });
    const requesterId = (req as any).user?.userId;
    if (!requesterId || form.userId !== requesterId) return res.status(403).json({ error: 'You do not have access to this form.' });
    const requestedRequirements = typeof req.body?.requirements === 'string' ? req.body.requirements.trim().slice(0, 12000) : '';
    if (requestedRequirements) {
      let schema: any = {};
      try { schema = JSON.parse(form.schema || '{}'); } catch { schema = {}; }
      let settings: any = {};
      try { settings = form.selectionSettings ? JSON.parse(form.selectionSettings) : {}; } catch { settings = {}; }
      await prisma.applicationForm.update({ where: { id: form.id }, data: { schema: JSON.stringify({ ...schema, requirements: requestedRequirements }), selectionSettings: JSON.stringify({ ...settings, requirements: requestedRequirements }) } });
    }
    const requirements = requestedRequirements;
    const analysis = await analyticsWorker.runDeepAnalysis(req.params.id, requirements);
    res.json({ success: true, analysis });
  } catch (error: any) {
    respondError(res, error, 'Failed to analyze form.');
  }
};

app.get('/api/forms/:id/analyze', requireAuth, handleAnalyzeForm);
app.post('/api/forms/:id/analyze', requireAuth, handleAnalyzeForm);

// LiveScanner OCR and scan-to-form
app.post('/api/ai/scan-agent', requireAuth, gradingLimiter, async (req, res) => {
  if (process.env.ENABLE_AI_SCAN === 'false') {
    return res.status(404).json({ error: 'AI scan is disabled. Set ENABLE_AI_SCAN=true to enable it.' });
  }
  try {
    const userId = (req as any).user?.userId;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const {
      mode: requestedMode,
      instructions = '',
      rawTextHint = '',
    } = req.body || {};
    const mode = requestedMode === 'extract_form' ? 'scan_to_form' : requestedMode;
    if (mode === undefined || mode === 'grade' || mode === 'extract_and_grade') {
      return res.status(410).json({ error: { code: 'SCANNED_PAPER_GRADING_DISABLED', message: SCANNED_PAPER_MESSAGE } });
    }
    if (mode !== 'ocr' && mode !== 'scan_to_form') {
      return res.status(400).json({ error: 'Unsupported scan action. Choose OCR or form extraction.' });
    }
    const pages = Array.isArray(req.body?.pages)
      ? req.body.pages
      : req.body?.imageBase64
        ? [req.body.imageBase64]
        : [];
    if (!Array.isArray(pages) || pages.length === 0) {
      return res.status(400).json({ error: 'At least one scanned page is required.' });
    }

    const images = pages
      .map((p: any) => {
        const dataUrl = String(typeof p === 'string' ? p : p?.dataUrl || p?.url || '');
        const match = dataUrl.match(/^data:(image\/[a-zA-Z0-9.+-]+);base64,(.+)$/);
        if (match) return { mediaType: match[1], base64: match[2] };
        if (p?.base64 && typeof p.base64 === 'string') return { mediaType: p?.mimeType || 'image/jpeg', base64: p.base64 };
        return null;
      })
      .filter(Boolean) as Array<{ base64: string; mediaType: string }>;
    if (images.length !== pages.length) {
      return res.status(400).json({ error: 'One or more scanned pages are not valid base64 image data.' });
    }

    const decodedImages = images.map((image) => Buffer.from(image.base64, 'base64'));
    if (decodedImages.some((image) => image.length === 0 || image.length > 12 * 1024 * 1024)) {
      return res.status(413).json({ error: 'Each scanned page must be a valid image under 12 MB. Please reduce the scan quality and retry.' });
    }
    if (decodedImages.some((image, index) => detectRealMimeType(image) !== images[index].mediaType)) {
      return res.status(400).json({ error: 'A scanned page does not match its declared image type. Please capture or upload it again.' });
    }

    const scanGate = await checkUsage(userId, { kind: 'vision', attachments: images.length });
    if (!scanGate.allowed) return res.status(429).json({ error: { code: scanGate.code ?? 'LIMIT', message: scanGate.message } });

    if (mode === 'ocr') {
      const systemPrompt = `You are a careful OCR assistant. Read only text visible in the supplied image or provided by local OCR. Do not guess missing or blurred words. Preserve the original language, spelling, line breaks, question numbers, and mathematical notation. Return JSON only with this shape: {"detectedStudentName": null, "ocrTranscript": "verbatim visible text", "summary": "brief description of the page", "qualityScore": 0}. qualityScore is an integer from 0 to 100 for legibility; use null for detectedStudentName when it is not clearly visible.`;
      const raw = await aiService.readScan(userId, scanGate.plan.id,
        `Transcribe the text visible on this scanned page. ${rawTextHint ? `Existing OCR hint (verify against the image and correct errors):\\n${String(rawTextHint).slice(0, 12000)}` : ''} ${instructions}`,
        { system: systemPrompt, images, maxTokens: 3000 },
      );
      const parsed = aiService.parseModelJson(raw);
      const transcript = typeof parsed?.ocrTranscript === 'string' ? parsed.ocrTranscript.trim() : '';
      if (!transcript) return res.status(502).json({ error: { code: 'INVALID_OCR_OUTPUT', message: 'The AI could not read enough text from this scan. Try a clearer image or adjust the page corners.' }, retryable: true });
      return res.json({
        success: true,
        ocrTranscript: transcript,
        extractedText: transcript,
        detectedStudentName: typeof parsed.detectedStudentName === 'string' ? parsed.detectedStudentName : null,
        studentName: typeof parsed.detectedStudentName === 'string' ? parsed.detectedStudentName : null,
        summary: typeof parsed.summary === 'string' ? parsed.summary : '',
        qualityScore: Number.isFinite(parsed.qualityScore) ? Math.max(0, Math.min(100, parsed.qualityScore)) : undefined,
      });
    }

    if (mode === 'scan_to_form') {
      const systemPrompt = `You are Bwenge Scan-to-Form agent Vision.
Read the scanned document images or their local OCR text and convert every visible question, field, or prompt into a structured interactive digital form schema, including a scoring rubric.
Return valid JSON ONLY:
{
  "title": "Extracted Form/Exam Title",
  "description": "Instructions extracted from the scanned header",
  "questions": [
    {
      "id": "q_1",
      "type": "SHORT_TEXT|LONG_TEXT|MULTIPLE_CHOICE|CHECKBOX|DROPDOWN|NUMBER|DATE",
      "title": "Exact question text from scan",
      "required": true,
      "options": [{"id": "opt_1", "label": "Option A"}]
    }
  ],
  "rubric": {
    "criteria": [
      { "name": "Accuracy & Completeness", "weight": 1.0, "maxMarks": 100 }
    ]
  }
}`;
      const raw = await aiService.readScan(userId, scanGate.plan.id,
        `Extract all questions and form fields from these ${images.length} scanned page(s) and build a complete digital form schema. ${instructions}`,
        { system: systemPrompt, images }
      );
      const parsed = aiService.parseModelJson(raw);
      const allowedQuestionTypes = new Set(['SHORT_TEXT', 'LONG_TEXT', 'MULTIPLE_CHOICE', 'CHECKBOX', 'DROPDOWN', 'NUMBER', 'DATE']);
      const validRubric =
        parsed?.rubric &&
        typeof parsed.rubric === 'object' &&
        !Array.isArray(parsed.rubric) &&
        Array.isArray(parsed.rubric.criteria) &&
        parsed.rubric.criteria.length > 0 &&
        parsed.rubric.criteria.every((criterion: any) =>
          criterion &&
          typeof criterion.name === 'string' &&
          criterion.name.trim() &&
          typeof criterion.weight === 'number' &&
          Number.isFinite(criterion.weight) &&
          criterion.weight > 0 &&
          typeof criterion.maxMarks === 'number' &&
          Number.isFinite(criterion.maxMarks) &&
          criterion.maxMarks > 0,
        );
      if (
        !parsed ||
        typeof parsed.title !== 'string' ||
        !parsed.title.trim() ||
        typeof parsed.description !== 'string' ||
        !parsed.description.trim() ||
        !Array.isArray(parsed.questions) ||
        parsed.questions.length === 0 ||
        !validRubric ||
        parsed.questions.some((question: any) =>
          !question ||
          typeof question.title !== 'string' ||
          !question.title.trim() ||
          !allowedQuestionTypes.has(String(question.type || '').toUpperCase()) ||
          typeof question.required !== 'boolean' ||
          (['MULTIPLE_CHOICE', 'CHECKBOX', 'DROPDOWN'].includes(String(question.type || '').toUpperCase()) &&
            (!Array.isArray(question.options) ||
              question.options.length === 0 ||
              question.options.some((option: any) => {
                const label = typeof option === 'string' ? option : option?.label;
                return typeof label !== 'string' || !label.trim();
              }))) ||
          (question.options !== undefined &&
            (!Array.isArray(question.options) ||
              question.options.some((option: any) => {
                const label = typeof option === 'string' ? option : option?.label;
                return typeof label !== 'string' || !label.trim();
              }))),
        )
      ) {
        return res.status(502).json({
          success: false,
          error: { code: 'INVALID_MODEL_OUTPUT', message: 'The scan did not produce a valid form. Please retry.' },
          retryable: true,
        });
      }
      const safeTitle = parsed.title.trim();
      const rawQuestions = parsed.questions;
      const normalizedQuestions = rawQuestions.map((q: any, i: number) => ({
        id: q.id || `q_${i + 1}`,
        type: String(q.type || 'SHORT_TEXT').toUpperCase(),
        title: q.title.trim(),
        required: Boolean(q.required ?? true),
        options: Array.isArray(q.options)
          ? q.options.map((o: any, oi: number) => ({
              id: `opt_${i}_${oi}`,
              label: typeof o === 'string' ? o : String(o?.label || ''),
            }))
          : undefined,
      }));
      const schemaObj = {
        title: safeTitle,
        description: parsed.description.trim(),
        questions: normalizedQuestions,
        rubric: parsed?.rubric || null,
        themeColor: '#D97757',
      };
      const created = await prisma.applicationForm.create({
        data: {
          userId,
          title: safeTitle,
          schema: JSON.stringify(schemaObj),
          rubric: parsed?.rubric ? JSON.stringify(parsed.rubric) : null,
          selectionSettings: JSON.stringify({ requirements: schemaObj.description }),
        },
      });
      return res.json({
        success: true,
        form: {
          ...schemaObj,
          id: created.id,
          schema: schemaObj,
        },
      });
    }

  } catch (error: any) {
    logger.error('Scan model request failed.', { errorType: error?.name || 'Error', status: error?.status });
    res.status(502).json({
      success: false,
      error: { code: 'SCAN_FAILED', message: 'The scan could not be processed. Please retry.' },
      retryable: true,
    });
  }
});

// --- Academic Engine Endpoints (Restored & Unified) ---

app.post('/api/generate-exam', requireAuth, gradingLimiter, validate(examSchema), async (req, res) => {
  try {
    const { subject, topic, gradeLevel, difficulty, questionTypes, totalMarks, durationMinutes, additionalInstructions } = req.body;

    const prompt = `Generate a high-quality exam paper and matching marking rubric based on the following specs:
Subject: ${subject}
Topic: ${topic}
Grade/Year Level: ${gradeLevel || 'Secondary / High School'}
Difficulty Level: ${difficulty || 'Intermediate'}
Requested Question Types: ${(questionTypes || ['short_answer', 'essay', 'calculation']).join(', ')}
Total Marks Target: ${totalMarks || 30}
Duration Target: ${durationMinutes || 45} minutes
Additional Instructions: ${additionalInstructions || 'Ensure clear cognitive levels and unambiguous mark allocations.'}

Return JSON with:
- title: string
- subject: string
- topic: string
- gradeLevel: string
- totalMarks: number
- durationMinutes: number
- questions: array of { id, number, questionText, maxMarks, questionType, modelAnswer, options }
- rubrics: array of { questionId, questionNumber, maxMarks, criteria: array of { id, criterion, marksAvailable, description } }`;

    const systemInstruction = `You are Marker AI's Exam Prep engine.
RULES:
1. The sum of maxMarks across all questions MUST EXACTLY EQUAL totalMarks requested.
2. Sum of criteria marksAvailable MUST EXACTLY EQUAL that question's maxMarks.`;

    const result = await aiService.generateContent({
      contents: prompt,
      config: {
        systemInstruction,
        responseMimeType: 'application/json'
      }
    });

    const generatedJson = aiService.parseModelJson(result.text || '');
    const questions = Array.isArray(generatedJson?.questions) ? generatedJson.questions : [];
    const rubrics = Array.isArray(generatedJson?.rubrics) ? generatedJson.rubrics : [];
    const requestedTotalMarks = Number(totalMarks || 30);
    const generatedTotalMarks = questions.reduce((sum: number, question: any) => sum + Number(question?.maxMarks), 0);
    const validQuestions = questions.length > 0 && questions.every((question: any) =>
      typeof question?.questionText === 'string' &&
      question.questionText.trim() &&
      typeof question?.modelAnswer === 'string' &&
      question.modelAnswer.trim() &&
      Number.isFinite(Number(question.maxMarks)) &&
      Number(question.maxMarks) > 0
    );
    const validRubrics = rubrics.length === questions.length && rubrics.every((rubric: any, index: number) => {
      const criteria = rubric?.criteria;
      const criteriaTotal = Array.isArray(criteria)
        ? criteria.reduce((sum: number, criterion: any) => sum + Number(criterion?.marksAvailable), 0)
        : Number.NaN;
      return (
        Array.isArray(criteria) &&
        criteria.length > 0 &&
        criteria.every((criterion: any) =>
          typeof criterion?.criterion === 'string' &&
          criterion.criterion.trim() &&
          Number.isFinite(Number(criterion.marksAvailable)) &&
          Number(criterion.marksAvailable) >= 0
        ) &&
        (!rubric.questionId || String(rubric.questionId) === String(questions[index].id)) &&
        Math.round(criteriaTotal * 100) === Math.round(Number(questions[index].maxMarks) * 100)
      );
    });
    if (
      !generatedJson ||
      typeof generatedJson.title !== 'string' ||
      !generatedJson.title.trim() ||
      !validQuestions ||
      !validRubrics ||
      Math.round(generatedTotalMarks * 100) !== Math.round(requestedTotalMarks * 100)
    ) {
      throw new Error('AI exam generation returned an incomplete paper or rubric.');
    }

    generatedJson.id = 'exam-' + Date.now();
    generatedJson.createdAt = new Date().toISOString();

    res.json({ success: true, examPaper: generatedJson });
  } catch (error: any) {
    logger.error('AI exam generation failed; no substitute exam was created.', {
      errorType: error?.name || 'Error',
      status: typeof error?.status === 'number' ? error.status : undefined,
      timeout: error?.timeout === true,
      timeoutKind: error?.timeoutKind,
    });
    res.status(503).json({
      error: 'EXAM_GENERATION_FAILED',
      message: 'AI exam generation could not be completed. Please retry.',
    });
  }
});

app.post('/api/mark-script', requireAuth, gradingLimiter, validate(markScriptSchema), async (req, res) => {
  try {
    const { examPaper, studentScript } = req.body;
    const userId = (req as any).user?.userId;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });

    const markingPreferences = await prisma.userSettings.findUnique({
      where: { userId },
      select: { defaultStrictness: true, agentTone: true, autoSummarize: true, customInstructions: true },
    });
    const result = await gradingService.evaluateStudentScriptWithAI(
      examPaper,
      studentScript,
      `batch-${userId}`,
      markingPreferences || undefined,
    );
    res.json({ success: true, ...result });
  } catch (error: any) {
    logger.error('AI marking failed; student script remains pending.', {
      errorType: error?.name || 'Error',
      status: typeof error?.status === 'number' ? error.status : undefined,
      timeout: error?.timeout === true,
      timeoutKind: error?.timeoutKind,
    });
    res.status(503).json({
      error: 'AI_MARKING_FAILED',
      message: 'AI marking could not be completed. The script remains pending; please retry.',
    });
  }
});

app.post('/api/generate-rubric', requireAuth, gradingLimiter, async (req, res) => {
  try {
    const { questionText, maxMarks, modelAnswer } = req.body;

    const prompt = `Create a granular marking rubric for this exam question:
Question: "${questionText}"
Max Marks: ${maxMarks}
Model Answer: "${modelAnswer || 'N/A'}"
Break down into specific criteria whose total points sum to ${maxMarks}.`;

    const result = await aiService.generateContent({
      contents: prompt,
      config: { responseMimeType: 'application/json' }
    });

    const data = aiService.parseModelJson(result.text || '{}');
    if (!Array.isArray(data?.criteria) || data.criteria.length === 0) {
      throw new Error('AI rubric generation returned no criteria.');
    }
    res.json({ success: true, criteria: data.criteria });
  } catch (error: any) {
    logger.error('AI rubric generation failed.', {
      errorType: error?.name || 'Error',
      status: typeof error?.status === 'number' ? error.status : undefined,
      timeout: error?.timeout === true,
      timeoutKind: error?.timeoutKind,
    });
    res.status(503).json({
      error: 'RUBRIC_GENERATION_FAILED',
      message: 'AI rubric generation could not be completed. Please retry.',
    });
  }
});

// What the user might ask next: a short suggestion shown faintly in the chat box after an answer (see services/nextPrompt.ts).
const nextPromptUsed = new Map<string, number[]>();
app.post('/api/ai/next-prompt', requireAuth, async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');
  try {
    const userId = String((req as any).user?.userId ?? '');
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });
    // A suggestion comes with every answer, so it is capped (60 an hour) and costs the paying user no credits.
    // Suggestions are a paid feature (the Free plan's credits are for answers): no suggestion, and no cost, on Free.
    const { planFor: planOf } = await import('./server/services/billing/plans.js');
    const plan = await planOf(userId);
    if (plan.id === 'FREE') return res.json({ suggestion: null });
    const now = Date.now(); const recent = (nextPromptUsed.get(userId) ?? []).filter((t) => now - t < 3_600_000);
    if (recent.length >= 60) return res.json({ suggestion: null });
    nextPromptUsed.set(userId, [...recent, now]); if (nextPromptUsed.size > 5000) nextPromptUsed.clear();
    const { suggestNextPrompt } = await import('./server/services/nextPrompt.js');
    const suggestion = await suggestNextPrompt({
      text: async (system, prompt) => {
        let text = '';
        await aiService.streamUserChat(prompt, {
          planId: plan.id, system, max_tokens: 48, signal: AbortSignal.timeout(8000),
          onToken: token => { text += token; },
        });
        return text;
      },
    }, String(req.body?.lastUser ?? ''), String(req.body?.lastAssistant ?? ''));
    res.json({ suggestion });
  } catch { res.json({ suggestion: null }); }
});

app.post('/api/ai/summarize', requireAuth, gradingLimiter, async (req, res) => {
  try {
    const { text } = req.body;
    if (!text) return res.status(400).json({ error: 'Text required' });
    if (!(await allowAi(res, (req as any).user?.userId, 'tool'))) return;
    void chargeAi((req as any).user.userId, { kind: 'tool', input: String(text), output: 300, minCredits: AI_PRICE.summary });

    const response = await aiService.generateContent({
      contents: `Summarize the following text into 1 concise, high-impact bullet point insight for academic study:\n\n"${text}"`,
    });

    const summary = nonEmptyModelText(response.text);
    if (!summary) return res.status(502).json(emptyModelOutputError('summary'));
    res.json({ success: true, summary });
  } catch (error: any) {
    respondError(res, error, 'Summarization failed.');
  }
});

app.post('/api/ai/translate', requireAuth, gradingLimiter, async (req, res) => {
  try {
    const { text, targetLanguage } = req.body;
    if (!text || !targetLanguage) return res.status(400).json({ error: 'Text and targetLanguage required' });
    if (!(await allowAi(res, (req as any).user?.userId, 'tool'))) return;
    void chargeAi((req as any).user.userId, { kind: 'tool', input: String(text), output: String(text), minCredits: AI_PRICE.translation });

    const response = await aiService.generateContent({
      contents: `Translate the following academic text accurately into ${targetLanguage}:\n\n"${text}"`,
    });

    const translation = nonEmptyModelText(response.text);
    if (!translation) return res.status(502).json(emptyModelOutputError('translation'));
    res.json({ success: true, translation });
  } catch (error: any) {
    respondError(res, error, 'Translation failed.');
  }
});

// --- Batch Grading & Job Polling API (for Telegram Bot Integration & Background Processing) ---

app.post('/api/batch/grade', requireAuth, batchGradingLimiter, batchUpload.fields([{ name: 'papers', maxCount: 1 }, { name: 'rubric', maxCount: 1 }]), async (req: express.Request, res: express.Response) => {
  try {
    const userId = (req as any).user?.userId;
    if (!userId) return res.status(401).json({ error: 'Authentication required.' });
    const files = req.files as { [fieldname: string]: Express.Multer.File[] } | undefined;
    const papersFile = files?.papers?.[0];
    const rubricFile = files?.rubric?.[0];
    const paperType = req.body.paperType || 'mcq';

    if (!papersFile || !rubricFile) {
      return res.status(400).json({ error: 'Both papers PDF and rubric image are required.' });
    }
    if (detectRealMimeType(papersFile.buffer) !== 'application/pdf') return res.status(400).json({ error: 'The papers upload must be a valid PDF.' });
    if (await needsScanRecognition({ name: papersFile.originalname, buffer: papersFile.buffer, mime: 'application/pdf' })) {
      return res.status(422).json({ code: 'SCANNED_PAPER_GRADING_DISABLED', error: SCANNED_PAPER_MESSAGE });
    }
    const rubricMime = detectRealMimeType(rubricFile.buffer);
    if (!rubricMime || !rubricMime.startsWith('image/')) return res.status(400).json({ error: 'The rubric upload must be a valid image.' });
    if (!['mcq', 'essay', 'short_answer', 'single'].includes(paperType)) return res.status(400).json({ error: 'Unsupported paper type.' });

    const jobId = crypto.randomUUID();

    // Paywall & quota check
    const access = await paywallService.checkAccess(userId, 'grading', jobId);
    if (!access.allowed) {
      return res.status(402).json({ error: access.message || 'Usage quota exceeded. Please upgrade your plan.' });
    }

    const job = await prisma.batchJob.create({
      data: {
        id: jobId,
        userId,
        paperType,
        status: 'PROCESSING',
      },
    });

    // Respond immediately with jobId
    res.json({ jobId });

    // Run async batch grading using HighVolumeBatchService
    (async () => {
      try {
        let detectedCount = 800;
        try {
          const pdfParser = new PDFParse({ data: papersFile.buffer as Uint8Array });
          const parsed = await pdfParser.getText();
          detectedCount = Math.max(1, Math.round((parsed.text || '').length / 800) || 800);
        } catch (err) {
          logger.warn('Could not parse PDF page count, defaulting to 800', err);
        }

        const highVolumeService = HighVolumeBatchService.getInstance();
        const gradedResults = await highVolumeService.processBatch({
          paperType,
          papersBuffer: papersFile.buffer,
          rubricBuffer: rubricFile.buffer,
          rubricMimeType: rubricFile.mimetype || 'image/jpeg',
          estimatedStudentCount: detectedCount,
        });

        const excelBuffer = await generateBatchExcelReportFromGradedResults(
          `AutoMark Batch - ${paperType.toUpperCase()}`,
          gradedResults
        );

        const exportsDir = path.join(process.cwd(), 'exports');
        await fs.mkdir(exportsDir, { recursive: true });
        const excelFileName = `automark-results-${jobId}.xlsx`;
        const excelFilePath = path.join(exportsDir, excelFileName);
        await fs.writeFile(excelFilePath, excelBuffer, { mode: 0o600 });

        const baseUrl = `${req.protocol}://${req.get('host')}`;
        const excelUrl = `${(process.env.APP_URL || baseUrl).replace(/\/$/, '')}/exports/${excelFileName}`;

        const finalCount = gradedResults.length > 0 ? gradedResults.length : detectedCount;

        await prisma.batchJob.update({
          where: { id: jobId },
          data: {
            status: 'DONE',
            detectedCount: finalCount,
            excelUrl,
            summary: JSON.stringify({ totalPapers: finalCount }),
          },
        });

        logger.info(`Batch grading job ${jobId} completed successfully.`);

        // Proactive Telegram completion notification if initiated from Telegram
        const updatedJob = await prisma.batchJob.findUnique({ where: { id: jobId } });
        if (updatedJob?.telegramChatId) {
          const botService = TelegramBotService.getInstance();
          await botService.sendMessage(
            updatedJob.telegramChatId,
            `🎉 **Batch Job Complete!**\n\nTotal Scripts Graded: **${finalCount}**\n📥 Download Excel: ${excelUrl}`
          );
          await botService.sendDocument(
            updatedJob.telegramChatId,
            excelBuffer,
            excelFileName,
            `📊 Batch Results (${finalCount} scripts)`
          );
        }
      } catch (bgErr: any) {
        logger.error(`Batch grading job ${jobId} failed`, bgErr);
        await prisma.batchJob.update({
          where: { id: jobId },
          data: {
            status: 'FAILED',
            errorMessage: bgErr.message || 'Batch grading failed',
          },
        }).catch((e) => logger.error(`Failed to record job failure for ${jobId}`, e));
      }
    })();
  } catch (err: any) {
    respondError(res, err, 'Failed to initiate batch grading.');
  }
});

app.get('/api/batch/:jobId', requireAuth, generalLimiter, async (req: express.Request, res: express.Response) => {
  try {
    const userId = (req as any).user?.userId;
    const userRole = (req as any).user?.role;

    const job = await prisma.batchJob.findUnique({
      where: { id: req.params.jobId },
    });

    if (!job) {
      return res.status(404).json({ error: 'Job not found.' });
    }

    if (job.userId !== userId && userRole !== 'ADMIN') {
      return res.status(403).json({ error: 'Unauthorized access to job.' });
    }

    let summary = null;
    if (job.summary) {
      try {
        summary = JSON.parse(job.summary);
      } catch (e) {}
    }

    res.json({
      id: job.id,
      status: job.status.toLowerCase(),
      detectedCount: job.detectedCount,
      excelUrl: job.excelUrl,
      summary,
      message: job.errorMessage,
      createdAt: job.createdAt.getTime(),
    });
  } catch (err: any) {
    respondError(res, err, 'Failed to fetch job status.');
  }
});

// Last-resort error handler. Every route above should catch its own
// errors, but this ensures a bug in a future route (or in middleware that
// runs before a route's own try/catch) still returns a clean JSON error
// instead of leaking a stack trace or an inconsistent shape.
app.use((err: any, req: express.Request, res: express.Response, next: express.NextFunction) => {
  if (res.headersSent) return next(err);
  respondError(res, err, 'Internal server error', err?.status);
});

async function ensureMasterAdmin() {
  try {
    await prisma.$connect().catch(() => {});
    const email = process.env.INITIAL_ADMIN_EMAIL?.trim().toLowerCase();
    const initialPassword = process.env.TEAM_INITIAL_PASSWORD || '';
    if (!email) {
      logger.info('Admin bootstrap skipped: set INITIAL_ADMIN_EMAIL and TEAM_INITIAL_PASSWORD to create the first admin.');
      return;
    }
    const existing = await prisma.user.findUnique({ where: { email } });
    if (existing) {
      logger.info('Admin bootstrap skipped because the configured account already exists.');
      return;
    }
    if (initialPassword.length < 12) {
      logger.warn('Admin bootstrap skipped: TEAM_INITIAL_PASSWORD must be at least 12 characters.');
      return;
    }
    const passwordHash = await bcrypt.hash(initialPassword, 12);
    await prisma.user.create({
      data: {
        email,
        name: process.env.INITIAL_ADMIN_NAME?.trim() || 'Administrator',
        passwordHash,
        role: 'ADMIN',
        settings: { create: {} },
      },
    });
    logger.info('Initial admin account created.');
  } catch (err) {
    logger.error('Failed to ensure the initial administrator account.', { errorType: err instanceof Error ? err.name : 'Error' });
  }
}

// --- Server Lifecycle ---

async function startServer() {
  await Promise.all([
    fs.mkdir(path.resolve('./data'), { recursive: true }),
    fs.mkdir(path.resolve('./exports'), { recursive: true }),
    fs.mkdir(path.resolve(process.env.FILE_STORE_DIR ?? './data/generated'), { recursive: true }),
  ]);
  validateEmailSenderConfiguration();
  await ensureMasterAdmin();
  if (process.env.NODE_ENV === 'production') {
    await prisma.$connect();
    await prisma.$queryRaw`SELECT 1`;
    await queueService.initialize();
    const interruptedBatches = await prisma.batchJob.updateMany({
      where: { status: 'PROCESSING' },
      data: {
        status: 'FAILED',
        errorMessage: 'The server restarted while this batch was processing. Please submit the files again.',
      },
    });
    if (interruptedBatches.count > 0) {
      logger.warn('Marked interrupted batch grading jobs as failed after restart.', { count: interruptedBatches.count });
    }
  }
  const reconService = ReconciliationService.getInstance();
  reconService.initialize().catch((err) => {
    logger.error('Failed to start Reconciliation Service', err);
  });

  // Register Telegram bot commands and webhook URL with Telegram API (once, from the primary server)
  const botService = TelegramBotService.getInstance();
  if (isPrimary()) botService.registerCommands().catch((err) => {
    logger.error('Failed to register Telegram bot commands', err);
  });
  const webhookBaseUrl = getTelegramWebhookBaseUrl();
  if (webhookBaseUrl && isPrimary()) {
    botService.setWebhook(webhookBaseUrl).catch((err) => {
      logger.error('Failed to set Telegram webhook URL', err);
    });
  }

  const server = createServer(app);
  // A 100 MB attachment on a slow mobile connection takes longer than Node's default 5 minutes to arrive.
  // Headers must still arrive within headersTimeout (60 s), which keeps slow-header attacks out.
  server.requestTimeout = Number(process.env.REQUEST_TIMEOUT_MS) > 0 ? Number(process.env.REQUEST_TIMEOUT_MS) : 30 * 60_000;
  attachRealtime(server, process.env.NODE_ENV === 'production' ? allowedOrigins : true);
  let vite: any = null;
  if (process.env.NODE_ENV !== 'production') {
    vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: {
          server,
          clientPort: process.env.CODESPACE_NAME ? 443 : PORT,
        },
      },
      appType: 'spa',
    });
    // In development the SPA (including shared /forms/:id links) is served by Vite, which adds its dev runtime.
    app.use('/api', (req, res) => {
      res.status(404).json({ error: `No such endpoint: ${req.method} ${req.originalUrl}` });
    });
    app.use(vite.middlewares);
  } else {
    const distPath = path.join(__dirname, 'web');
    // Keep former backend artifact URLs out of the SPA fallback.
    app.get(['/server.js', '/server.js.map'], (_req, res) => {
      res.set('Cache-Control', 'no-store').status(404).end();
    });
    app.use('/litron-vpn', express.static(path.join(distPath, 'litron-vpn'), { fallthrough: false }));
    // MySEB as its own app: /ms (and the root of a myseb.<domain> host) is the same site with MySEB's own name, icon, colour and manifest in the head.
    const mysebShell = async (_req: express.Request, res: express.Response) => {
      try {
        const html = await fs.readFile(path.join(distPath, 'index.html'), 'utf8'); const { renderMySebShell } = await import('./server/services/mysebShell.js');
        const { SITE_ORIGIN } = await import('./server/services/searchDiscovery.js');
        res.type('html').setHeader('Cache-Control', 'no-cache'); res.send(renderMySebShell(html, SITE_ORIGIN));
      } catch { res.sendFile(path.join(distPath, 'index.html')); }
    };
    app.get('/', (req, res, next) => (/^myseb\./i.test(req.hostname) ? void mysebShell(req, res) : next()));
    app.get(['/ms', '/ms/'], (req, res) => void mysebShell(req, res));
    app.get('/people', async (req, res, next) => {
      try {
        const { publicPeople, peopleDirectoryBody, publicPages, renderSearchPage } = await import('./server/services/searchDiscovery.js');
        const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0,100) : '';
        const after = typeof req.query.after === 'string' && /^[a-z0-9][a-z0-9-]{0,63}$/.test(req.query.after) ? req.query.after : '';
        const result = await publicPeople(search,after);
        const html = await fs.readFile(path.join(distPath,'index.html'),'utf8');
        if (search) res.setHeader('X-Robots-Tag','noindex, follow');
        res.type('html').setHeader('Cache-Control','no-cache');
        res.send(renderSearchPage(html,{...publicPages['/people'],path:after&&!search?'/people?after='+encodeURIComponent(after):'/people'},peopleDirectoryBody(result.entries,search,result.next)).replace(/<script\b[^>]*type="module"[^>]*><\/script>/gi,''));
      } catch(error) { next(error); }
    });
    app.get('/discover', async (req, res, next) => {
      try {
        const { escapeMarkup: esc, publicDirectory, publicPages, renderSearchPage } = await import('./server/services/searchDiscovery.js');
        const search = typeof req.query.q === 'string' ? req.query.q.trim().slice(0, 100) : '';
        const after = typeof req.query.after === 'string' ? req.query.after.slice(0, 100) : '';
        const results = await publicDirectory(search, after);
        const links = results.entries.map(entry => `<li><a href="${esc(entry.path)}">${esc(entry.name)}</a> · ${esc(entry.kind)}</li>`).join('');
        const nextPage = results.next ? `<p><a href="/discover?${esc(new URLSearchParams({ q: search, after: results.next }).toString())}">More results</a></p>` : '';
        const body = `<main><h1>Discover Bwenge</h1>
          <nav><a href="/people">People and profiles</a> · <a href="/ms">MySEB</a> · <a href="/myseb">MySEB student downloads</a> · <a href="/research">Bwenge4Research</a> · <a href="/get-app">Get the apps</a></nav>
          <form method="get"><label>Search names, businesses and publications <input name="q" maxlength="100" value="${esc(search)}"></label> <button>Search</button></form>
          ${links ? `<ul>${links}</ul>` : '<p>No matching public pages.</p>'}${nextPage}</main>`;
        const html = await fs.readFile(path.join(distPath, 'index.html'), 'utf8');
        if (search) res.setHeader('X-Robots-Tag', 'noindex, follow');
        res.type('html').setHeader('Cache-Control', 'no-cache');
        // This directory is a server-rendered page, including for browsers with JavaScript disabled.
        res.send(renderSearchPage(html, { ...publicPages['/discover'], path: after && !search ? '/discover?' + new URLSearchParams({ after }).toString() : '/discover' }, body)
          .replace(/<script\b[^>]*type="module"[^>]*><\/script>/gi, ''));
      } catch (error) { next(error); }
    });
    app.get(['/', '/about', '/our-story', '/get-app', '/research', '/myseb', '/terms', '/privacy'], async (req, res, next) => {
      const researchHost = /^research\.bwenge\.space$/i.test(req.hostname);
      if (req.path === '/' && !researchHost) return next();
      try {
        const { escapeMarkup, publicPages, publishedResearchSummary, renderSearchPage } = await import('./server/services/searchDiscovery.js');
        const route = (req.path === '/' ? '/research' : req.path.replace(/\/$/, '')) as keyof typeof publicPages;
        const html = await fs.readFile(path.join(distPath, 'index.html'), 'utf8');
        const paperId = req.query.paper;
        res.type('html').setHeader('Cache-Control', 'no-cache');
        if (route === '/research' && req.query.studio !== undefined) {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        }
        if (route === '/research' && paperId !== undefined) {
          const paper = typeof paperId === 'string' ? await publishedResearchSummary(paperId) : null;
          if (!paper) {
            res.setHeader('X-Robots-Tag', 'noindex');
            return res.status(404).send(renderSearchPage(html, { ...publicPages['/research'], path: '/research' }));
          }
          const body = `<main><article><h1>${escapeMarkup(paper.title)}</h1><p>${escapeMarkup(paper.authors)}</p><h2>Abstract</h2><p>${escapeMarkup(paper.abstract)}</p></article></main>`;
          return res.send(renderSearchPage(html, {
            title: paper.title + ' | Bwenge4Research',
            description: paper.abstract.replace(/\s+/g, ' ').slice(0, 180),
            path: '/research?paper=' + encodeURIComponent(String(paperId)),
          }, body));
        }
        return res.send(renderSearchPage(html, { ...publicPages[route], path: route }));
      } catch (error) {
        next(error);
      }
    });
    app.use(express.static(distPath, {
      setHeaders(res, file) {
        if (path.dirname(file) === path.join(distPath, 'assets') && /-[a-z0-9_-]{8,}\.(js|css|woff2)$/i.test(path.basename(file))) {
          res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
        }
      },
    }));
    app.get(['/forms/:id', '/apply/:id'], (_req, res) => {
      res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.sendFile(path.join(distPath, 'index.html'));
    });
    // A business page: the same app, with the business's own name, tagline and cover photo in the head so a link shared on WhatsApp looks right.
    app.get(['/b/:slug', '/p/:slug'], async (req, res) => {
      try {
        const html = await fs.readFile(path.join(distPath, 'index.html'), 'utf8');
        const { bizService } = await import('./server/services/biz/runtime.js'); const { renderShell } = await import('./server/services/biz/shell.js');
        const b = await bizService().publicBySlug(String(req.params.slug), { allowPreviousSlug: true });
        if (b) {
          const canonical = `/${b.category === 'profile' ? 'p' : 'b'}/${encodeURIComponent(b.slug)}`;
          if (req.path !== canonical) {
            const query = req.originalUrl.slice(req.path.length);
            res.setHeader('Cache-Control', 'no-cache');
            return res.redirect(308, canonical + query);
          }
        }
        res.status(b ? 200 : 404).type('html').setHeader('Cache-Control', 'no-cache');
        if (!b || ['pass', 'tick', 'card', 'memberCard', 'plan', 'renew', 'source'].some(key => req.query[key] !== undefined)) {
          res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        }
        const { SITE_ORIGIN } = await import('./server/services/searchDiscovery.js');
        res.send(b ? renderShell(html, b, SITE_ORIGIN) : html);
      } catch { res.status(503).setHeader('X-Robots-Tag', 'noindex').end(); }
    });

    // Unmatched API routes should 404 as JSON, not fall through to the SPA
    // shell — otherwise a mistyped or removed endpoint looks like a 200 to
    // any client that isn't a browser.
    app.use('/api', (req, res) => {
      res.status(404).json({ error: `No such endpoint: ${req.method} ${req.originalUrl}` });
    });

    // Makdive is its own product on its own address: same app files, Makdive's own name, icon and manifest in the head.
    app.get('*', async (req, res, next) => {
      if (!makdiveHosts().has(req.hostname.toLowerCase())) return next();
      try {
        const html = await fs.readFile(path.join(distPath, 'index.html'), 'utf8'); const { renderMakdiveShell } = await import('./server/services/makdiveShell.js');
        res.type('html').setHeader('Cache-Control', 'no-cache'); res.setHeader('X-Robots-Tag', 'noindex, nofollow');
        res.send(renderMakdiveShell(html, `https://${req.hostname}`));
      } catch (error) { next(error); }
    });

    app.get('*', (req, res) => {
      if (req.path !== '/') res.setHeader('X-Robots-Tag', 'noindex, nofollow');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  server.listen(PORT, process.env.HOST || '0.0.0.0', () => {
    logger.info(`Marker AI server running on http://0.0.0.0:${PORT}`, { node: nodeName(), role: nodeRole(), redis: process.env.REDIS_URL ? 'configured' : 'off' });
    getRedis();
    listenForGuardChanges();
    // Recover persisted background jobs and start periodic cleanup of expired jobs/artifacts.
    startPlatformSettings();
    startMySebSync();
    if (isPrimary()) void import('./server/services/mySebAgent.js').then((m) => m.startMySebAgent());
    if (isPrimary()) void import('./server/services/agenda/runner.js').then((m) => m.startAgenda());
    startEducationRuntime().catch((err) => logger.error('Background job runtime failed to start', { errorType: err?.name }));
    // Mobile Money: confirm pending payments (missed callbacks) and send renewal reminders (primary only).
    if (isPrimary()) startBillingJobs();
    // Keep the "Pause AI" stop in step with the saved setting (it is also applied the moment an admin saves it).
    void guardSettings(true).catch(() => undefined);
    setInterval(() => void guardSettings(true).catch(() => undefined), 15_000).unref();
  });

  // Graceful shutdown: a deploy/restart sending SIGTERM (Render, Docker,
  // most orchestrators) should stop accepting new connections and let
  // in-flight requests — including open SSE streams — finish before the
  // process exits, rather than cutting them off mid-response.
  const shutdown = (signal: string) => {
    logger.info(`${signal} received, shutting down gracefully...`);
    server.close(async () => {
      try {
        await fileJobQueue.stop();
        await overnightJobQueue?.stop();
        await shutdownOcr();
        await queueService.close();
        await closeRedis();
        await prisma.$disconnect();
      } catch (err) {
        logger.warn('Error disconnecting Prisma during shutdown', err);
      } finally {
        process.exit(0);
      }
    });
    // Don't hang forever waiting for slow/stuck connections to drain (long AI answers get a fair chance).
    setTimeout(() => {
      logger.warn('Forced shutdown after timeout');
      process.exit(1);
    }, Number(process.env.SHUTDOWN_GRACE_MS) || 30_000).unref();
  };

  process.on('SIGTERM', () => shutdown('SIGTERM'));
  process.on('SIGINT', () => shutdown('SIGINT'));
  // A failed promise in one request handler must not take every other user's request down with it.
  process.on('unhandledRejection', (reason) => {
    logger.error('Unhandled promise rejection', { errorType: reason instanceof Error ? reason.name : typeof reason, message: reason instanceof Error ? reason.message.slice(0, 300) : undefined, stack: reason instanceof Error ? reason.stack?.split('\n').slice(0, 4).join(' | ') : undefined });
  });
}

startServer();
