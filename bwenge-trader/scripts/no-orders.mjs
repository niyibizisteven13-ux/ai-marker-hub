// Safety check. Analysis, AI and signals must never be able to trade, and no broker credentials may live here.
// Orders have one path only: a person confirms in the ticket, the order route takes it, and their own MetaTrader add-on, with trading turned on there, carries it out.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const FORBIDDEN = [
  /\b(place|submit|create|send|new)_?Order\b/i, /\bOrderSend\b/, /\border_send\b/i, /\/orders?\b/i, /\bclosePosition\b/i,
  // MetaTrader's own ways to trade: only in the add-on, checked below.
  /\b(CTrade|MqlTradeRequest|OrderSendAsync|PositionClose|PositionModify|PositionOpen|TRADE_ACTION_\w+)\b/, /Trade[\\/]Trade\.mqh/i,
  /\b(BROKER|MT5|OANDA|ALPACA|IB|IBKR)_?(API_?)?(KEY|SECRET|PASSWORD|TOKEN|LOGIN)\b/i,
];
const ADDON = 'apps/web/public/Fidxtrade.mq5', TRADING = /\b(OrderSend|MqlTradeRequest|TRADE_ACTION_(DEAL|SLTP))\b/;
// The names of the one path itself. Who may use them is checked below.
// A bill for a plan at Binance Pay is called an order too. Only these two addresses, only in the payment file and its test.
const BILL = /'\/v3\/order'|'\/v2\/order\/query'/g, BILLS = ['apps/server/src/pay.ts', 'apps/server/src/money.test.ts'];
const OURS = /\/api\/broker\/order(?=['`])|\.\/orders(?=\.js')/g;
const hits = [];
const walk = (dir) => {
  for (const name of readdirSync(dir)) {
    if (name === 'node_modules' || name === 'dist' || name.startsWith('.git')) continue;
    const p = join(dir, name); const st = statSync(p);
    if (st.isDirectory()) { walk(p); continue; }
    if (!/\.(ts|tsx|js|mjs|json|md|mq5|mqh)$/.test(name) || name === 'pnpm-lock.yaml') continue;
    const rel = relative(root, p).replaceAll('\\', '/');
    readFileSync(p, 'utf8').split('\n').forEach((line, i) => { for (const re of FORBIDDEN) if (re.test((BILLS.includes(rel) ? line.replace(BILL, '') : line).replace(OURS, '')) && !(rel === ADDON && TRADING.test(line))) hits.push(`${rel}:${i + 1}: ${line.trim().slice(0, 120)}`); });
  }
};
for (const d of ['packages', 'apps/web', 'apps/extension/src', 'apps/server']) { try { walk(join(root, d)); } catch { /* folder not created yet */ } }
// The one path, held in place: who may start an order, and what the add-on must check before it sends one.
const read = (p) => readFileSync(join(root, p), 'utf8'), need = (ok, what) => { if (!ok) hits.push(what); };
const src = (dir, out = []) => { for (const n of readdirSync(join(root, dir))) { const p = `${dir}/${n}`; if (n === 'node_modules' || n === 'dist' || n === 'qa' || n === 'public') continue; if (statSync(join(root, p)).isDirectory()) src(p, out); else if (/\.tsx?$/.test(n) && !/\.test\.tsx?$/.test(n)) out.push(p); } return out; };
const all = [...src('apps/server/src'), ...src('apps/web/src'), ...src('apps/extension/src'), ...src('packages')];
for (const [re, only] of [[/broker\.order\(/, 'apps/server/src/app.ts'], [/api\/broker\/order/, 'apps/server/src/app.ts apps/web/src/components/TradeDialog.tsx'], [/\bmakeOrder\b/, 'apps/server/src/orders.ts apps/server/src/broker.ts']]) for (const p of all) if (re.test(read(p)) && !only.split(' ').includes(p)) hits.push(`${p}: only ${only} may start an order (${re})`);
const mq = read(ADDON); need(/input bool\s+AllowTrading\s*= false;/.test(mq), 'the add-on must come with trading off'); need((mq.match(/\bOrderSend\(/g) ?? []).length === 1, 'the add-on must send orders in one place only');
need(/string why = Blocked\(\);\s*if\(why != ""\)/.test(mq.slice(mq.indexOf('void Act('))), 'the add-on must check that trading is on before every order');
if (hits.length) { console.error('The rules for orders are broken:\n' + hits.join('\n')); process.exit(1); }
console.log('ok: only a confirmed ticket can start an order, trading is off by default in the add-on, and there are no broker credentials');
