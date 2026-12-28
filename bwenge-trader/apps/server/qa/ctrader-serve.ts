// The real app and the real cTrader connector against the stand-in account, for apps/web/qa/ctrader-qa.cjs. `POST /pretend` changes what the stand-in does.
import { createServer } from 'node:http';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { createApp } from '../src/app.js';
import { createBroker } from '../src/broker.js';
import { createCtrader } from '../src/ctrader.js';
import { pretendCtrader } from './ctraderPretend.js';

const port = Number(process.env.PORT || 5190), dir = mkdtempSync(join(tmpdir(), 'ctqa-')), w = pretendCtrader({ live: process.env.LIVE === '1' }), broker = createBroker({ file: join(dir, 'broker.json'), calls: () => [] });
const at = Date.now(); [42, -18, 65, -21, 30, 12, -25, 71].forEach((g, i) => w.S.deals.push({ id: i + 1, order: i + 1, position: 900 + i, filled: 500, symbol: i % 3 ? 41 : 1, time: at - (i + 1) * 86_400_000, price: 4000, side: i % 2 ? 1 : 2, status: 2, closed: { entry: 3990, gross: g * 100, commission: -60, swap: 0, volume: 500, digits: 2 } }));
const ctrader = createCtrader({ id: 'app', secret: 'top-secret', back: `http://127.0.0.1:${port}/broker/ctrader/back`, file: join(dir, 'ctrader.json'), broker, dial: w.dial, fetcher: w.fetcher, answerMs: 2500, log: console.log });
const app = createApp({ webRoot: resolve(import.meta.dirname, '../../web/dist'), login: { user: 'me', password: 'a-long-password' }, broker, ctrader } as Parameters<typeof createApp>[0]);
createServer((q, r) => { if (q.url === '/pretend') { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { const j = JSON.parse(b); Object.assign(w.S, j.set ?? {}); if (j.quote) w.quote(j.quote[0], j.quote[1]); if (j.end) { w.S.access = 'gone'; w.S.refresh = 'gone'; w.all(2147, { accounts: [7] }); } r.end(JSON.stringify({ entered: w.S.got.filter((g) => g.type === 2106).length, open: [...w.S.positions.values()] })); }); return; } void app(q, r); }).listen(port, '127.0.0.1', () => console.log(`ready ${port}`));
