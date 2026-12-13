import { buildAllTimeframes, generateSyntheticGold } from '@bwenge/data';
import { TF_MS, type Candle, type CandleSet, type Timeframe } from '@bwenge/engine';

export type FeedMode = 'demo' | 'file' | 'live';
export interface ReplayState { index: number; total: number; playing: boolean; speed: number }
export interface Snapshot { sets: CandleSet; /** Changes whenever new candles arrive. */ version: number; status: string; error: string | null; replay: ReplayState | null }
export interface Feed {
  readonly mode: FeedMode; readonly label: string;
  snapshot(): Snapshot; subscribe(cb: () => void): () => void; start(): void; stop(): void;
  /** The raw forming candle on every live tick, with no waiting: the chart draws it straight away. Live feeds only. */
  onTick?(cb: (c: Candle) => void): () => void;
  /** Replay controls (demo and file feeds only). */
  play?(): void; pause?(): void; step?(n?: number): void; setSpeed?(candlesPerSecond: number): void; seek?(fraction: number): void;
}

abstract class Base {
  protected subs = new Set<() => void>(); protected version = 0;
  subscribe(cb: () => void) { this.subs.add(cb); return () => { this.subs.delete(cb); }; }
  protected emit() { this.version++; for (const s of this.subs) s(); }
}

/**
 * Plays a stored M5 history forward one candle at a time, as if it were live: the engine, signal log and chart see exactly what
 * they would have seen at that moment. Used for the demo (synthetic) chart and for a CSV file you load.
 */
export class ReplayFeed extends Base implements Feed {
  private cursor: number; private timer: ReturnType<typeof setInterval> | null = null; private speed = 8; private cache: { at: number; sets: CandleSet } | null = null;
  constructor(readonly mode: 'demo' | 'file', readonly label: string, private base: Candle[], private baseTf: Timeframe, startFraction = 0.75) { super(); this.cursor = Math.max(10, Math.floor(base.length * startFraction)); }
  private get window() { return Math.min(60_000, Math.ceil((45 * 86_400_000) / TF_MS[this.baseTf])); }
  private sets(): CandleSet { if (this.cache?.at === this.cursor) return this.cache.sets; const sets = buildAllTimeframes(this.base.slice(Math.max(0, this.cursor - this.window), this.cursor), this.baseTf); this.cache = { at: this.cursor, sets }; return sets; }
  snapshot(): Snapshot { return { sets: this.sets(), version: this.version, status: `${this.mode === 'demo' ? 'Demo data' : 'File'} replay ${this.cursor}/${this.base.length}`, error: null, replay: { index: this.cursor, total: this.base.length, playing: this.timer !== null, speed: this.speed } }; }
  start() { /* paused until the person presses play */ }
  stop() { this.pause(); }
  play() { if (this.timer) return; this.timer = setInterval(() => this.step(), Math.max(30, 1000 / this.speed)); this.emit(); }
  pause() { if (!this.timer) return; clearInterval(this.timer); this.timer = null; this.emit(); }
  step(n = 1) { this.cursor = Math.min(this.base.length, this.cursor + n); if (this.cursor >= this.base.length) { this.pause(); return; } this.emit(); }
  setSpeed(cps: number) { this.speed = Math.max(1, Math.min(60, cps)); if (this.timer) { this.pause(); this.play(); } else this.emit(); }
  seek(fraction: number) { this.cursor = Math.max(10, Math.min(this.base.length, Math.floor(this.base.length * fraction))); this.emit(); }
}

export const demoFeed = (scale = 1, name = 'gold') => new ReplayFeed('demo', `Demo (synthetic ${name})`, scale === 1 ? generateSyntheticGold({ days: 120, seed: 21 }) : generateSyntheticGold({ days: 120, seed: 21 }).map((c) => ({ ...c, open: c.open * scale, high: c.high * scale, low: c.low * scale, close: c.close * scale })), 'M5');

export type HistoryFetcher = (tf: Timeframe, limit: number) => Promise<Candle[]>;
/** The forming M5 candle, shared by the server between everyone watching. */
/** Opens the server's live stream; calls back for every pushed candle and returns a way to close it. */
export type StreamOpener = (onCandle: (c: Candle) => void, onState: (open: boolean) => void) => () => void;
export type TickFetcher = () => Promise<{ candle: Candle; fast?: boolean } | null>;
const TICK_TFS: Timeframe[] = ['M5', 'M15', 'H1', 'H4', 'D1'];
/**
 * Folds the forming M5 candle into every timeframe: the last candle of each one moves (high, low, close) and a new one starts when the clock
 * passes into a new bucket. Pure: returns new arrays only for the timeframes that changed, and `sets` itself when nothing did.
 */
export function applyTick(sets: CandleSet, tick: Candle): CandleSet {
  let out = sets;
  for (const tf of TICK_TFS) {
    const list = sets[tf]; if (!list?.length) continue; const ms = TF_MS[tf], bucket = Math.floor(tick.time / ms) * ms, last = list[list.length - 1]!;
    if (bucket < last.time) continue; // an old candle: ignore
    let next: Candle[];
    if (bucket === last.time) { const merged = { ...last, high: Math.max(last.high, tick.high), low: Math.min(last.low, tick.low), close: tick.close }; if (merged.high === last.high && merged.low === last.low && merged.close === last.close) continue; next = [...list.slice(0, -1), merged]; }
    else next = [...list.slice(-1999), { time: bucket, open: tick.open, high: tick.high, low: tick.low, close: tick.close }];
    if (out === sets) out = { ...sets }; out[tf] = next;
  }
  return out;
}
/** Live candles through the server's `/api/history` route (which holds the data key). Refreshes each timeframe when a candle of it closes. */
export class LiveFeed extends Base implements Feed {
  readonly mode = 'live' as const; readonly label: string;
  private sets: CandleSet = {}; private timer: ReturnType<typeof setTimeout> | null = null; private error: string | null = null; private status = 'Loading…'; private stopped = false;
  constructor(private fetchHistory: HistoryFetcher, private tfs: Timeframe[] = ['M5', 'M15', 'H1', 'H4', 'D1'], private limit = 500, private now: () => number = Date.now, symbol = 'XAUUSD', private fetchTick?: TickFetcher, private tickEveryMs = 5000, private openStream?: StreamOpener) { super(); this.label = `Live ${symbol} (Twelve Data)`; }
  snapshot(): Snapshot { return { sets: this.sets, version: this.version, status: this.status, error: this.error, replay: null }; }
  private ticker: ReturnType<typeof setTimeout> | null = null; private ticking = false; private fast = false; tickedAt = 0;
  private raw = new Set<(c: Candle) => void>(); onTick(cb: (c: Candle) => void) { this.raw.add(cb); return () => { this.raw.delete(cb); }; }
  private unstream: (() => void) | null = null; private streamAt = 0; private waiting: Candle | null = null; private lastEmit = 0; private emitTimer: ReturnType<typeof setTimeout> | null = null;
  start() {
    this.stopped = false; void this.refresh(this.tfs); if (this.fetchTick && !this.ticker) this.loop();
    if (this.openStream && !this.unstream) this.unstream = this.openStream((c) => { this.streamAt = this.now(); this.fold(c, true); }, () => {});
  }
  stop() { this.stopped = true; if (this.timer) clearTimeout(this.timer); this.timer = null; if (this.ticker) clearTimeout(this.ticker); this.ticker = null; this.unstream?.(); this.unstream = null; if (this.emitTimer) clearTimeout(this.emitTimer); this.emitTimer = null; }
  /** Folds one forming candle into every timeframe. Pushed ticks tell subscribers at most four times a second, so the analysis is not redone for every tick. */
  private fold(c: Candle, throttle: boolean) {
    const m5 = this.sets.M5; if (!m5?.length) { this.waiting = c; return; } if (c.time < (m5.at(-1)?.time ?? 0)) return; for (const l of this.raw) l(c); const next = applyTick(this.sets, c); if (next === this.sets) return; this.sets = next; this.tickedAt = this.now();
    if (!throttle) { this.emit(); return; } const wait = 250 - (Date.now() - this.lastEmit); if (wait <= 0) { this.lastEmit = Date.now(); this.emit(); } else if (!this.emitTimer) this.emitTimer = setTimeout(() => { this.emitTimer = null; this.lastEmit = Date.now(); if (!this.stopped) this.emit(); }, wait);
  }
  /** Every few seconds, or every second while the server has real-time ticks. */
  private loop() { this.ticker = setTimeout(() => { void this.tick().finally(() => { if (!this.stopped) this.loop(); }); }, this.fast ? Math.min(1000, this.tickEveryMs) : this.tickEveryMs); }
  /** Moves the forming candle: asks the server (which shares one vendor call between everyone) and folds the answer into every timeframe. */
  async tick() {
    if (this.ticking || !this.fetchTick || this.stopped || !this.sets.M5?.length) return; if (this.streamAt && this.now() - this.streamAt < 8000) return; this.ticking = true;
    try { const r = await this.fetchTick(); this.fast = !!r?.fast; if (r?.candle) this.fold(r.candle, false); } catch { /* the next tick will try again */ } finally { this.ticking = false; }
  }
  private async refresh(tfs: Timeframe[]) {
    try {
      for (const tf of tfs) { const c = await this.fetchHistory(tf, this.limit); if (c.length) this.sets = { ...this.sets, [tf]: c }; }
      this.error = null; const last = this.sets.M15?.at(-1); this.status = last ? `Live · last M15 candle ${new Date(last.time).toISOString().slice(11, 16)} UTC` : 'Live';
    } catch (e) { this.error = e instanceof Error ? e.message : 'Could not load live data.'; this.status = 'Live feed problem'; }
    if (this.waiting && this.sets.M5?.length) { const w = this.waiting; this.waiting = null; this.sets = applyTick(this.sets, w); }
    this.emit(); if (!this.stopped) this.schedule();
  }
  /** The next wake-up is just after the next candle close, so the free plan's daily limit is not wasted on polling. */
  private schedule() {
    const t = this.now(), m5 = TF_MS.M5, next = (Math.floor(t / m5) + 1) * m5 + 4000; const closing = this.tfs.filter((tf) => ((next - 4000) % TF_MS[tf]) === 0);
    this.timer = setTimeout(() => void this.refresh(closing.length ? closing : ['M5']), Math.max(5000, this.error ? 60_000 : next - t));
  }
}
