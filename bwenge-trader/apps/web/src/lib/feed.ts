import { buildAllTimeframes, generateSyntheticGold, resample } from '@bwenge/data';
import { bucketOf, DERIVED_FROM, TF_MS, type Candle, type CandleSet, type Timeframe } from '@bwenge/engine';

export type FeedMode = 'demo' | 'file' | 'live';
export interface ReplayState { index: number; total: number; playing: boolean; speed: number }
export interface Snapshot { sets: CandleSet; /** The candles that came from the server in this visit: the only ones signals may use. `sets` can also hold the ones saved on this device. */ fresh?: CandleSet; /** Changes whenever new candles arrive. */ version: number; status: string; error: string | null; replay: ReplayState | null }
export interface Feed {
  readonly mode: FeedMode; readonly label: string;
  snapshot(): Snapshot; subscribe(cb: () => void): () => void; start(): void; stop(): void;
  /** The raw forming candle on every live tick, with no waiting: the chart draws it straight away. Live feeds only. */
  onTick?(cb: (c: Candle, m1?: Candle) => void): () => void;
  /** Asks for a timeframe the feed does not load by default (1, 3, 10 or 30 minutes); it is fetched once (or built from a smaller one), then kept moving by the live ticks. */
  want?(tf: Timeframe): void;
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
export type StreamOpener = (onCandle: (c: Candle, m1?: Candle) => void, onState: (open: boolean) => void) => () => void;
export type TickFetcher = () => Promise<{ candle: Candle; m1?: Candle; fast?: boolean } | null>;
const TICK_TFS: Timeframe[] = ['M5', 'M15', 'H1', 'H4', 'D1'];
/** A candle that is still open, from its real start: the closed smaller candles inside it, then the newest tick. Without them an hour would begin at the moment the page was opened. */
export function begun(small: Candle[] | undefined, bucket: number, ms: number, c: Candle): Candle {
  const out: Candle = { time: bucket, open: c.open, high: c.high, low: c.low, close: c.close }; if (!small) return out;
  for (let i = small.length - 1; i >= 0; i--) { const x = small[i]!; if (x.time < bucket) break; if (x.time >= c.time || x.time >= bucket + ms) continue; out.open = x.open; out.high = Math.max(out.high, x.high); out.low = Math.min(out.low, x.low); }
  return out;
}
/**
 * Folds the forming M5 candle into every timeframe: the last candle of each one moves (high, low, close) and a new one starts when the clock
 * passes into a new bucket. Pure: returns new arrays only for the timeframes that changed, and `sets` itself when nothing did.
 */
export function applyTick(sets: CandleSet, tick: Candle, m1?: Candle): CandleSet {
  let out = sets;
  const fold = (tf: Timeframe, c: Candle) => {
    const list = sets[tf]; if (!list?.length) return; const ms = TF_MS[tf], bucket = bucketOf(c.time, ms), last = list[list.length - 1]!;
    if (bucket < last.time) return; // an old candle: ignore
    let next: Candle[];
    if (bucket === last.time) { const merged = { ...last, high: Math.max(last.high, c.high), low: Math.min(last.low, c.low), close: c.close }; if (merged.high === last.high && merged.low === last.low && merged.close === last.close) return; next = [...list.slice(0, -1), merged]; }
    else next = [...list.slice(-1999), ms > TF_MS.M5 ? begun(sets.M5, bucket, ms, c) : { time: bucket, open: c.open, high: c.high, low: c.low, close: c.close }];
    if (out === sets) out = { ...sets }; out[tf] = next;
  };
  for (const tf of TICK_TFS) fold(tf, tick);
  if (m1) fold('M1', m1); // the 1-minute chart gets the server's own 1-minute candle (the 5-minute one would put five minutes of range into one bar)
  return out;
}
/** Live candles through the server's `/api/history` route (which holds the data key). Refreshes each timeframe when a candle of it closes. */
export class LiveFeed extends Base implements Feed {
  readonly mode = 'live' as const; readonly label: string;
  private sets: CandleSet = {}; private timer: ReturnType<typeof setTimeout> | null = null; private error: string | null = null; private status = 'Loading…'; private stopped = false;
  /** Candles saved on this device: drawn at once, each timeframe until its real answer arrives. No tick is ever put on them. */
  private old: CandleSet = {}; private refreshedAt = 0;
  seed(saved: CandleSet) { const add = Object.entries(saved).filter(([tf, c]) => c?.length && !this.sets[tf as Timeframe]?.length && !this.old[tf as Timeframe]); if (!add.length) return; this.old = { ...this.old, ...Object.fromEntries(add) }; this.emit(); }
  /** Back from a sleep or a lost connection: asks for everything now instead of at the next close. */
  wake() { if (this.stopped || (!this.error && this.now() - this.refreshedAt < 30_000)) return; if (this.timer) clearTimeout(this.timer); this.timer = null; void this.refresh(this.tfs); }
  private take(tf: Timeframe, c: Candle[]) { this.sets = { ...this.sets, [tf]: c }; if (this.old[tf]) { const { [tf]: _, ...rest } = this.old; this.old = rest; } }
  constructor(private fetchHistory: HistoryFetcher, private tfs: Timeframe[] = ['M5', 'M15', 'H1', 'H4', 'D1', 'M1'], private limit = 500, private now: () => number = Date.now, symbol = 'XAUUSD', private fetchTick?: TickFetcher, private tickEveryMs = 5000, private openStream?: StreamOpener) { super(); this.label = `Live ${symbol}`; }
  snapshot(): Snapshot {
    if (this.dcache?.v !== this.version) {
      const build = (from: CandleSet) => { if (!this.derived.size) return from; const out: CandleSet = { ...from }; for (const tf of this.derived) { const base = DERIVED_FROM[tf]!, c = from[base]; if (c?.length) out[tf] = resample(c, base, tf, true); } return out; };
      const fresh = build(this.sets); this.dcache = { v: this.version, fresh, sets: Object.keys(this.old).length ? { ...build(this.old), ...fresh } : fresh };
    }
    return { sets: this.dcache.sets, fresh: this.dcache.fresh, version: this.version, status: this.status, error: this.error, replay: null };
  }
  private ticker: ReturnType<typeof setTimeout> | null = null; private ticking = false; private fast = false; tickedAt = 0;
  /** Timeframes built by combining a smaller one's candles (3, 10 and 30 minutes), recomputed whenever the candles change. */
  private derived = new Set<Timeframe>(); private dcache: { v: number; sets: CandleSet; fresh: CandleSet } | null = null;
  private raw = new Set<(c: Candle, m1?: Candle) => void>(); onTick(cb: (c: Candle, m1?: Candle) => void) { this.raw.add(cb); return () => { this.raw.delete(cb); }; }
  /** Loads a timeframe on request (1 minute) and keeps it in the refresh schedule from then on. */
  want(tf: Timeframe) { const base = DERIVED_FROM[tf]; if (base) { this.derived.add(tf); this.want(base); this.emit(); return; } if (this.tfs.includes(tf) || this.stopped) return; this.tfs = [...this.tfs, tf]; void this.fetchHistory(tf, this.limit).then((c) => { if (c.length && !this.stopped) { this.take(tf, c); this.emit(); } }).catch(() => { this.tfs = this.tfs.filter((x) => x !== tf); }); }
  private settleTimer: ReturnType<typeof setTimeout> | null = null; private unstream: (() => void) | null = null; private streamAt = 0; private lastTick: Candle | null = null; private lastM1: Candle | undefined = undefined; private lastEmit = 0; private emitTimer: ReturnType<typeof setTimeout> | null = null;
  start() {
    this.stopped = false; void this.refresh(this.tfs).then(() => { if (!this.stopped) this.settleTimer = setTimeout(() => void this.refresh(this.tfs, false), 4000); }); if (this.fetchTick && !this.ticker) this.loop(); // the second look picks up what the server was still fetching when the first answer came from its saved copy
    if (this.openStream && !this.unstream) this.unstream = this.openStream((c, m1) => { this.streamAt = this.now(); this.fold(c, true, m1); }, () => {});
  }
  stop() { this.stopped = true; if (this.timer) clearTimeout(this.timer); this.timer = null; if (this.settleTimer) clearTimeout(this.settleTimer); this.settleTimer = null; if (this.ticker) clearTimeout(this.ticker); this.ticker = null; this.unstream?.(); this.unstream = null; if (this.emitTimer) clearTimeout(this.emitTimer); this.emitTimer = null; }
  /** Folds one forming candle into every timeframe. Pushed ticks tell subscribers at most four times a second, so the analysis is not redone for every tick. */
  private fold(c: Candle, throttle: boolean, m1?: Candle) {
    const m5 = this.sets.M5; this.lastTick = c; this.lastM1 = m1; if (!m5?.length) return; if (c.time < (m5.at(-1)?.time ?? 0)) return; for (const l of this.raw) l(c, m1); const next = applyTick(this.sets, c, m1); if (next === this.sets) return; this.sets = next; this.tickedAt = this.now();
    if (!throttle) { this.emit(); return; } const wait = 250 - (Date.now() - this.lastEmit); if (wait <= 0) { this.lastEmit = Date.now(); this.emit(); } else if (!this.emitTimer) this.emitTimer = setTimeout(() => { this.emitTimer = null; this.lastEmit = Date.now(); if (!this.stopped) this.emit(); }, wait);
  }
  /** Every few seconds, or every second while the server has real-time ticks. */
  private loop() { this.ticker = setTimeout(() => { void this.tick().finally(() => { if (!this.stopped) this.loop(); }); }, this.fast ? Math.min(1000, this.tickEveryMs) : this.tickEveryMs); }
  /** Moves the forming candle: asks the server (which shares one vendor call between everyone) and folds the answer into every timeframe. */
  async tick() {
    if (this.ticking || !this.fetchTick || this.stopped || !this.sets.M5?.length) return; if (this.streamAt && this.now() - this.streamAt < 8000) return; this.ticking = true;
    try { const r = await this.fetchTick(); this.fast = !!r?.fast; if (r?.candle) this.fold(r.candle, false, r.m1); } catch { /* the next tick will try again */ } finally { this.ticking = false; }
  }
  /** Loads the timeframes all at once and shows each the moment it arrives, so the chart appears with the first answer instead of after the slowest one. */
  private async refresh(tfs: Timeframe[], reschedule = true) {
    if (tfs.length === 0) { if (!this.stopped && reschedule) this.schedule(); return; }
    if (tfs === this.tfs) this.refreshedAt = this.now();
    const results = await Promise.allSettled(tfs.map(async (tf) => {
      const c = await this.fetchHistory(tf, this.limit); if (this.stopped || !c.length) return;
      this.take(tf, c); if (this.lastTick && this.sets.M5?.length) this.sets = applyTick(this.sets, this.lastTick, this.lastM1); // the newest tick goes back on each timeframe as it arrives (a tick that came before the candles, or a vendor list that has no forming candle)
      const last = this.sets.M15?.at(-1); this.status = last ? `Live · last M15 candle ${new Date(last.time).toISOString().slice(11, 16)} UTC` : 'Live'; this.emit();
    }));
    const failed = results.find((r): r is PromiseRejectedResult => r.status === 'rejected');
    if (failed) { this.error = failed.reason instanceof Error ? failed.reason.message : 'Could not load live data.'; this.status = 'Live feed problem'; } else this.error = null;
    this.emit(); if (!this.stopped && reschedule) this.schedule();
  }
  /** The next wake-up is just after the next candle close, so the free plan's daily limit is not wasted on polling. */
  private schedule() {
    // Wakes at each 5-minute close (each minute while the 1-minute chart is on). While live ticks are flowing the 1-minute candles build themselves, so it does not ask the vendor for them.
    const t = this.now(), step = this.tfs.includes('M1') ? TF_MS.M1 : TF_MS.M5, next = (Math.floor(t / step) + 1) * step + 4000, ticking = this.streamAt > 0 && t - this.streamAt < 20_000;
    const closing = this.tfs.filter((tf) => ((next - 4000) % TF_MS[tf]) === 0 && !(tf === 'M1' && ticking));
    this.timer = setTimeout(() => void this.refresh(closing), Math.max(5000, this.error ? 60_000 : next - t));
  }
}
