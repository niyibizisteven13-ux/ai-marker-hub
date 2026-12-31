import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/**
 * OAuth 2.1 authorization server for the Makdive connector: authorization code + PKCE (S256 only), public clients,
 * dynamic client registration, rotating refresh tokens. Secrets are random 256-bit values and only their SHA-256 is stored.
 *
 * The browser consent step is done by a signed-in Makdive user in the web app: /oauth/authorize only records the request
 * and sends the browser to the app, so this module never handles passwords or session cookies.
 */

export const ACCESS_TTL_MS = 60 * 60_000;
export const REFRESH_TTL_MS = 30 * 24 * 60 * 60_000;
export const REQUEST_TTL_MS = 10 * 60_000;
export const CODE_TTL_MS = 5 * 60_000;
export const SUPPORTED_SCOPES = ['assignments:read', 'exams:mark', 'notebooks:use'] as const;
const MAX_CLIENTS_PER_HOUR = 60;

export interface McpClient { id: string; name: string; redirectUris: string[]; createdAt: Date }
export interface AuthRequest { id: string; clientId: string; redirectUri: string; state: string | null; codeChallenge: string; scope: string; resource: string | null;
  expiresAt: Date; userId: string | null; codeHash: string | null; codeExpiresAt: Date | null; usedAt: Date | null }
export interface McpTokenRow { id: string; userId: string; clientId: string; accessHash: string; refreshHash: string; scope: string; accessExpiresAt: Date; refreshExpiresAt: Date; revokedAt: Date | null; createdAt: Date; lastUsedAt: Date | null }

export interface McpOAuthStore {
  createClient(c: McpClient): Promise<void>;
  getClient(id: string): Promise<McpClient | null>;
  countClientsSince(d: Date): Promise<number>;
  saveRequest(r: AuthRequest): Promise<void>;
  getRequest(id: string): Promise<AuthRequest | null>;
  getRequestByCodeHash(h: string): Promise<AuthRequest | null>;
  updateRequest(id: string, patch: Partial<AuthRequest>): Promise<void>;
  /** Marks the code used only if it was not used already. True when this call used it. */
  consumeCode(id: string): Promise<boolean>;
  saveToken(t: McpTokenRow): Promise<void>;
  getTokenByAccessHash(h: string): Promise<McpTokenRow | null>;
  getTokenByRefreshHash(h: string): Promise<McpTokenRow | null>;
  /** Replaces the token's secrets only if its refresh hash still equals `expectedRefreshHash` (single use). */
  rotateToken(id: string, expectedRefreshHash: string, next: Pick<McpTokenRow, 'accessHash' | 'refreshHash' | 'accessExpiresAt' | 'refreshExpiresAt'>): Promise<boolean>;
  revokeToken(id: string, userId?: string): Promise<boolean>;
  revokeAllForClient(userId: string, clientId: string): Promise<void>;
  listTokens(userId: string): Promise<McpTokenRow[]>;
  touchToken(id: string, at: Date): Promise<void>;
}

export class OAuthError extends Error {
  constructor(public code: string, message: string, public status = 400) { super(message); }
}

const sha = (s: string) => createHash('sha256').update(s).digest('hex');
const secret = (prefix: string) => `${prefix}_${randomBytes(32).toString('base64url')}`;
const id = () => randomBytes(16).toString('hex');
const eq = (a: string, b: string) => a.length === b.length && timingSafeEqual(Buffer.from(a), Buffer.from(b));

const DEFAULT_REDIRECTS = [
  'https://claude.ai/api/mcp/auth_callback', 'https://claude.com/api/mcp/auth_callback',
  // ChatGPT's shared callback (used because this server returns `iss`, RFC 9207).
  'https://chatgpt.com/connector_platform_oauth_redirect', 'https://chat.openai.com/connector_platform_oauth_redirect',
];
/** ChatGPT also registers a callback of its own for each connector. */
const CHATGPT_PER_CONNECTOR = [/^https:\/\/(chatgpt\.com|chat\.openai\.com)\/connector\/oauth\/[A-Za-z0-9_-]{1,80}$/, /^https:\/\/(chatgpt\.com|chat\.openai\.com)\/aip\/[A-Za-z0-9_-]{1,80}\/oauth\/callback$/];
/** Redirect URIs a client may register: Claude's callbacks, plus loopback for desktop tools. Others need an explicit allowlist entry. */
export function redirectAllowed(uri: string, extra: string[] = []): boolean {
  let u: URL;
  try { u = new URL(uri); } catch { return false; }
  if (u.hash || u.username || u.password) return false;
  if ([...DEFAULT_REDIRECTS, ...extra].includes(u.origin + u.pathname) && u.protocol === 'https:' && !u.search) return true;
  if (u.protocol === 'https:' && !u.search && CHATGPT_PER_CONNECTOR.some((re) => re.test(u.origin + u.pathname))) return true;
  return u.protocol === 'http:' && (u.hostname === '127.0.0.1' || u.hostname === 'localhost' || u.hostname === '[::1]');
}

export function cleanScope(requested: string | undefined | null): string {
  // offline_access only asks for a refresh token, which is always issued; it is accepted and not stored.
  const asked = (requested ?? '').split(/\s+/).filter((x) => x && x !== 'offline_access');
  if (!asked.length) return SUPPORTED_SCOPES.join(' ');
  const bad = asked.filter((s) => !(SUPPORTED_SCOPES as readonly string[]).includes(s));
  if (bad.length) throw new OAuthError('invalid_scope', 'Unsupported scope.');
  return [...new Set(asked)].join(' ');
}

export function createMcpOAuth(store: McpOAuthStore, opts: { issuer: string; extraRedirects?: string[]; now?: () => Date }) {
  const now = () => (opts.now ?? (() => new Date()))();
  const resource = `${opts.issuer.replace(/\/$/, '')}/mcp`;

  return {
    resource,
    metadata: {
      protectedResource: () => ({ resource, authorization_servers: [opts.issuer.replace(/\/$/, '')], bearer_methods_supported: ['header'], scopes_supported: [...SUPPORTED_SCOPES, 'offline_access'] }),
      authorizationServer: () => { const b = opts.issuer.replace(/\/$/, ''); return {
        issuer: b, authorization_endpoint: `${b}/oauth/authorize`, token_endpoint: `${b}/oauth/token`, registration_endpoint: `${b}/oauth/register`, revocation_endpoint: `${b}/oauth/revoke`,
        response_types_supported: ['code'], grant_types_supported: ['authorization_code', 'refresh_token'], code_challenge_methods_supported: ['S256'],
        token_endpoint_auth_methods_supported: ['none'], scopes_supported: [...SUPPORTED_SCOPES, 'offline_access'], authorization_response_iss_parameter_supported: true }; },
    },

    async register(body: { client_name?: unknown; redirect_uris?: unknown }) {
      const uris = Array.isArray(body.redirect_uris) ? body.redirect_uris.filter((u): u is string => typeof u === 'string') : [];
      if (!uris.length || uris.length > 5 || uris.length !== (body.redirect_uris as unknown[]).length) throw new OAuthError('invalid_redirect_uri', 'Provide 1 to 5 redirect URIs.');
      if (!uris.every((u) => redirectAllowed(u, opts.extraRedirects))) throw new OAuthError('invalid_redirect_uri', 'Redirect URI not allowed.');
      if (await store.countClientsSince(new Date(now().getTime() - 3_600_000)) >= MAX_CLIENTS_PER_HOUR) throw new OAuthError('temporarily_unavailable', 'Too many registrations. Try again later.', 429);
      const name = (typeof body.client_name === 'string' ? body.client_name : 'MCP client').replace(/[^\p{L}\p{N} ._-]/gu, '').trim().slice(0, 60) || 'MCP client';
      const c: McpClient = { id: `bwc_${id()}`, name, redirectUris: uris, createdAt: now() };
      await store.createClient(c);
      return { client_id: c.id, client_name: c.name, redirect_uris: c.redirectUris, token_endpoint_auth_method: 'none', grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'] };
    },

    /** Validates the authorize request and stores it. Errors about the client or redirect are shown to the user, never redirected. */
    async startAuthorization(q: Record<string, unknown>) {
      const str = (k: string) => (typeof q[k] === 'string' ? (q[k] as string) : '');
      const client = await store.getClient(str('client_id'));
      if (!client) throw new OAuthError('invalid_client', 'Unknown application.');
      const redirectUri = str('redirect_uri');
      if (!client.redirectUris.includes(redirectUri)) throw new OAuthError('invalid_request', 'Redirect URI does not match the registration.');
      const state = str('state') || null;
      const fail = (error: string, description: string) => ({ redirectError: { redirectUri, state, error, description } });
      if (str('response_type') !== 'code') return fail('unsupported_response_type', 'Only code is supported.');
      const challenge = str('code_challenge');
      if (str('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) return fail('invalid_request', 'PKCE with S256 is required.');
      let scope: string;
      try { scope = cleanScope(str('scope')); } catch { return fail('invalid_scope', 'Unsupported scope.'); }
      const res = str('resource');
      if (res && res.replace(/\/$/, '') !== resource) return fail('invalid_target', 'Unknown resource.');
      const r: AuthRequest = { id: id(), clientId: client.id, redirectUri, state, codeChallenge: challenge, scope, resource: res || null, expiresAt: new Date(now().getTime() + REQUEST_TTL_MS), userId: null, codeHash: null, codeExpiresAt: null, usedAt: null };
      await store.saveRequest(r);
      return { requestId: r.id };
    },

    async describeRequest(requestId: string) {
      const r = await store.getRequest(requestId);
      if (!r || r.expiresAt < now() || r.codeHash) throw new OAuthError('invalid_request', 'This request has expired. Start again from Claude.', 404);
      const c = await store.getClient(r.clientId);
      return { clientName: c?.name ?? 'Unknown application', scopes: r.scope.split(' ') };
    },

    /** Called by the signed-in user's decision. Returns where to send the browser. */
    async decide(requestId: string, userId: string, approve: boolean) {
      const r = await store.getRequest(requestId);
      if (!r || r.expiresAt < now() || r.codeHash || r.usedAt) throw new OAuthError('invalid_request', 'This request has expired. Start again from Claude.', 404);
      const to = new URL(r.redirectUri);
      if (r.state) to.searchParams.set('state', r.state);
      to.searchParams.set('iss', opts.issuer.replace(/\/$/, ''));
      if (!approve) { to.searchParams.set('error', 'access_denied'); await store.updateRequest(r.id, { usedAt: now() }); return { redirectTo: to.toString() }; }
      const code = secret('bwcode');
      await store.updateRequest(r.id, { userId, codeHash: sha(code), codeExpiresAt: new Date(now().getTime() + CODE_TTL_MS) });
      to.searchParams.set('code', code);
      return { redirectTo: to.toString() };
    },

    async token(form: Record<string, unknown>) {
      const str = (k: string) => (typeof form[k] === 'string' ? (form[k] as string) : '');
      const grant = str('grant_type');
      const issue = async (userId: string, clientId: string, scope: string, replaceId?: string, expectedRefresh?: string) => {
        const access = secret('bwa'); const refresh = secret('bwr');
        const t = { accessHash: sha(access), refreshHash: sha(refresh), accessExpiresAt: new Date(now().getTime() + ACCESS_TTL_MS), refreshExpiresAt: new Date(now().getTime() + REFRESH_TTL_MS) };
        if (replaceId) { if (!(await store.rotateToken(replaceId, expectedRefresh!, t))) throw new OAuthError('invalid_grant', 'Refresh token already used.'); }
        else await store.saveToken({ id: id(), userId, clientId, scope, revokedAt: null, createdAt: now(), lastUsedAt: null, ...t });
        return { access_token: access, token_type: 'Bearer', expires_in: ACCESS_TTL_MS / 1000, refresh_token: refresh, scope };
      };

      if (grant === 'authorization_code') {
        const code = str('code'); const verifier = str('code_verifier');
        if (!code || !/^[A-Za-z0-9._~-]{43,128}$/.test(verifier)) throw new OAuthError('invalid_request', 'Missing code or verifier.');
        const r = await store.getRequestByCodeHash(sha(code));
        if (!r || !r.userId || !r.codeExpiresAt) throw new OAuthError('invalid_grant', 'Invalid code.');
        // Single use: take the code first, so a replay can never mint a second token.
        if (!(await store.consumeCode(r.id))) { await store.revokeAllForClient(r.userId, r.clientId); throw new OAuthError('invalid_grant', 'Code already used.'); }
        if (r.codeExpiresAt < now()) throw new OAuthError('invalid_grant', 'Code expired.');
        if (str('client_id') !== r.clientId || str('redirect_uri') !== r.redirectUri) throw new OAuthError('invalid_grant', 'Client or redirect mismatch.');
        const expected = createHash('sha256').update(verifier).digest('base64url');
        if (!eq(expected, r.codeChallenge)) throw new OAuthError('invalid_grant', 'PKCE verification failed.');
        return issue(r.userId, r.clientId, r.scope);
      }
      if (grant === 'refresh_token') {
        const rt = str('refresh_token'); const hash = sha(rt);
        const t = rt ? await store.getTokenByRefreshHash(hash) : null;
        if (!t || t.revokedAt || t.refreshExpiresAt < now() || t.clientId !== str('client_id')) throw new OAuthError('invalid_grant', 'Invalid refresh token.');
        return issue(t.userId, t.clientId, t.scope, t.id, hash);
      }
      throw new OAuthError('unsupported_grant_type', 'Unsupported grant type.');
    },

    async revoke(tokenValue: string) {
      const h = sha(tokenValue);
      const t = (await store.getTokenByAccessHash(h)) ?? (await store.getTokenByRefreshHash(h));
      if (t) await store.revokeToken(t.id);
    },

    /** The principal for a bearer token on /mcp, or null. */
    async authenticate(bearer: string): Promise<{ userId: string; scopes: Set<string>; tokenId: string } | null> {
      if (!bearer.startsWith('bwa_') || bearer.length > 200) return null;
      const t = await store.getTokenByAccessHash(sha(bearer));
      if (!t || t.revokedAt || t.accessExpiresAt < now()) return null;
      await store.touchToken(t.id, now());
      return { userId: t.userId, scopes: new Set(t.scope.split(' ')), tokenId: t.id };
    },

    listConnections: (userId: string) => store.listTokens(userId),
    revokeConnection: (tokenId: string, userId: string) => store.revokeToken(tokenId, userId),
  };
}

/** In-memory store for tests and for running without a database. */
export function memoryStore(): McpOAuthStore {
  const clients = new Map<string, McpClient>(); const reqs = new Map<string, AuthRequest>(); const toks = new Map<string, McpTokenRow>();
  return {
    async createClient(c) { clients.set(c.id, c); },
    async getClient(i) { return clients.get(i) ?? null; },
    async countClientsSince(d) { return [...clients.values()].filter((c) => c.createdAt >= d).length; },
    async saveRequest(r) { reqs.set(r.id, { ...r }); },
    async getRequest(i) { return reqs.get(i) ?? null; },
    async getRequestByCodeHash(h) { return [...reqs.values()].find((r) => r.codeHash === h) ?? null; },
    async updateRequest(i, p) { const r = reqs.get(i); if (r) Object.assign(r, p); },
    async consumeCode(i) { const r = reqs.get(i); if (!r || r.usedAt) return false; r.usedAt = new Date(); return true; },
    async saveToken(t) { toks.set(t.id, { ...t }); },
    async getTokenByAccessHash(h) { return [...toks.values()].find((t) => t.accessHash === h) ?? null; },
    async getTokenByRefreshHash(h) { return [...toks.values()].find((t) => t.refreshHash === h) ?? null; },
    async rotateToken(i, expected, n) { const t = toks.get(i); if (!t || t.refreshHash !== expected) return false; Object.assign(t, n); return true; },
    async revokeToken(i, userId) { const t = toks.get(i); if (!t || (userId && t.userId !== userId)) return false; t.revokedAt = new Date(); return true; },
    async revokeAllForClient(u, c) { for (const t of toks.values()) if (t.userId === u && t.clientId === c) t.revokedAt = new Date(); },
    async listTokens(u) { return [...toks.values()].filter((t) => t.userId === u && !t.revokedAt); },
    async touchToken(i, at) { const t = toks.get(i); if (t) t.lastUsedAt = at; },
  };
}
