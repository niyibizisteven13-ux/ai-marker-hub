import { normalizeError, type ErrorCategory } from './providers/types.js';
import { AiPausedError, isAiPaused } from '../billing/aiKillSwitch.js';

interface ChatFailureDetails {
  code: string;
  message: string;
  status?: number;
  timeout: boolean;
  timeoutKind?: string;
  errorType: string;
  networkCode?: string;
  /** Provider-neutral failure category (additive field; `code` keeps its existing values). */
  category: ErrorCategory | 'CONTEXT_RETRIEVAL_FAILED' | 'AI_UNAVAILABLE';
  /** Whether trying again later may succeed. */
  retryable: boolean;
  /** A short, credential-free reason for the server log only. Never sent to the browser. */
  detail?: string;
}

/** One line of the underlying error, with anything that looks like a credential removed. */
export function failureDetail(error: unknown): string {
  const raw = typeof (error as { message?: unknown })?.message === 'string' ? (error as { message: string }).message : '';
  return raw.replace(/\s+/g, ' ').replace(/(bearer\s+)[a-z0-9._~+\/=-]+/gi, '$1[redacted]').replace(/((?:api[_-]?key|token|secret|password)[=:]\s*)\S+/gi, '$1[redacted]').slice(0, 160);
}

export function describeChatFailure(error: unknown): ChatFailureDetails {
  const err = error as {
    code?: unknown;
    status?: unknown;
    timeout?: unknown;
    timeoutKind?: unknown;
    name?: unknown;
    message?: unknown;
  } | null;
  // Stopped by the admin "Pause AI" switch: say so plainly instead of reporting a provider failure.
  if (error instanceof AiPausedError || isAiPaused()) {
    return { code: 'AI_PAUSED', message: new AiPausedError().message, timeout: false, errorType: 'AiPausedError', category: 'AI_UNAVAILABLE', retryable: true };
  }
  if(err?.code==='IFA_PREMIUM_REQUIRED')return {code:'IFA_PREMIUM_REQUIRED',category:'INVALID_REQUEST',message:'This request needs a premium model. IFA answers everyday text questions and supported local tools without using credits. For this message you can choose Haiku 5.5, which uses credits, or see /upgrade.',status:400,timeout:false,errorType:'ProviderError',retryable:false};
  if(err?.code==='IFA_CONTEXT_FULL')return {code:'IFA_CONTEXT_FULL',category:'INVALID_REQUEST',message:'IFA’s current context window is full. Start a new conversation or shorten the request.',status:400,timeout:false,errorType:'ProviderError',retryable:false};
  const status = typeof err?.status === 'number' ? err.status : undefined;
  const timeout = err?.timeout === true || /timeout|timed out/i.test(String(err?.message || ''));
  // The local IFA adapter's own messages ("IFA is offline", "Expected IFA model is not loaded", "IFA: fetch failed", ...): the model server did
  // not answer. That is not a timeout, a credit problem or a busy queue, so say what it is and that nothing was spent.
  if (!timeout && status !== 429 && typeof err?.message === 'string' && /^(?:Expected )?IFA\b/.test(err.message)) {
    return {
      code: 'IFA_UNAVAILABLE', category: 'MODEL_UNAVAILABLE', retryable: true, status: 503, timeout: false,
      errorType: typeof err?.name === 'string' ? err.name : 'Error', detail: failureDetail(error),
      message: 'IFA (the local model) is not available right now, so nothing was generated and no credits were used. It may be restarting: try again in a minute. For this message you can also choose Haiku 5.5, which uses credits.',
    };
  }
  const unavailable = err?.code === 'AI_UNAVAILABLE';
  const contextFailure = err?.code === 'CONTEXT_RETRIEVAL_FAILED';
  const code = contextFailure
    ? 'CONTEXT_RETRIEVAL_FAILED'
    : unavailable
      ? 'AI_UNAVAILABLE'
    : timeout
      ? 'AI_UPSTREAM_TIMEOUT'
      : status === 401 || status === 403
        ? 'AI_UPSTREAM_AUTH_FAILED'
        : 'AI_UPSTREAM_FAILED';
  const rawNetworkCode = typeof err?.code === 'string' ? err.code : undefined;
  const networkCode = rawNetworkCode && /^[A-Z0-9_]{1,32}$/.test(rawNetworkCode) && !unavailable && !contextFailure
    ? rawNetworkCode
    : undefined;

  const normalized = normalizeError(error);
  const category = contextFailure ? 'CONTEXT_RETRIEVAL_FAILED' : unavailable ? 'AI_UNAVAILABLE' : normalized.category;
  const transient = ['PROVIDER_BUSY', 'RATE_LIMITED', 'PROVIDER_TIMEOUT', 'NETWORK_ERROR', 'CONTEXT_RETRIEVAL_FAILED'].includes(category);

  return {
    code,
    category,
    retryable: transient,
    message: contextFailure
      ? 'Knowledge context could not be loaded. Please retry your request.'
      : category === 'PROVIDER_BUSY' || category === 'RATE_LIMITED'
        ? 'Bwenge is handling a lot of requests right now. Please try again in a moment.'
        : 'Bwenge could not complete your request. Please try again.',
    status,
    timeout,
    timeoutKind: typeof err?.timeoutKind === 'string' ? err.timeoutKind : undefined,
    errorType: typeof err?.name === 'string' ? err.name : 'Error',
    networkCode,
    detail: failureDetail(error),
  };
}
