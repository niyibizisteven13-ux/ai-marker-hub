// Safety check. Analysis, AI and signals must never be able to trade, and no broker credentials may live here.
// Orders start in two ways only. The person's own MetaTrader add-on, with trading turned on there, carries them out, or for the first kind
// alone, the connector for the account they signed in to at cTrader with the permission to trade (ctrader.ts):
// 1. A person confirms in the ticket and the order route takes it.
// 2. The AI bot's buy stops and sell stops, through pending.ts alone, after the owner chose real money and confirmed, and with AllowBot turned on in the add-on.
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Za-z]:)/, '$1');
const FORBIDDEN = [
  /\b(place|submit|create|send|new)_?Order\b/i, /\bOrderSend\b/, /\border_send\b/i, /\/orders?\b/i, /\bclosePosition\b/i,
  // MetaTrader's own ways to trade: only in the add-on, checked below.
  /\b(CTrade|MqlTradeRequest|OrderSendAsync|PositionClose|PositionModify|PositionOpen|TRADE_ACTION_\w+)\b/, /Trade[\\/]Trade\.mqh/i,
  /\b(BROKER|MT5|OANDA|ALPACA|IB|IBKR)_?(API_?)?(KEY|SECRET|PASSWORD|TOKEN|LOGIN)\b/i,
];
const ADDON = 'apps/web/public/Fidxtrade.mq5', TRADING = /\b(OrderSend|MqlTradeRequest|TRADE_ACTION_(DEAL|SLTP|PENDING|REMOVE))\b/;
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
for (const [re, only] of [[/broker\.order\(/, 'apps/server/src/app.ts'], [/api\/broker\/order/, 'apps/server/src/app.ts apps/web/src/components/TradeDialog.tsx'], [/\b(makeOrder|makePending)\b/, 'apps/server/src/orders.ts apps/server/src/broker.ts'], [/broker\??\.pend\(/, 'apps/server/src/pending.ts'], [/\bcreatePendingDesk\(/, 'apps/server/src/pending.ts apps/server/src/index.ts']]) for (const p of all) if (re.test(read(p)) && !only.split(' ').includes(p)) hits.push(`${p}: only ${only} may start an order (${re})`);
const mq = read(ADDON); need(/input bool\s+AllowTrading\s*= false;/.test(mq), 'the add-on must come with trading off'); need((mq.match(/\bOrderSend\(/g) ?? []).length === 1, 'the add-on must send orders in one place only');
need(/string why = Blocked\(\);\s*if\(why != ""\)/.test(mq.slice(mq.indexOf('void Act('))), 'the add-on must check that trading is on before every order');
need(/input bool\s+AllowBot\s*= false;/.test(mq), 'the add-on must come with the bot off'); need(/^void ActBot\([^]*?string why = \(part\[3\] == "place"\) \? BotBlocked\(\) : Blocked\(\);\s*if\(why != ""\)/m.test(mq), 'the add-on must check that the bot is on before every bot order');
need(/^string BotBlocked\(\)\s*\{\s*string why = Blocked\(\);/m.test(mq), 'the bot may trade only where trading is on');
const setup = read('apps/web/public/Fidxtrade-Setup.cmd'), filler = read('apps/web/src/lib/addon.ts'); need(!/AllowBot/.test(setup + filler), 'setting up must never switch the bot on'); need(/if \(reach === 'trade'\)[^;]*AllowTrading/.test(filler) && (filler.match(/AllowTrading/g) ?? []).length === 1, 'trading may be on in a download only when the person chose it');
need(!/WebRequest\w*\s*=|AllowDllImport|Password=|Login=/i.test(setup), 'the setup must leave MetaTrader\'s own permission for the address, and the sign-in, to the person');
// cTrader: one file may send there, from one place, only what broker.ts handed over, and never for the bot.
const CT = 'apps/server/src/ctrader.ts', WIRE = 'apps/server/src/ctraderWire.ts', ct = read(CT); for (const p of all) { const t = read(p); if (p !== CT && p !== WIRE && /ctraderWire|PT\.(enter|exit|protect)\b/.test(t)) hits.push(`${p}: only ${CT} may speak to cTrader`); if (/\bcreateCtrader\(/.test(t) && p !== CT && p !== 'apps/server/src/index.ts') hits.push(`${p}: only the server's start may make the cTrader connector`); }
need((ct.match(/\.say\(/g) ?? []).length === 1 && !/\b(ask|send)\(PT\.enter/.test(ct.replace(/r = await send\(PT\.enter, /, '')) && !/ask\(PT\.(enter|exit|protect)/.test(ct), 'cTrader orders must leave through one place only'); need((ct.match(/\bact\(p\)/g) ?? []).length === 1 && /p\[0\] === 'O' && p\[1\] && !acted\.has\(p\[1\]\)\) \{ acted\.add/.test(ct), 'a cTrader order must come from broker.ts and be carried out once');
need(/async function act\([^]{0,400}why = blocked\(\)[^]{0,120}if \(why && what !== 'close'\) return no\(id, why\); if \(!o\.may\) return no\(id, why\); if \(to !== mark\)/.test(ct), 'the cTrader connector must check that trading is allowed before every order'); need(/slAway: away\(stop\)/.test(ct), 'a cTrader order must carry its stop');
need(/bot: false/.test(ct) && !/=== 'P'/.test(ct), 'the bot must have no way into cTrader'); need(/scope: trade \? 'trading' : 'accounts'/.test(ct), 'cTrader must be asked for permission to trade only when the person chose it'); need(/box: lock\(/.test(ct) && !/JSON\.stringify\(\{[^}]*(access|refresh)/.test(ct), 'cTrader permissions must be kept sealed');
if (hits.length) { console.error('The rules for orders are broken:\n' + hits.join('\n')); process.exit(1); }
console.log('ok: only a confirmed ticket or the owner’s own bot can start an order, both are off until the person turns them on, and no broker password is kept');
