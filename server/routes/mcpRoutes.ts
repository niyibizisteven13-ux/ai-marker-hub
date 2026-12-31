import { Router, type Request, type Response, type NextFunction } from 'express';
import logger from '../utils/logger.js';
import { createMcpHandler, type McpPrompt, type McpTool } from '../services/mcp/protocol.js';
import { createMcpOAuth, memoryStore, OAuthError, type McpOAuthStore } from '../services/mcp/oauth.js';

export const mcpConnectorEnabled = (env = process.env) => env.MCP_CONNECTOR_ENABLED === 'on';

/** Tiny fixed-window limiter (per key). The connector is low volume; this stops a runaway client, not an attacker farm. */
function limiter(max: number, windowMs: number) {
  const hits = new Map<string, { n: number; reset: number }>();
  return (key: string, now = Date.now()): boolean => {
    if (hits.size > 5000) for (const [k, v] of hits) if (v.reset < now) hits.delete(k);
    const h = hits.get(key);
    if (!h || h.reset < now) { hits.set(key, { n: 1, reset: now + windowMs }); return true; }
    return ++h.n <= max;
  };
}

export interface McpRouteDeps { store: McpOAuthStore; tools: McpTool[]; prompts?: McpPrompt[]; issuer: string; appUrl: string; extraRedirects?: string[] }

/** Public endpoints: discovery, registration, authorize, token, revoke and /mcp itself. Mount at the site root. */
export function createMcpPublicRouter(deps: McpRouteDeps) {
  const oauth = createMcpOAuth(deps.store, { issuer: deps.issuer, extraRedirects: deps.extraRedirects });
  const handle = createMcpHandler(deps.tools, { name: 'makdive', version: '1.1.0' }, deps.prompts ?? []);
  const r = Router();
  const mcpLimit = limiter(120, 60_000); const authLimit = limiter(30, 60_000);
  const metaUrl = `${deps.issuer.replace(/\/$/, '')}/.well-known/oauth-protected-resource`;

  const oauthFail = (res: Response, e: unknown) => {
    if (e instanceof OAuthError) return res.status(e.status).json({ error: e.code, error_description: e.message });
    logger.error('[mcp] oauth failure', { errorType: (e as Error)?.name });
    return res.status(500).json({ error: 'server_error' });
  };
  const limited = (req: Request, res: Response, next: NextFunction) => authLimit(req.ip ?? 'x') ? next() : res.status(429).json({ error: 'temporarily_unavailable' });
  res_noStore(r);

  r.get(['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp'], (_req, res) => res.json(oauth.metadata.protectedResource()));
  r.get('/.well-known/oauth-authorization-server', (_req, res) => res.json(oauth.metadata.authorizationServer()));

  r.post('/oauth/register', limited, async (req, res) => { try { res.status(201).json(await oauth.register(req.body ?? {})); } catch (e) { oauthFail(res, e); } });

  r.get('/oauth/authorize', limited, async (req, res) => {
    try {
      const out: any = await oauth.startAuthorization(req.query as Record<string, unknown>);
      if (out.redirectError) {
        const e = out.redirectError; const u = new URL(e.redirectUri);
        u.searchParams.set('error', e.error); u.searchParams.set('error_description', e.description); if (e.state) u.searchParams.set('state', e.state);
        u.searchParams.set('iss', deps.issuer.replace(/\/$/, ''));
        return res.redirect(302, u.toString());
      }
      return res.redirect(302, `${deps.appUrl.replace(/\/$/, '')}/connect-claude?request=${encodeURIComponent(out.requestId)}`);
    } catch (e) {
      // The client or redirect is not trusted, so show a plain page instead of redirecting.
      res.status(400).type('text/plain').send(e instanceof OAuthError ? `Cannot connect: ${e.message}` : 'Cannot connect.');
    }
  });

  r.post('/oauth/token', limited, async (req, res) => { try { res.json(await oauth.token(req.body ?? {})); } catch (e) { oauthFail(res, e); } });
  r.post('/oauth/revoke', limited, async (req, res) => { try { if (typeof req.body?.token === 'string') await oauth.revoke(req.body.token); } catch { /* always 200 */ } res.status(200).end(); });

  r.get('/mcp', (_req, res) => res.status(405).set('Allow', 'POST').end());
  r.post('/mcp', async (req, res) => {
    const unauthorized = () => res.status(401).set('WWW-Authenticate', `Bearer resource_metadata="${metaUrl}"`).json({ error: 'unauthorized' });
    const h = req.get('authorization') ?? '';
    const who = h.startsWith('Bearer ') ? await oauth.authenticate(h.slice(7).trim()).catch(() => null) : null;
    if (!who) return unauthorized();
    if (!mcpLimit(who.tokenId)) return res.status(429).set('Retry-After', '30').json({ error: 'rate_limited' });
    const body = req.body;
    const out = await handle(body, { userId: who.userId, scopes: who.scopes });
    const m = Array.isArray(body) ? null : (body as { method?: string; params?: { name?: string } });
    if (m?.method === 'tools/call') logger.info('[mcp] tool call', { tool: String(m.params?.name ?? '').slice(0, 60), token: who.tokenId });
    return out.body === null ? res.status(out.status).end() : res.status(out.status).json(out.body);
  });
  return r;
}

function res_noStore(r: Router) { r.use((_req, res, next) => { res.setHeader('Cache-Control', 'no-store'); next(); }); }

/** Signed-in user endpoints (mount behind requireAuth): the consent step and the connected-apps list. */
export function createMcpAccountRouter(deps: Pick<McpRouteDeps, 'store' | 'issuer' | 'extraRedirects'>) {
  const oauth = createMcpOAuth(deps.store, { issuer: deps.issuer, extraRedirects: deps.extraRedirects });
  const userIdOf = (req: Request): string => (req as any).user?.userId;
  const r = Router();
  const fail = (res: Response, e: unknown) => e instanceof OAuthError ? res.status(e.status).json({ error: e.code, message: e.message }) : res.status(500).json({ error: 'server_error' });
  r.get('/request/:id', async (req, res) => { try { res.json(await oauth.describeRequest(String(req.params.id))); } catch (e) { fail(res, e); } });
  r.post('/request/:id/decision', async (req, res) => { try { res.json(await oauth.decide(String(req.params.id), userIdOf(req), req.body?.approve === true)); } catch (e) { fail(res, e); } });
  r.get('/connections', async (req, res) => res.json({ connections: (await oauth.listConnections(userIdOf(req))).map((t) => ({ id: t.id, scope: t.scope, createdAt: t.createdAt, lastUsedAt: t.lastUsedAt })) }));
  r.delete('/connections/:id', async (req, res) => { (await oauth.revokeConnection(String(req.params.id), userIdOf(req))) ? res.status(204).end() : res.status(404).json({ error: 'not_found' }); });
  return r;
}

export { memoryStore };
