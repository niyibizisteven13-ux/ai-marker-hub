// Safety check: the analysis packages must never contain order-placing code or broker credentials.
// Bwenge's core produces SIGNALS ONLY. (Any future click-to-trade feature lives in its own app, behind its own review.)
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const FORBIDDEN = [
  /\b(place|submit|create|send|new)_?Order\b/i, /\bOrderSend\b/, /\border_send\b/i, /\/orders?\b/i, /\bclosePosition\b/i,
  // MetaTrader's own ways to trade: the add-on may look, never touch.
  /\b(CTrade|MqlTradeRequest|OrderSendAsync|PositionClose|PositionModify|PositionOpen|TRADE_ACTION_\w+)\b/, /Trade[\\/]Trade\.mqh/i,
  /\b(BROKER|MT5|OANDA|ALPACA|IB|IBKR)_?(API_?)?(KEY|SECRET|PASSWORD|TOKEN|LOGIN)\b/i,
];
const hits = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.git')) continue;
    const p = join(dir, name); const st = statSync(p);
    if (st.isDirectory()) { walk(p); continue; }
    if (!/\.(ts|tsx|js|mjs|json|md|mq5|mqh)$/.test(name) || name === 'pnpm-lock.yaml') continue;
    const rel = relative(root, p).replaceAll('\\', '/');
    readFileSync(p, 'utf8').split('\n').forEach((line, i) => { for (const re of FORBIDDEN) if (re.test(line)) hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`); });
  }
};
for (const d of ['packages', 'apps/web', 'apps/extension/src', 'apps/server']) { try { walk(join(root, d)); } catch { /* folder not created yet */ } }
if (hits.length) { console.error('Order-placing code or broker credentials found:\n' + hits.join('\n')); process.exit(1); }
console.log('ok: packages/, apps/web, the server, the extension and the MetaTrader add-on contain no order placing and no broker credentials');
