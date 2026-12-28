import { connect as tlsConnect } from 'node:tls';
import type { Duplex } from 'node:stream';

/**
 * The language of cTrader's Open API: Protocol Buffers over TLS, each message with its length in front. Only the fields used here are listed, with their numbers
 * from Spotware's own files (github.com/spotware/openapi-proto-messages). Fields that are not listed are skipped.
 */
type Kind = 'int' | 'bool' | 'text' | 'double' | 'bytes';
type Field = readonly [no: number, name: string, kind: Kind | Shape, many?: true];
interface Shape { readonly fields: readonly Field[] }
export type Msg = Record<string, any>;
const shape = (...fields: Field[]): Shape => ({ fields });

const ENVELOPE = shape([1, 'type', 'int'], [2, 'payload', 'bytes'], [3, 'id', 'text']), ACC: Field = [2, 'account', 'int'];
const TRADE_DATA = shape([1, 'symbol', 'int'], [2, 'volume', 'int'], [3, 'side', 'int'], [4, 'opened', 'int'], [5, 'label', 'text'], [7, 'comment', 'text']);
const POSITION = shape([1, 'id', 'int'], [2, 'data', TRADE_DATA], [3, 'status', 'int'], [4, 'swap', 'int'], [5, 'price', 'double'], [6, 'sl', 'double'], [7, 'tp', 'double'], [13, 'margin', 'int'], [15, 'digits', 'int']);
const WAITING = shape([1, 'id', 'int'], [2, 'data', TRADE_DATA], [3, 'kind', 'int'], [4, 'status', 'int'], [6, 'until', 'int'], [7, 'paid', 'double'], [8, 'filled', 'int'], [12, 'closing', 'bool'], [13, 'limit', 'double'], [14, 'stop', 'double'], [15, 'sl', 'double'], [16, 'tp', 'double'], [17, 'mine', 'text'], [19, 'position', 'int']);
const CLOSED = shape([1, 'entry', 'double'], [2, 'gross', 'int'], [3, 'swap', 'int'], [4, 'commission', 'int'], [5, 'balance', 'int'], [7, 'volume', 'int'], [9, 'digits', 'int'], [10, 'fee', 'int']);
const DEAL = shape([1, 'id', 'int'], [2, 'order', 'int'], [3, 'position', 'int'], [5, 'filled', 'int'], [6, 'symbol', 'int'], [8, 'time', 'int'], [10, 'price', 'double'], [11, 'side', 'int'], [12, 'status', 'int'], [16, 'closed', CLOSED]);
const LIGHT = shape([1, 'id', 'int'], [2, 'name', 'text'], [3, 'on', 'bool'], [4, 'base', 'int'], [5, 'quote', 'int']);
const SYMBOL = shape([1, 'id', 'int'], [2, 'digits', 'int'], [9, 'most', 'int'], [10, 'least', 'int'], [11, 'step', 'int'], [16, 'slGap', 'int'], [17, 'tpGap', 'int'], [20, 'gapIn', 'int'], [27, 'mode', 'int'], [30, 'lot', 'int']);
const TRADER = shape([1, 'id', 'int'], [2, 'balance', 'int'], [7, 'rights', 'int'], [8, 'asset', 'int'], [10, 'leverage', 'int'], [14, 'login', 'int'], [15, 'kind', 'int'], [16, 'broker', 'text'], [17, 'since', 'int'], [18, 'limited', 'bool'], [20, 'digits', 'int']);
const OWNED = shape([1, 'id', 'int'], [2, 'live', 'bool'], [3, 'login', 'int'], [6, 'broker', 'text']);

/** The messages by number. `ask` for the ones sent, `REPLY` for the ones received. */
export const PT = { beat: 51, error: 50, app: 2100, appOk: 2101, sign: 2102, signOk: 2103, enter: 2106, protect: 2110, exit: 2111, assets: 2112, assetsOk: 2113, symbols: 2114, symbolsOk: 2115, symbol: 2116, symbolOk: 2117, chain: 2118, chainOk: 2119, trader: 2121, traderOk: 2122, traderNews: 2123, now: 2124, nowOk: 2125, done: 2126, watch: 2127, watchOk: 2128, unwatch: 2129, unwatchOk: 2130, spot: 2131, refused: 2132, deals: 2133, dealsOk: 2134, wrong: 2142, ended: 2147, gone: 2148, owned: 2149, ownedOk: 2150, signOut: 2162, signOutOk: 2163, dropped: 2164, renew: 2173, renewOk: 2174, pnl: 2187, pnlOk: 2188 } as const;
const SHAPES: Record<number, Shape> = {
  [PT.beat]: shape(), [PT.error]: shape([2, 'code', 'text'], [3, 'text', 'text']),
  [PT.app]: shape([2, 'id', 'text'], [3, 'secret', 'text']), [PT.appOk]: shape(), [PT.sign]: shape(ACC, [3, 'access', 'text']), [PT.signOk]: shape(ACC), [PT.signOut]: shape(ACC), [PT.signOutOk]: shape(ACC),
  [PT.enter]: shape(ACC, [3, 'symbol', 'int'], [4, 'kind', 'int'], [5, 'side', 'int'], [6, 'volume', 'int'], [13, 'comment', 'text'], [14, 'from', 'double'], [15, 'slip', 'int'], [16, 'label', 'text'], [18, 'mine', 'text'], [19, 'slAway', 'int'], [20, 'tpAway', 'int']),
  [PT.protect]: shape(ACC, [3, 'position', 'int'], [4, 'sl', 'double'], [5, 'tp', 'double']), [PT.exit]: shape(ACC, [3, 'position', 'int'], [4, 'volume', 'int']),
  [PT.assets]: shape(ACC), [PT.assetsOk]: shape(ACC, [3, 'list', shape([1, 'id', 'int'], [2, 'name', 'text']), true]), [PT.symbols]: shape(ACC), [PT.symbolsOk]: shape(ACC, [3, 'list', LIGHT, true]), [PT.symbol]: shape(ACC, [3, 'ids', 'int', true]), [PT.symbolOk]: shape(ACC, [3, 'list', SYMBOL, true]),
  [PT.chain]: shape(ACC, [3, 'first', 'int'], [4, 'last', 'int']), [PT.chainOk]: shape(ACC, [3, 'list', LIGHT, true]), [PT.trader]: shape(ACC), [PT.traderOk]: shape(ACC, [3, 'trader', TRADER]), [PT.traderNews]: shape(ACC, [3, 'trader', TRADER]),
  [PT.now]: shape(ACC), [PT.nowOk]: shape(ACC, [3, 'positions', POSITION, true], [4, 'waiting', WAITING, true]), [PT.done]: shape(ACC, [3, 'what', 'int'], [4, 'position', POSITION], [5, 'order', WAITING], [6, 'deal', DEAL], [9, 'code', 'text']),
  [PT.watch]: shape(ACC, [3, 'ids', 'int', true]), [PT.watchOk]: shape(ACC), [PT.unwatch]: shape(ACC, [3, 'ids', 'int', true]), [PT.unwatchOk]: shape(ACC), [PT.spot]: shape(ACC, [3, 'symbol', 'int'], [4, 'bid', 'int'], [5, 'ask', 'int']),
  [PT.refused]: shape([5, 'account', 'int'], [2, 'code', 'text'], [3, 'order', 'int'], [6, 'position', 'int'], [7, 'text', 'text']), [PT.deals]: shape(ACC, [3, 'from', 'int'], [4, 'to', 'int'], [5, 'most', 'int']), [PT.dealsOk]: shape(ACC, [3, 'list', DEAL, true], [4, 'more', 'bool']),
  [PT.wrong]: shape(ACC, [3, 'code', 'text'], [4, 'text', 'text'], [6, 'wait', 'int']), [PT.ended]: shape([2, 'accounts', 'int', true], [3, 'text', 'text']), [PT.gone]: shape([2, 'text', 'text']), [PT.dropped]: shape(ACC),
  [PT.owned]: shape([2, 'access', 'text']), [PT.ownedOk]: shape([3, 'scope', 'int'], [4, 'list', OWNED, true]), [PT.renew]: shape([2, 'refresh', 'text']), [PT.renewOk]: shape([2, 'access', 'text'], [4, 'seconds', 'int'], [5, 'refresh', 'text']),
  [PT.pnl]: shape(ACC), [PT.pnlOk]: shape(ACC, [3, 'list', shape([1, 'id', 'int'], [2, 'gross', 'int'], [3, 'net', 'int']), true], [4, 'digits', 'int']),
};

const varint = (n: number | bigint): Buffer => { let v = BigInt.asUintN(64, BigInt(n)); const out: number[] = []; do { const b = Number(v & 127n); v >>= 7n; out.push(v ? b | 128 : b); } while (v); return Buffer.from(out); };
const withLength = (b: Buffer) => Buffer.concat([varint(b.length), b]);
function write(s: Shape, m: Msg): Buffer {
  const out: Buffer[] = [];
  for (const [no, name, kind, many] of s.fields) for (const v of many ? (m[name] as unknown[] | undefined) ?? [] : [m[name]]) {
    if (v === undefined || v === null) continue; const key = (wire: number) => varint((no << 3) | wire);
    if (kind === 'int') { if (!Number.isSafeInteger(v)) throw new Error(`cTrader: ${name} is not a whole number`); out.push(key(0), varint(v as number)); } else if (kind === 'bool') out.push(key(0), varint(v ? 1 : 0));
    else if (kind === 'double') { const d = Buffer.alloc(8); d.writeDoubleLE(v as number); out.push(key(1), d); } else out.push(key(2), withLength(kind === 'text' ? Buffer.from(String(v)) : kind === 'bytes' ? (v as Buffer) : write(kind, v as Msg)));
  }
  return Buffer.concat(out);
}
function read(s: Shape, b: Buffer): Msg {
  const out: Msg = {}; let i = 0; for (const f of s.fields) if (f[3]) out[f[1]] = [];
  const num = (): bigint => { let v = 0n, shift = 0n; for (;;) { if (i >= b.length || shift > 63n) throw new Error('cTrader: broken message'); const x = b[i++]!; v |= BigInt(x & 127) << shift; if (!(x & 128)) return BigInt.asIntN(64, v); shift += 7n; } };
  const take = (n: number) => { if (n < 0 || i + n > b.length) throw new Error('cTrader: broken message'); i += n; return b.subarray(i - n, i); };
  while (i < b.length) {
    const key = Number(num()), wire = key & 7, f = s.fields.find((x) => x[0] === key >>> 3); let v: unknown; const put = (x: unknown) => { if (f![3]) (out[f![1]] as unknown[]).push(x); else out[f![1]] = x; };
    if (wire === 0) { const n = num(); v = f?.[2] === 'bool' ? n !== 0n : Number(n); } else if (wire === 1) { const d = take(8); v = d.readDoubleLE(); } else if (wire === 5) v = take(4).readFloatLE();
    else if (wire === 2) { const d = take(Number(num())); if (!f) continue; if (f[2] === 'int') { const [was, had] = [i, b]; i = 0; b = d; while (i < d.length) put(Number(num())); b = had; i = was; continue; } v = f[2] === 'text' ? d.toString('utf8') : f[2] === 'bytes' ? d : typeof f[2] === 'object' ? read(f[2], d) : undefined; } else throw new Error('cTrader: broken message');
    if (f && v !== undefined) put(v);
  }
  return out;
}
/** One message, ready to send. */
export const pack = (type: number, body: Msg = {}, id?: string): Buffer => { const e = write(ENVELOPE, { type, payload: write(SHAPES[type]!, body), id }), n = Buffer.alloc(4); n.writeUInt32BE(e.length); return Buffer.concat([n, e]); };
/** The inside of a frame. A message we do not know has an empty body. */
export const unpack = (frame: Buffer): { type: number; id?: string; body: Msg } => { const e = read(ENVELOPE, frame), s = SHAPES[e.type as number]; return { type: e.type as number, ...(e.id ? { id: e.id as string } : {}), body: s ? read(s, (e.payload as Buffer | undefined) ?? Buffer.alloc(0)) : {} }; };
/** Cuts a stream into frames. */
export const frames = (each: (frame: Buffer) => void) => { let held: Buffer = Buffer.alloc(0); return (d: Buffer) => { held = held.length ? Buffer.concat([held, d]) : d; while (held.length >= 4) { const n = held.readUInt32BE(); if (n > 15_000_000) throw new Error('cTrader: message too long'); if (held.length < 4 + n) return; const f = held.subarray(4, 4 + n); held = held.subarray(4 + n); each(f); } }; };

/** cTrader said no. `code` is its own word for it. */
export class Refused extends Error { constructor(readonly code: string, text = '') { super(text || code); } }
/** The line broke or nothing came back, so nobody knows. */
export class Lost extends Error {}
export type Dial = (host: string, port: number) => Duplex;
const HOST = { demo: 'demo.ctraderapi.com', live: 'live.ctraderapi.com' } as const, PORT = 5035;

/** One line to cTrader, shared by every account on that side. It signs the app in, keeps itself alive, comes back after a break, and never sends anything twice. */
export function createLine(o: { side: 'demo' | 'live'; id: string; secret: string; dial?: Dial; /** Signed in, for the first time or again. */ onReady: () => void; onDown: () => void; onEvent: (type: number, body: Msg, id?: string) => void; log: (m: string) => void; backMs?: number }) {
  let sock: Duplex | null = null, ready = false, stopped = true, fails = 0, seq = 0, again: ReturnType<typeof setTimeout> | null = null, last = 0, heard = 0, warned = '';
  const wait = new Map<string, { ok: (m: Msg) => void; no: (e: Error) => void; timer: ReturnType<typeof setTimeout> }>(); let sent: number[] = [], old: number[] = []; const line: Array<{ slow: boolean; go: () => void; no: (e: Error) => void }> = [];
  const put = (b: Buffer) => { last = Date.now(); sock!.write(b); };
  const down = (why: string) => {
    if (!sock) return; const s = sock; sock = null; const was = ready; ready = false; s.destroy(); for (const w of wait.values()) { clearTimeout(w.timer); w.no(new Lost(why)); } wait.clear(); for (const w of line.splice(0)) w.no(new Lost(why)); if (was) o.onDown();
    if (why !== warned) { warned = why; o.log(`cTrader ${o.side}: ${why}`); } if (!stopped) { again = setTimeout(dial, Math.min(60_000, (o.backMs ?? 1000) * 2 ** Math.min(fails++, 6))); again.unref?.(); }
  };
  const ask = (type: number, body: Msg, ms = 15_000): Promise<Msg> => new Promise((ok, no) => { if (!sock) return no(new Lost('not connected')); const id = `f${++seq}`, timer = setTimeout(() => { wait.delete(id); no(new Lost('no answer')); }, ms); wait.set(id, { ok, no, timer }); put(pack(type, body, id)); });
  function dial() {
    again = null; if (stopped || sock) return; const s = (sock = o.dial ? o.dial(HOST[o.side], PORT) : tlsConnect({ host: HOST[o.side], port: PORT, servername: HOST[o.side], minVersion: 'TLSv1.2' })), live = () => sock === s; heard = Date.now();
    const cut = frames((f) => { if (!live()) return; const m = unpack(f), w = m.id ? wait.get(m.id) : undefined; if (m.type === PT.beat) return; if (w) { wait.delete(m.id!); clearTimeout(w.timer); if (m.type === PT.wrong || m.type === PT.error) w.no(new Refused(String(m.body.code ?? 'ERROR'), String(m.body.text ?? ''))); else w.ok(m.body); } if (m.type === PT.gone) return down('closed by cTrader'); o.onEvent(m.type, m.body, m.id); });
    s.on('data', (d: Buffer) => { heard = Date.now(); try { cut(d); } catch (e) { if (live()) down((e as Error).message); } }); s.on('error', (e: Error) => { if (live()) down(e.message); }); s.on('close', () => { if (live()) down('the line closed'); });
    const hello = () => ask(PT.app, { id: o.id, secret: o.secret }).then(() => { if (!live()) return; fails = 0; warned = ''; ready = true; o.onReady(); }, (e: Error) => { if (live()) { if (e instanceof Refused) fails = 6; down(e instanceof Refused ? `the app was refused (${e.code})` : e.message); } });
    if (o.dial) void hello(); else s.once('secureConnect', () => void hello());
  }
  // At most 40 questions a second, and 4 for old trades: cTrader allows a little more.
  const pace = () => { if (!ready) return; const t = Date.now(); sent = sent.filter((x) => t - x < 1000); old = old.filter((x) => t - x < 1000); for (let i = 0; i < line.length && sent.length < 40;) { const w = line[i]!; if (w.slow && old.length >= 4) { i++; continue; } line.splice(i, 1); sent.push(t); if (w.slow) old.push(t); w.go(); } };
  const clock = setInterval(() => { pace(); if (!sock || !ready) return; const t = Date.now(); if (t - heard > 60_000) return down('silence'); if (t - last > 9000) put(pack(PT.beat)); }, 50); clock.unref?.();
  return {
    get ready() { return ready; },
    start() { if (!stopped) return; stopped = false; dial(); }, stop() { stopped = true; if (again) clearTimeout(again); clearInterval(clock); down('stopped'); },
    ask: (type: number, body: Msg, slow = false): Promise<Msg> => new Promise((ok, no) => { if (!ready) return no(new Lost('not connected')); line.push({ slow, go: () => ask(type, body).then(ok, no), no }); pace(); }),
    /** Sends one trade message, now and once, and gives the id its answers carry. Null when the line is down, so nothing left. */
    say(type: number, body: Msg): string | null { if (!ready || !sock) return null; const id = `t${++seq}`; put(pack(type, body, id)); return id; },
  };
}
export type Line = ReturnType<typeof createLine>;
