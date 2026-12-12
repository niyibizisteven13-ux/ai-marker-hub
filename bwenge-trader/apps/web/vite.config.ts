import { defineConfig, loadEnv, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import { resolve } from 'node:path';
import type { IncomingMessage, ServerResponse } from 'node:http';

const TFS = new Set(['M1', 'M5', 'M15', 'H1', 'H4', 'D1']);
/**
 * Dev and preview server routes. `/api/history` fetches candles from Twelve Data with the key kept HERE, on the server side, so the
 * browser never sees it. `/api/status` only says whether a key is configured. A short cache protects the free plan's daily limit.
 */
function dataApi(key: string | undefined): Plugin {
  const cache = new Map<string, { at: number; body: string }>();
  // The data package is TypeScript source in this workspace, so Vite itself loads it (the config file cannot import it directly).
  const makeHandler = (load: () => Promise<any>) => async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url ?? '/', 'http://x'); const send = (code: number, body: unknown) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
    if (url.pathname === '/api/status') return send(200, { live: !!key });
    if (url.pathname !== '/api/history') return next();
    const tf = url.searchParams.get('tf') ?? '', limit = Math.min(1000, Math.max(10, Number(url.searchParams.get('limit') ?? 500)));
    if (!TFS.has(tf)) return send(400, { error: 'Unknown timeframe.' });
    const k = `${tf}:${limit}`, hit = cache.get(k); if (hit && Date.now() - hit.at < 20_000) { res.setHeader('Content-Type', 'application/json'); return res.end(hit.body); }
    try { const { TwelveDataProvider } = await load(); const candles = await new TwelveDataProvider(key).history({ symbol: 'XAUUSD', timeframe: tf, limit }); const body = JSON.stringify({ candles }); cache.set(k, { at: Date.now(), body }); res.setHeader('Content-Type', 'application/json'); res.end(body); }
    catch (e) { send((e as { code?: string })?.code === 'RATE_LIMIT' ? 429 : 502, { error: e instanceof Error ? e.message : 'Data error' }); }
  };
  return { name: 'bwenge-data-api', configureServer: (s) => { s.middlewares.use(makeHandler(() => s.ssrLoadModule('@bwenge/data'))); }, configurePreviewServer: (s) => { s.middlewares.use(makeHandler(async () => { throw new Error('Live data runs in the dev server or the Bwenge server (Phase 4), not in preview.'); })); } };
}

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, resolve(__dirname, '../..'), ''); // the .env file lives at bwenge-trader/.env
  return { plugins: [react(), dataApi(env.TWELVEDATA_API_KEY || undefined)], server: { host: '127.0.0.1', port: 5174 }, preview: { host: '127.0.0.1', port: 5174 }, build: { chunkSizeWarningLimit: 900 } };
});
