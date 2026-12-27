import { createHash, randomBytes } from 'node:crypto';
import { cleanEmail } from './accounts.js';

/** Sign in with Google: the standard code flow with PKCE. Only the name and the proved email are read. */
export function createGoogle(o: { id: string; secret: string; back: string; fetcher?: typeof fetch; now?: () => number }) {
  const f = o.fetcher ?? fetch, now = o.now ?? Date.now;
  return {
    start(): { url: string; state: string; verifier: string } {
      const state = randomBytes(18).toString('base64url'), verifier = randomBytes(32).toString('base64url'), q = new URLSearchParams({ client_id: o.id, redirect_uri: o.back, response_type: 'code', scope: 'openid email profile', state, code_challenge: createHash('sha256').update(verifier).digest('base64url'), code_challenge_method: 'S256', prompt: 'select_account' });
      return { url: `https://accounts.google.com/o/oauth2/v2/auth?${q}`, state, verifier };
    },
    async finish(code: string, verifier: string): Promise<{ email: string; name?: string } | null> {
      const r = await f('https://oauth2.googleapis.com/token', { method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' }, body: new URLSearchParams({ client_id: o.id, client_secret: o.secret, code, code_verifier: verifier, grant_type: 'authorization_code', redirect_uri: o.back }).toString(), redirect: 'error', signal: AbortSignal.timeout(10_000) }); if (!r.ok) return null;
      // The token came straight from Google over TLS, so its claims are read without checking the signature again, as Google's own guide allows.
      const t = ((await r.json().catch(() => null)) as { id_token?: string } | null)?.id_token; let c: any; try { c = JSON.parse(Buffer.from(String(t).split('.')[1]!, 'base64url').toString('utf8')); } catch { return null; }
      const email = cleanEmail(c?.email); if (!email || c.aud !== o.id || !['https://accounts.google.com', 'accounts.google.com'].includes(c.iss) || !(Number(c.exp) * 1000 > now()) || c.email_verified !== true) return null;
      return { email, ...(typeof c.name === 'string' ? { name: c.name.slice(0, 60) } : {}) };
    },
  };
}
export type Google = ReturnType<typeof createGoogle>;
