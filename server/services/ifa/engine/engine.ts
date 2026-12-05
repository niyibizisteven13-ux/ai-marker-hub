import * as AjvNs from 'ajv';
import { createHash } from 'node:crypto';
import logger from '../../../utils/logger.js';
import type { AuditRecord, EngineContext, ToolErrorCode, ToolResult, ToolSpec } from './types.js';

type AjvCtor = typeof import('ajv').default;
const Ajv: AjvCtor = ((AjvNs as any).default?.default ?? (AjvNs as any).default ?? AjvNs) as AjvCtor;

const ID = /^[a-zA-Z0-9][a-zA-Z0-9._-]{0,63}$/;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const secret = /(authorization|api[_-]?key|token|secret|password|cookie)/i;

/** A short, stable, non-reversible label so audit lines can be correlated without storing who. */
const hashUser = (id: string) => createHash('sha256').update(`ifa-audit:${id}`).digest('hex').slice(0, 12);

function argShape(args: unknown): Record<string, string> {
  if (!args || typeof args !== 'object') return { _: typeof args };
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(args as Record<string, unknown>).slice(0, 20)) {
    out[k] = secret.test(k) ? 'redacted' : Array.isArray(v) ? `array(${v.length})` : typeof v === 'string' ? `string(${v.length})` : typeof v;
  }
  return out;
}

/**
 * The single gate every IFA tool call passes through. It, not the model, decides whether a call happens:
 * the tool must be registered and enabled; the caller must be authenticated and hold every declared scope; the arguments must
 * match the schema; a tool that needs approval needs a recorded approval; the run must be inside its call and time budget;
 * the call is time-limited and cancellable; the result must match its schema and size limit; and the call is audited.
 */
export class ToolEngine {
  private tools = new Map<string, ToolSpec>();
  private inputValidators = new Map<string, ReturnType<InstanceType<AjvCtor>['compile']>>();
  private outputValidators = new Map<string, ReturnType<InstanceType<AjvCtor>['compile']>>();
  private ajv = new Ajv({ allErrors: true, strict: false, useDefaults: true, removeAdditional: false });
  private disabled = new Set<string>();
  readonly auditLog: AuditRecord[] = [];

  register(tool: ToolSpec<any, any>): this {
    if (!ID.test(tool.id)) throw new Error(`Invalid tool id: ${tool.id}`);
    if (this.tools.has(tool.id)) throw new Error(`Duplicate tool id: ${tool.id}`);
    const input = tool.inputSchema as Record<string, unknown>;
    if (input.type !== 'object' || input.additionalProperties !== false) throw new Error(`${tool.id}: inputSchema must be an object schema with additionalProperties:false`);
    if (tool.requiresConfirmation && tool.readOnly) throw new Error(`${tool.id}: a read-only tool should not need confirmation`);
    if (!tool.readOnly && tool.retryable) throw new Error(`${tool.id}: a tool that changes things must not be marked retryable`);
    if (!tool.readOnly && tool.risk === 'low' && !tool.requiresConfirmation) throw new Error(`${tool.id}: a tool that changes things needs risk above low or confirmation`);
    if (!(tool.timeoutMs > 0 && tool.timeoutMs <= 300_000) || !(tool.maxOutputBytes > 0)) throw new Error(`${tool.id}: timeout and output limits are required`);
    this.inputValidators.set(tool.id, this.ajv.compile(tool.inputSchema));
    this.outputValidators.set(tool.id, this.ajv.compile(tool.outputSchema));
    this.tools.set(tool.id, tool);
    return this;
  }

  has(id: string) { return this.tools.has(id); }
  get(id: string) { return this.tools.get(id); }
  list(): ToolSpec[] { return [...this.tools.values()]; }
  setEnabled(id: string, enabled: boolean) { if (enabled) this.disabled.delete(id); else this.disabled.add(id); }
  isEnabled(id: string) { return this.tools.has(id) && !this.disabled.has(id); }

  /** Validate model- or caller-supplied arguments without running anything. Returns null when valid. */
  validate(id: string, args: unknown): string | null {
    const v = this.inputValidators.get(id);
    if (!v) return `Unknown tool: ${id}`;
    if (v(args)) return null;
    return (v.errors ?? []).slice(0, 5).map((e) => `${e.instancePath || '(root)'} ${e.message}`).join('; ');
  }

  async execute(toolId: string, args: unknown, ctx: EngineContext): Promise<ToolResult> {
    const started = Date.now();
    let attempts = 0;
    const fail = (code: ToolErrorCode, message: string, retryable = false): ToolResult => {
      const r: ToolResult = { ok: false, toolId, code, message, durationMs: Date.now() - started, attempts, retryable };
      this.audit(toolId, ctx, args, false, code, r.durationMs, attempts);
      return r;
    };
    const tool = this.tools.get(toolId);
    if (!tool) return fail('UNKNOWN_TOOL', 'No such tool.');           // a model cannot invent a tool by naming it
    if (this.disabled.has(toolId)) return fail('DISABLED', 'This tool is switched off.');
    if (tool.auth !== 'none' && !ctx.userId) return fail('UNAUTHENTICATED', 'Sign in to use this tool.');
    if (tool.auth === 'admin' && ctx.role !== 'ADMIN') return fail('FORBIDDEN', 'This tool is for administrators.');
    const missing = tool.permissions.filter((p) => !ctx.permissions.has(p));
    if (missing.length) return fail('FORBIDDEN', `Missing permission: ${missing.join(', ')}.`);
    const invalid = this.validate(toolId, args);
    if (invalid) return fail('INVALID_ARGUMENTS', invalid);
    if (tool.requiresConfirmation && !ctx.approvals?.has(approvalKey(toolId, args))) return fail('NEEDS_APPROVAL', 'A person must approve this action first.');
    const b = ctx.budget;
    if (b && (b.calls >= b.maxCalls || b.usedMs >= b.maxTotalMs)) return fail('BUDGET_EXCEEDED', 'This run has used its tool budget.');
    if (b) b.calls++;
    if (ctx.signal?.aborted) return fail('CANCELLED', 'Cancelled.');

    const maxAttempts = tool.retryable ? 3 : 1;
    let lastMessage = 'The tool failed.';
    let lastCode: ToolErrorCode = 'FAILED';
    while (attempts < maxAttempts) {
      attempts++;
      const timeout = AbortSignal.timeout(tool.timeoutMs);
      const signal = ctx.signal ? AbortSignal.any([ctx.signal, timeout]) : timeout;
      try {
        const output = await raceAbort(tool.handler(args, { ...ctx, signal }), signal);
        if (!this.outputValidators.get(toolId)!(output)) return fail('INVALID_OUTPUT', 'The tool returned a malformed result.');
        if (Buffer.byteLength(JSON.stringify(output)) > tool.maxOutputBytes) return fail('OUTPUT_TOO_LARGE', 'The tool result was too large.');
        const durationMs = Date.now() - started;
        if (b) b.usedMs += durationMs;
        this.audit(toolId, ctx, args, true, undefined, durationMs, attempts);
        return { ok: true, toolId, output, durationMs, attempts, untrusted: tool.returnsUntrustedContent };
      } catch (error) {
        if (ctx.signal?.aborted) return fail('CANCELLED', 'Cancelled.');
        lastCode = timeout.aborted ? 'TIMEOUT' : 'FAILED';
        lastMessage = timeout.aborted ? 'The tool took too long.' : sanitizeError(error);
        if (attempts < maxAttempts && lastCode === 'FAILED') await sleep(150 * attempts);
        else break;
      }
    }
    if (b) b.usedMs += Date.now() - started;
    return fail(lastCode, lastMessage, tool.retryable);
  }

  private audit(toolId: string, ctx: EngineContext, args: unknown, ok: boolean, code: ToolErrorCode | undefined, durationMs: number, attempts: number) {
    const rec: AuditRecord = { at: new Date().toISOString(), toolId, userIdHash: hashUser(ctx.userId || 'anonymous'), requestId: ctx.requestId, ok, code, durationMs, attempts, argShape: argShape(args) };
    this.auditLog.push(rec);
    if (this.auditLog.length > 500) this.auditLog.shift();
    logger.info('[ifa-tool]', rec);
  }
}

/** The key a person's approval is recorded under: the tool and the exact arguments they saw. */
export function approvalKey(toolId: string, args: unknown): string {
  return createHash('sha256').update(toolId).update('\0').update(stable(args)).digest('hex');
}
const stable = (v: unknown): string => JSON.stringify(v, (_k, x) => (x && typeof x === 'object' && !Array.isArray(x) ? Object.fromEntries(Object.entries(x).sort(([a], [b]) => a.localeCompare(b))) : x)) ?? 'null';

function raceAbort<T>(work: Promise<T>, signal: AbortSignal): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const onAbort = () => reject(signal.reason ?? new Error('aborted'));
    if (signal.aborted) return onAbort();
    signal.addEventListener('abort', onAbort, { once: true });
    work.then((v) => { signal.removeEventListener('abort', onAbort); resolve(v); }, (e) => { signal.removeEventListener('abort', onAbort); reject(e); });
  });
}

/** Error text the model or the user may see: short, with anything that looks like a credential removed. */
export function sanitizeError(error: unknown): string {
  const text = (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').slice(0, 200);
  return text.replace(/(bearer\s+)[a-z0-9._~+/=-]+/gi, '$1[redacted]').replace(/((?:api[_-]?key|token|secret|password)[=:]\s*)\S+/gi, '$1[redacted]');
}
