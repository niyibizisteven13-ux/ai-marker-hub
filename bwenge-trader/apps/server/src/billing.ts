import { createHash } from 'node:crypto';
import type { Billing } from './app.js';

/** Talks to the main Bwenge site (server to server) so AI answers use each user's plan and credits. If the site cannot be reached the AI stays off for that user: nothing is ever given away for free by accident. */
/** Where a person goes to renew when their credits are used up. This is the public address, never the internal one the server calls (which may be 127.0.0.1). */
export const RENEW_URL = 'https://bwenge.space/upgrade?renew=1';
export function createBilling(o: { secret: string; baseUrl: string; fetcher?: typeof fetch; renewUrl?: string }): Billing {
  const f = o.fetcher ?? fetch, key = createHash('sha256').update(`trader-billing|${o.secret}`).digest('hex'), base = o.baseUrl.replace(/\/$/, '');
  const call = async <T>(path: string, body: object): Promise<{ status: number; json: T | null }> => {
    const r = await f(`${base}/api/internal/trader/${path}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-trader-key': key }, body: JSON.stringify(body), redirect: 'manual', signal: AbortSignal.timeout(8000) });
    // A redirect would turn this POST into a GET (and could send the key elsewhere), so it is an error, with a clear hint in the log.
    if (r.status >= 300 && r.status < 400) { console.warn(`[billing] ${base}/api/internal/trader/${path} redirected to ${r.headers.get('location') ?? '?'}. Set BWENGE_INTERNAL_URL to the main app's own address (for example http://127.0.0.1:5000).`); throw new Error('billing redirected'); }
    return { status: r.status, json: (await r.json().catch(() => null)) as T | null };
  };
  const renew = o.renewUrl || RENEW_URL;
  return {
    async check(userId) {
      const { status, json } = await call<{ allowed?: boolean; status?: number; error?: string; upgradeUrl?: string }>('check', { userId });
      if (json?.allowed) return { ok: true };
      if (status === 404) return { ok: false, status: 403, error: json?.error ?? 'Unknown Bwenge account.' };
      if (!json) throw new Error('billing unavailable');
      return { ok: false, status: json.status ?? 402, error: json.error ?? 'You have used your credits.', upgradeUrl: renew };
    },
    async charge(userId, u) { const { json } = await call<{ credits?: number }>('charge', { userId, model: u.model, inputTokens: u.input, outputTokens: u.output }); return typeof json?.credits === 'number' ? json.credits : null; },
    async me(userId) { const { json } = await call<{ plan: string; wallet: number; dayUsed: number; dayLimit: number | null; plans?: Array<{ name: string; rwf: number }> }>('me', { userId }); return json && typeof json.plan === 'string' ? json : null; },
  };
}
