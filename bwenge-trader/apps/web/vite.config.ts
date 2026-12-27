import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import type { IncomingMessage, ServerResponse } from 'node:http';

const TFS = new Set(['M1', 'M5', 'M15', 'H1', 'H4', 'D1']);
/** Dev server routes: `/api/history` gives real candles from the public feed (no key), with a short cache; `/api/status` says live data is there. */
function dataApi(): Plugin {
  let feed: any; const cache = new Map<string, { at: number; body: string }>();
  // The data package is TypeScript source in this workspace, so Vite itself loads it (the config file cannot import it directly).
  const makeHandler = (load: () => Promise<any>) => async (req: IncomingMessage, res: ServerResponse, next: () => void) => {
    const url = new URL(req.url ?? '/', 'http://x'); const send = (code: number, body: unknown) => { res.statusCode = code; res.setHeader('Content-Type', 'application/json'); res.setHeader('Cache-Control', 'no-store'); res.end(JSON.stringify(body)); };
    if (url.pathname === '/api/status') return send(200, { live: process.env.LIVE_DATA !== 'off' });
    if (url.pathname !== '/api/history') return next();
    const tf = url.searchParams.get('tf') ?? '', limit = Math.min(1000, Math.max(10, Number(url.searchParams.get('limit') ?? 500)));
    if (process.env.LIVE_DATA === 'off') return send(503, { error: 'Live data is off.' });
    if (!TFS.has(tf)) return send(400, { error: 'Unknown timeframe.' });
    const k = `${url.searchParams.get('symbol')}:${tf}:${limit}`, hit = cache.get(k); if (hit && Date.now() - hit.at < 20_000) { res.setHeader('Content-Type', 'application/json'); return res.end(hit.body); }
    try { const { HyperliquidProvider, isSymbolId } = await load(), sym = url.searchParams.get('symbol') ?? 'XAUUSD'; if (!isSymbolId(sym)) return send(400, { error: 'Unknown symbol.' }); feed ??= new HyperliquidProvider(); const candles = await feed.history({ symbol: sym, timeframe: tf, limit }, 'now'); const body = JSON.stringify({ candles }); cache.set(k, { at: Date.now(), body }); res.setHeader('Content-Type', 'application/json'); res.end(body); }
    catch (e) { send((e as { code?: string })?.code === 'RATE_LIMIT' ? 429 : 502, { error: e instanceof Error ? e.message : 'Data error' }); }
  };
  return { name: 'bwenge-data-api', configureServer: (s) => { s.middlewares.use(makeHandler(() => s.ssrLoadModule('@bwenge/data'))); }, configurePreviewServer: (s) => { s.middlewares.use(makeHandler(async () => { throw new Error('Live data runs in the dev server or the Bwenge server (Phase 4), not in preview.'); })); } };
}

/** The list of files that make the app, so the service worker can keep all of them on the device (`public/sw.js`). Alphabets the app does not use are left out. */
const shellList = (): Plugin => ({ name: 'bwenge-shell-list', apply: 'build', generateBundle(_, bundle) {
  const all = Object.values(bundle), entry = all.find((x) => x.type === 'chunk' && x.isEntry && x.name === 'index')!.fileName, files = all.map((x) => x.fileName).filter((f) => !/\/welcome-/.test(f)).filter((f) => /\.(js|css)$/.test(f) || /geist(-mono)?-latin-wght.*\.woff2$/.test(f)).sort();
  this.emitFile({ type: 'asset', fileName: 'shell.json', source: JSON.stringify({ entry: `/${entry}`, files: [...files.map((f) => `/${f}`), '/icon.svg', '/icon-192.png', '/manifest.webmanifest'] }) });
} });

export default defineConfig({ plugins: [react(), dataApi(), shellList()], server: { host: '127.0.0.1', port: 5174 }, preview: { host: '127.0.0.1', port: 5174 }, build: { chunkSizeWarningLimit: 900, rollupOptions: { input: { index: 'index.html', /** The front page for visitors: a few kilobytes of its own, without the app. */ welcome: 'welcome.html' } } } });
