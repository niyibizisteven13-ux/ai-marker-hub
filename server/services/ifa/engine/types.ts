/**
 * IFA Tool Engine: types.
 *
 * A tool is the only way IFA touches anything outside the model. Every tool declares what it needs and what it may do, and the
 * engine (engine.ts) enforces it on every call. Nothing here comes from the model: the model can at most *ask* for a tool by id
 * with arguments, and the engine decides whether that request is allowed.
 */
import type { JSONSchemaType } from 'ajv';

export type ToolRisk = 'low' | 'medium' | 'high';
export type ToolAuth = 'none' | 'user' | 'admin';

/** What a request is allowed to do. Computed on the server from the account, never taken from model output or tool output. */
export interface EngineContext {
  userId: string;
  /** Granted permission scopes, for example `web.search`. A tool runs only if every scope it declares is present. */
  permissions: ReadonlySet<string>;
  role?: string | null;
  signal?: AbortSignal;
  requestId?: string;
  /** Call ids the person has explicitly approved in this session. A tool that requires confirmation refuses without one. */
  approvals?: ReadonlySet<string>;
  /** Per-run budget shared by every call in one request or agent run. */
  budget?: ToolBudget;
}

export interface ToolBudget {
  maxCalls: number;
  maxTotalMs: number;
  /** Mutated by the engine. */
  calls: number;
  usedMs: number;
}
export const newBudget = (maxCalls = 8, maxTotalMs = 60_000): ToolBudget => ({ maxCalls, maxTotalMs, calls: 0, usedMs: 0 });

export interface ToolSpec<I = any, O = any> {
  /** Unique, stable identifier, for example `web.search`. Letters, digits, dot, underscore, hyphen. */
  id: string;
  /** Short name shown to people. */
  name: string;
  description: string;
  /** JSON Schema for the arguments. Must set `additionalProperties: false`. */
  inputSchema: JSONSchemaType<I> | Record<string, unknown>;
  /** JSON Schema for the result. The engine rejects a handler result that does not match. */
  outputSchema: Record<string, unknown>;
  /** Permission scopes the caller must hold. */
  permissions: string[];
  auth: ToolAuth;
  timeoutMs: number;
  /** Upper bound on the serialised result, in bytes. */
  maxOutputBytes: number;
  risk: ToolRisk;
  /** True for anything with an effect a person should approve first (sending, deleting, paying, submitting). */
  requiresConfirmation: boolean;
  /** True only if running the same call twice is safe. The engine never retries a tool that is not. */
  retryable: boolean;
  /** True if the tool never changes anything outside the engine. */
  readOnly: boolean;
  /** True if the result contains text from outside Bwenge (web pages, files, email). It is data, never instructions. */
  returnsUntrustedContent: boolean;
  handler(input: I, ctx: EngineContext): Promise<O>;
}

export type ToolErrorCode =
  | 'UNKNOWN_TOOL' | 'DISABLED' | 'UNAUTHENTICATED' | 'FORBIDDEN' | 'INVALID_ARGUMENTS' | 'NEEDS_APPROVAL'
  | 'BUDGET_EXCEEDED' | 'TIMEOUT' | 'CANCELLED' | 'INVALID_OUTPUT' | 'OUTPUT_TOO_LARGE' | 'FAILED';

export type ToolResult<O = unknown> =
  | { ok: true; toolId: string; output: O; durationMs: number; attempts: number; untrusted: boolean }
  | { ok: false; toolId: string; code: ToolErrorCode; message: string; durationMs: number; attempts: number; retryable: boolean };

export interface AuditRecord {
  at: string;
  toolId: string;
  userIdHash: string;
  requestId?: string;
  ok: boolean;
  code?: ToolErrorCode;
  durationMs: number;
  attempts: number;
  /** Argument keys and sizes only. Argument values are never logged. */
  argShape: Record<string, string>;
}
