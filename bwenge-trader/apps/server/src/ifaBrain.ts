import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { Worker } from 'node:worker_threads';
import { atr, CHART_PATTERNS, chartPatterns, PatternScan, type Candle, type ChartPattern, type ChartPatternName } from '@bwenge/engine';
import { chanceOf, learnSide, sizeOf, type Head, type Lesson, type Moment } from './ifaLearn.js';
import { IfaNet, STEP_IN, type NetInfo } from './ifaNet.js';
import { outcomeAt, readCandles, SEEN, TRADE, WARM, WINDOW } from './ifaRead.js';
import type { Outlook, Side } from './predict.js';

/** The first step of a window that may be asked anything, and how often a past candle is kept to learn from. */
const FIRST = 64, EVERY = 4, KEEP = 7000, OWN_TRADE = 3, CROWD = 2;
/** Words for the twenty shapes. */
export const SHAPE_NAME: Record<ChartPatternName, string> = { sym_triangle_bull: 'symmetrical triangle, rising', sym_triangle_bear: 'symmetrical triangle, falling', asc_triangle: 'ascending triangle', desc_triangle: 'descending triangle', inv_head_shoulders: 'inverse head and shoulders', head_shoulders: 'head and shoulders', cup_handle: 'cup and handle', inv_cup_handle: 'inverse cup and handle', falling_wedge: 'falling wedge', rising_wedge: 'rising wedge', rectangle_bull: 'rectangle, rising', rectangle_bear: 'rectangle, falling', flag_bull: 'bull flag', flag_bear: 'bear flag', pennant_bull: 'bull pennant', pennant_bear: 'bear pennant', double_bottom: 'double bottom', double_top: 'double top', triple_bottom: 'triple bottom', triple_top: 'triple top' };

export type Ask = { do: 'think'; c: Float64Array; /** First candle of each window. */ at: number[]; /** Only the last step of each window. */ last?: boolean } | { do: 'learn'; t: Float64Array; h: Float32Array; buy: Float32Array; sell: Float32Array; weight: Float32Array; knownUntil: number };
export type Reply = { h: Float32Array; shapes: Float32Array } | { buy: Lesson; sell: Lesson };
const pack = (c: Candle[]) => { const o = new Float64Array(c.length * 5); c.forEach((x, i) => { o[i * 5] = x.time; o[i * 5 + 1] = x.open; o[i * 5 + 2] = x.high; o[i * 5 + 3] = x.low; o[i * 5 + 4] = x.close; }); return o; };
const headOf = (net: IfaNet, side: 0 | 1): Head => { const d = net.info.width; return { w: net.trade.w.slice(side * d, (side + 1) * d), b: net.trade.b[side]! }; };
/** One window of numbers, with its prices measured from its own first candle. */
export function windowOf(c: Candle[], r: { x: Float32Array; atr: Float64Array }, at: number, n = WINDOW): Float32Array {
  const o = new Float32Array(n * STEP_IN), c0 = c[at]!.close, a0 = r.atr[at]!, far = (v: number) => Math.max(-5, Math.min(5, ((v - c0) / a0) * 0.1));
  for (let i = 0; i < n; i++) { o.set(r.x.subarray((at + i) * SEEN, (at + i + 1) * SEEN), i * STEP_IN); const k = c[at + i]!; o[i * STEP_IN + SEEN] = far(k.close); o[i * STEP_IN + SEEN + 1] = far(k.high); o[i * STEP_IN + SEEN + 2] = far(k.low); } return o;
}
const EDGED = /triangle|wedge|rectangle|flag|pennant/;
/** Would a trader draw it? Long enough to see, and between two edges the swings must be of a like size: one crash with a small bounce is no wedge. */
function clear(p: ChartPattern): boolean {
  const q = p.points, span = q[q.length - 1]!.i - q[0]!.i, leg = (k: number) => Math.abs(q[k + 1]!.price - q[k]!.price); if (span < (/flag|pennant/.test(p.name) ? 8 : 20)) return false;
  return !EDGED.test(p.name) || Math.min(leg(1), leg(2)) >= 0.45 * leg(0);
}
/** Shapes that broke in the last two hours and where price is still on the right side of the line. */
function newBreaks(c: Candle[]): ChartPattern[] {
  const s = new PatternScan(), a = atr(c, 14), out: ChartPattern[] = []; c.forEach((x, i) => { const now = s.push(x, Number.isFinite(a[i]!) ? a[i] : undefined); if (i >= c.length - 9 && i < c.length - 1) out.push(...now.filter((p) => p.stage === 'broke')); });
  const end = c[c.length - 1]!.close; return out.filter((p) => (p.side === 'long' ? end > p.level : end < p.level));
}
/** What the worker does. Pure, so tests can call it without a thread. */
export function answer(net: IfaNet, ask: Ask): Reply {
  const d = net.info.width;
  if (ask.do === 'learn') { const m = Array.from(ask.t, (t, i): Moment => ({ t, h: ask.h.subarray(i * d, (i + 1) * d), buy: Number.isNaN(ask.buy[i]!) ? null : ask.buy[i]!, sell: Number.isNaN(ask.sell[i]!) ? null : ask.sell[i]!, weight: ask.weight[i]! })); return { buy: learnSide(headOf(net, 0), m, 'buy', ask.knownUntil), sell: learnSide(headOf(net, 1), m, 'sell', ask.knownUntil) }; }
  const c: Candle[] = []; for (let i = 0; i < ask.c.length; i += 5) c.push({ time: ask.c[i]!, open: ask.c[i + 1]!, high: ask.c[i + 2]!, low: ask.c[i + 3]!, close: ask.c[i + 4]! } as Candle);
  const r = readCandles(c), n = ask.last ? 1 : WINDOW, h = new Float32Array(ask.at.length * n * d); ask.at.forEach((a, k) => { const y = net.think(windowOf(c, r, a)); h.set(ask.last ? y.subarray((WINDOW - 1) * d) : y, k * n * d); });
  return { h, shapes: net.shapes(h.subarray(h.length - d)) };
}

export interface IfaView { /** Its chances for a buy and a sell now, on paper terms the bot understands. */ outlook: Outlook; /** The shapes the network sees, and those the numbered points prove. */ sees: string[]; drawn: ChartPattern[]; at: number }
/** Something it would draw: the shape with its numbered points, and a trade when the shape has just broken and the network agrees. Times in ms. */
export interface IfaIdea { id: string; at: number; shape: string; side: 'long' | 'short'; stage: 'forming' | 'broke'; points: Array<{ t: number; price: number }>; /** Points 1 and 3 make one edge, 2 and 4 the other. */ edged: boolean; level: number; chance: number; base: number; /** It has beaten guessing on newer candles. */ proven: boolean; plan: { entry: number; stop: number; target: number } | null }
export interface IfaInfo { /** Its training plus what it has grown here. */ parameters: number; grown: number; /** Moments people traded at. No names are kept. */ crowd: number; moments: number; ownTrades: number; learnedAt: number; learned: { buy: boolean; sell: boolean }; quality: Outlook['quality'] | null }
interface Book { /** Candle times at which people traded: waiting to be learned, and how many were. */ asked: number[]; crowd: number; /** Its thought when each open trade went in. */ open: Record<string, { t: number; h: Float32Array }>; moments: Moment[]; done: number; own: number; learnedAt: number; heads: { buy: Lesson; sell: Lesson } | null }

/**
 * The IFA brain on the server. On every closed candle it gives its chances for a buy and a sell. It keeps its thought on every fourth candle, sees later how both
 * would have ended, and once a day learns from them. The bot's own finished trades count three times. It never places an order: the bot decides, on paper money.
 */
export class IfaBrain {
  private net: IfaNet; private worker: Worker | null = null; private waiting = new Map<number, { ok: (r: Reply) => void; no: (e: Error) => void }>(); private n = 0; private books = new Map<string, Book>(); private views = new Map<string, IfaView>(); private busy = new Set<string>(); private looking = new Map<string, Promise<IfaView | null>>(); private ideas = new Map<string, IfaIdea | null>(); private recent = new Map<string, Float32Array>();
  constructor(private o: { file: string; workerFile?: string; /** Where it keeps what it learned, one file for each market. */ dir?: string; now?: () => number; log?: (m: string) => void; /** It has just studied a market. */ onLearn?: (sym: string) => void }) { this.net = new IfaNet(readFileSync(o.file)); }
  get about(): NetInfo { return this.net.info; }
  private ask(a: Ask): Promise<Reply> {
    if (!this.o.workerFile || !existsSync(this.o.workerFile)) return new Promise((ok, no) => setImmediate(() => { try { ok(answer(this.net, a)); } catch (e) { no(e as Error); } }));
    if (!this.worker) {
      const w = (this.worker = new Worker(this.o.workerFile, { workerData: { file: this.o.file } })), gone = (e: Error) => { if (this.worker === w) this.worker = null; for (const x of this.waiting.values()) x.no(e); this.waiting.clear(); };
      w.on('message', (m: { id: number; ok: boolean; result: Reply; error: string }) => { const x = this.waiting.get(m.id); this.waiting.delete(m.id); if (m.ok) x?.ok(m.result); else x?.no(new Error(m.error)); }); w.on('error', gone); w.on('exit', () => gone(new Error('The IFA brain stopped.'))); w.unref();
    }
    return new Promise((ok, no) => { const id = ++this.n; this.waiting.set(id, { ok, no }); this.worker!.postMessage({ id, ask: a }); });
  }
  /** Reads the newest closed candle. Null while there is too little history. */
  look(sym: string, all: Candle[]): Promise<IfaView | null> { const had = this.looking.get(sym); if (had) return had; const p = this.read(sym, all).finally(() => { this.looking.delete(sym); }); this.looking.set(sym, p); return p; }
  private async read(sym: string, all: Candle[]): Promise<IfaView | null> {
    const c = all.slice(-(WARM + WINDOW + 50)); if (c.length < WARM + WINDOW) return null; const at = c[c.length - 1]!.time, had = this.views.get(sym); if (had?.at === at) return had;
    const y = await this.ask({ do: 'think', c: pack(c), at: [c.length - WINDOW], last: true }) as { h: Float32Array; shapes: Float32Array }, b = this.book(sym), side = (k: 'buy' | 'sell'): Side => { const l = b.heads?.[k], p = chanceOf(l?.head ?? headOf(this.net, k === 'buy' ? 0 : 1), y.h), r2 = (v: number) => Math.round(v * 100) / 100; return { chance: r2(p), expectedR: r2(p * TRADE.rr - (1 - p) - TRADE.cost), base: r2(l?.base ?? 0.42) }; };
    const few = { verdict: 'too_few' as const, auc: 0.5, testSize: 0, spread: 0, brier: 0, baseBrier: 0, text: 'Not enough finished candles yet to judge it.' }, buy = side('buy'), sell = side('sell'), quality = { buy: b.heads?.buy.quality ?? few, sell: b.heads?.sell.quality ?? few };
    const edge = (s: Side, q: typeof few | Outlook['quality']['buy']) => q.verdict === 'useful' && s.expectedR > 0.05 && s.chance - s.base > 0.04, B = edge(buy, quality.buy), S = edge(sell, quality.sell), lean = B && (!S || buy.expectedR > sell.expectedR) ? 'buy' as const : S ? 'sell' as const : 'none' as const;
    const sees = [...y.shapes].map((p, i) => ({ p, n: CHART_PATTERNS[i]! })).filter((x) => x.p >= 0.5).sort((p, q) => q.p - p.p).slice(0, 3).map((x) => SHAPE_NAME[x.n]);
    const v: IfaView = { outlook: { buy, sell, lean, quality }, sees, drawn: chartPatterns(c.slice(-600)), at }; this.ideas.set(sym, this.ideaOf(sym, c, v, y.shapes)); this.views.set(sym, v); this.recent.set(sym, y.h); return v;
  }
  /** The one thing worth drawing now, or null. The numbered points must prove the shape, and the network says which one is clearest. Its buy and sell chances may hold a shape back only where they have beaten guessing. */
  private ideaOf(sym: string, c: Candle[], v: IfaView, shapes: Float32Array): IfaIdea | null {
    const part = c.slice(-600), last = part[part.length - 1]!, a = readCandles(c).atr[c.length - 1]!, rank = (p: ChartPattern) => (p.stage === 'broke' ? 1 : 0) + (shapes[CHART_PATTERNS.indexOf(p.name)] ?? 0), fresh = newBreaks(part), p = [...v.drawn, ...fresh].filter(clear).sort((x, y) => rank(y) - rank(x))[0]; if (!p || !(a > 0)) return null;
    const long = p.side === 'long', s = v.outlook[long ? 'buy' : 'sell'], other = v.outlook[long ? 'sell' : 'buy']; if (v.outlook.quality[long ? 'sell' : 'buy'].verdict === 'useful' && s.chance - s.base < other.chance - other.base) return null; const k = long ? 1 : -1, first = part[p.points[0]!.i]!.time;
    return { id: `${sym}-${p.name}-${first}`, at: v.at, shape: SHAPE_NAME[p.name], side: p.side, stage: p.stage, points: p.points.map((q) => ({ t: part[q.i]!.time, price: q.price })), edged: EDGED.test(p.name), level: p.level, chance: s.chance, base: s.base, proven: v.outlook.quality[long ? 'buy' : 'sell'].verdict === 'useful', plan: p.stage === 'broke' && s.expectedR > 0 ? { entry: last.close, stop: last.close - k * TRADE.stopAtr * a, target: last.close + k * TRADE.stopAtr * TRADE.rr * a } : null };
  }
  idea(sym: string) { return this.ideas.get(sym) ?? null; }
  view(sym: string) { return this.views.get(sym) ?? null; }
  /** Catches up with every finished candle and learns from them. At most once a day unless `force`; quiet when there is nothing new. */
  async learn(sym: string, c: Candle[], force = false): Promise<boolean> {
    const b = this.book(sym), now = (this.o.now ?? Date.now)(); if (this.busy.has(sym) || c.length < WARM + WINDOW || (!force && now - b.learnedAt < 86_400_000)) return false; this.busy.add(sym);
    try {
      // Only candles its training never saw, and only finished ones.
      const { atr } = readCandles(c), d = this.net.info.width, end = c.length - 1 - TRADE.bars, from = Math.max(WARM, c.findIndex((x) => x.time > Math.max(b.done, this.net.info.knownUntil, now - 400 * 86_400_000))), added: Moment[] = []; if (c[c.length - 1]!.time <= Math.max(b.done, this.net.info.knownUntil)) return false;
      for (let i = from; i <= end; i += WINDOW - FIRST) {
        const at = Math.min(i - FIRST, c.length - WINDOW), cut = Math.max(0, at - WARM), part = c.slice(cut, at + WINDOW), y = await this.ask({ do: 'think', c: pack(part), at: [at - cut] }) as { h: Float32Array };
        for (let j = i; j < Math.min(i + WINDOW - FIRST, end + 1); j++) { if ((c[j]!.time / 900_000) % EVERY) continue; const buy = outcomeAt(c, j, atr[j]!, true); if (buy !== null) added.push({ t: c[j]!.time, h: y.h.slice((j - at) * d, (j - at + 1) * d), buy, sell: outcomeAt(c, j, atr[j]!, false) }); }
      }
      // Moments people traded at. The market says how a buy and a sell there ended, not the person, so nobody can teach it something untrue.
      const known = new Map([...b.moments, ...added].map((x) => [x.t, x])), wait: number[] = []; for (const t of b.asked) {
        const j = c.findIndex((x) => x.time === t); if (j > end) { wait.push(t); continue; } if (j < WARM || t <= this.net.info.knownUntil) continue; const was = known.get(t); b.crowd++; if (was) { was.weight = Math.max(was.weight ?? 1, CROWD); continue; }
        const cut = Math.max(0, j - WINDOW + 1 - WARM), part = c.slice(cut, j + 1), y = await this.ask({ do: 'think', c: pack(part), at: [part.length - WINDOW], last: true }) as { h: Float32Array }, buy = outcomeAt(c, j, atr[j]!, true); if (buy !== null) added.push({ t, h: y.h, buy, sell: outcomeAt(c, j, atr[j]!, false), weight: CROWD });
      } b.asked = wait;
      if (end >= from) b.done = c[end]!.time; b.moments = [...b.moments, ...added].sort((p, q) => p.t - q.t).slice(-KEEP); const m = b.moments, h = new Float32Array(m.length * d); m.forEach((x, i) => h.set(x.h, i * d));
      b.heads = await this.ask({ do: 'learn', t: Float64Array.from(m, (x) => x.t), h, buy: Float32Array.from(m, (x) => x.buy ?? NaN), sell: Float32Array.from(m, (x) => x.sell ?? NaN), weight: Float32Array.from(m, (x) => x.weight ?? 1), knownUntil: this.net.info.knownUntil }) as { buy: Lesson; sell: Lesson };
      b.learnedAt = now; this.save(sym); this.o.log?.(`IFA brain ${sym}: ${added.length} new moments, ${m.length} in all; buy ${b.heads.buy.quality.verdict} (${b.heads.buy.quality.auc})${b.heads.buy.learned ? ', improved' : ''}, sell ${b.heads.sell.quality.verdict} (${b.heads.sell.quality.auc})${b.heads.sell.learned ? ', improved' : ''}`); this.o.onLearn?.(sym); return true;
    } finally { this.busy.delete(sym); }
  }
  /** Someone opened a paper trade on this market at this time. Only the market and the candle are kept, each once. */
  heard(sym: string, at: number) { const b = this.book(sym), t = Math.floor(at / 900_000) * 900_000 - 900_000; if (b.asked.includes(t) || b.asked.length >= 500) return; b.asked.push(t); this.save(sym); }
  /** The bot opened a trade on what it just said. */
  took(sym: string, id: string) { const h = this.recent.get(sym), v = this.views.get(sym); if (!h || !v) return; this.book(sym).open[id] = { t: v.at, h }; this.save(sym); }
  /** That trade has ended: what it came to in R. */
  ended(sym: string, id: string, direction: 'long' | 'short', r: number) { const b = this.book(sym), k = b.open[id]; if (!k) return; delete b.open[id]; if (Number.isFinite(r)) b.moments.push({ t: k.t, h: k.h, buy: direction === 'long' ? r : null, sell: direction === 'short' ? r : null, weight: OWN_TRADE }), b.own++; this.save(sym); }
  info(sym: string): IfaInfo { const b = this.book(sym); const size = b.heads ? (['buy', 'sell'] as const).reduce((n, k) => n + (b.heads![k].head.x ? sizeOf(b.heads![k].head) - this.net.info.width - 1 : 0), 0) : 0; return { parameters: this.net.info.parameters + size, grown: size, crowd: b.crowd, moments: b.moments.length, ownTrades: b.own, learnedAt: b.learnedAt, learned: { buy: !!b.heads?.buy.learned, sell: !!b.heads?.sell.learned }, quality: b.heads && { buy: b.heads.buy.quality, sell: b.heads.sell.quality } }; }
  stop() { void this.worker?.terminate(); this.worker = null; }
  private path(sym: string) { return this.o.dir ? `${this.o.dir}/ifa-${sym}.bin` : null; }
  /** The moments as raw numbers after a small header; the adjusted last layer in the header. A file made by another brain is not used. */
  private save(sym: string) {
    const f = this.path(sym), b = this.books.get(sym); if (!f || !b) return; const d = this.net.info.width, side = (l: Lesson) => ({ ...l, head: { w: [...l.head.w], b: l.head.b, ...(l.head.x ? { x: { n: l.head.x.n, v: [...l.head.x.v], u: [...l.head.x.u] } } : {}) } }), head = Buffer.from(JSON.stringify({ brain: this.net.info.trainedOn, done: b.done, own: b.own, asked: b.asked, crowd: b.crowd, learnedAt: b.learnedAt, heads: b.heads && { buy: side(b.heads.buy), sell: side(b.heads.sell) }, open: Object.entries(b.open).slice(-50).map(([id, x]) => [id, x.t, [...x.h]]), m: b.moments.map((x) => [x.t, x.buy, x.sell, x.weight ?? 1]) })), h = new Float32Array(b.moments.length * d); b.moments.forEach((x, i) => h.set(x.h, i * d)); const size = Buffer.alloc(4); size.writeUInt32LE(head.length);
    try { writeFileSync(`${f}.tmp`, Buffer.concat([size, head, Buffer.from(h.buffer)])); renameSync(`${f}.tmp`, f); } catch (e) { this.o.log?.(`IFA brain could not save: ${(e as Error).message}`); }
  }
  private book(sym: string): Book {
    const had = this.books.get(sym); if (had) return had; const b: Book = { asked: [], crowd: 0, open: {}, moments: [], done: 0, own: 0, learnedAt: 0, heads: null }, f = this.path(sym); this.books.set(sym, b); if (!f || !existsSync(f)) return b;
    try {
      const raw = readFileSync(f), n = raw.readUInt32LE(0), j = JSON.parse(raw.subarray(4, 4 + n).toString()) as { brain: number; asked?: number[]; crowd?: number; done: number; own: number; learnedAt: number; heads: { buy: Lesson; sell: Lesson } | null; open?: Array<[string, number, number[]]>; m: Array<[number, number | null, number | null, number]> }, d = this.net.info.width, h = new Float32Array(new Uint8Array(raw.subarray(4 + n)).buffer); if (j.brain !== this.net.info.trainedOn || h.length !== j.m.length * d) return b;
      const side = (l: Lesson): Lesson => ({ ...l, head: { w: Float32Array.from(l.head.w), b: l.head.b, ...(l.head.x ? { x: { n: l.head.x.n, v: Float32Array.from(l.head.x.v), u: Float32Array.from(l.head.x.u) } } : {}) } }); Object.assign(b, { asked: j.asked ?? [], crowd: j.crowd ?? 0, open: Object.fromEntries((j.open ?? []).map(([id, t, x]) => [id, { t, h: Float32Array.from(x) }])), done: j.done, own: j.own, learnedAt: j.learnedAt, heads: j.heads && { buy: side(j.heads.buy), sell: side(j.heads.sell) }, moments: j.m.map(([t, buy, sell, weight], i): Moment => ({ t, buy, sell, weight, h: h.slice(i * d, (i + 1) * d) })) });
    } catch { /* start again */ } return b;
  }
}

/** What the AI agent reads. Positions are in candles ago, as its drawing tool wants them. */
export function ifaText(sym: string, v: IfaView, idea: IfaIdea | null): string {
  const pc = (x: number) => `${Math.round(x * 100)}%`, q = v.outlook.quality, ago = (t: number) => Math.round((v.at - t) / 900_000), say = (k: 'buy' | 'sell') => `${k} ${pc(v.outlook[k].chance)} (usual ${pc(v.outlook[k].base)}), ${q[k].verdict === 'useful' ? 'has beaten guessing on newer candles' : 'NOT yet proven better than guessing'}`;
  return [`PATTERN BRAIN on ${sym}, M15, target ${TRADE.rr}R: ${say('buy')}; ${say('sell')}.`, idea ? `Shape: ${idea.shape}, ${idea.stage === 'broke' ? 'just broken' : 'forming'}, points for ${idea.side === 'long' ? 'a buy' : 'a sell'}, line to break at ${idea.level}. Points (M15 candles ago, price): ${idea.points.map((p, i) => `${i + 1}: ${ago(p.t)}, ${p.price}`).join('; ')}. Draw it by joining ${idea.edged ? 'points 1 and 3, and 2 and 4,' : 'the points in order'} with trend marks when the chart is on M15.${idea.plan ? ` Its plan: entry ${idea.plan.entry}, stop ${idea.plan.stop}, target ${idea.plan.target}.` : ''}` : 'No shape worth drawing now.'].join('\n');
}
