import { describe, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { MAX_ACTIVE, Watches, describe as say } from './watches.js';

const T = 1_800_000_000_000; const mk = (over = {}) => Watches.clean({ kind: 'above', price: 48795.26, note: 'break of resistance', ...over })!;
function rig() { const d = mkdtempSync(join(tmpdir(), 'w-')); let t = T; const w = new Watches(join(d, 'w.json'), () => t); return { w, d, at: (x: number) => { t = x; }, file: join(d, 'w.json') }; }
const PINE = '//@version=6\nindicator("Up")\nalertcondition(close > close[1], "Higher close", "up")\nplot(close)';
describe('script alerts', () => {
  const bars = (closes: number[]) => closes.map((c, i) => ({ time: T + (i - closes.length + 1) * 900_000, open: c, high: c + 1, low: c - 1, close: c, volume: 1 })), at = (closes: number[]) => { const candles = bars(closes); return { price: 1, closed: { M15: { time: candles[candles.length - 1]!.time + 900_000, close: closes[closes.length - 1]!, candles } } }; };
  it('fires on the candle where the condition is true, once, and keeps the code out of the text', () => {
    const { w, at: set } = rig(), a = w.add('u', 'BTCUSD', Watches.clean({ kind: 'script', code: PINE, title: 'Higher close', tf: 'M15' })!); expect(a.ok).toBe(true); expect(w.needsRun('BTCUSD', 'M15')).toBe(true); expect(say(w.active('u')[0]!)).toBe('BTCUSD Higher close (M15 candle)'); set(T + 900_000);
    expect(w.check('BTCUSD', at([5, 4, 3]))).toEqual([]); set(T + 1_800_000); const next = at([5, 4, 3, 6]); next.closed.M15.time += 900_000; expect(w.check('BTCUSD', next)).toHaveLength(1); expect(w.active('u')).toHaveLength(0);
  });
  it('refuses junk and too many, and a broken or endless script stays quiet', () => {
    expect(Watches.clean({ kind: 'script', code: '', title: 'x' })).toBeNull(); expect(Watches.clean({ kind: 'script', code: 'x'.repeat(60_001), title: 'x' })).toBeNull(); const { w } = rig(); for (let i = 0; i < 5; i++) expect(w.add('u', 'BTCUSD', Watches.clean({ kind: 'script', code: `${PINE}\n// ${i}`, title: 'Higher close' })!).ok).toBe(true); expect(w.add('u', 'BTCUSD', Watches.clean({ kind: 'script', code: `${PINE}//z`, title: 'Higher close' })!).ok).toBe(false);
    const r = rig(); r.w.add('u', 'BTCUSD', Watches.clean({ kind: 'script', code: '//@version=6\nindicator("x")\nwhile true\n    a = 1', title: 'Higher close' })!); const t0 = performance.now(); expect(r.w.check('BTCUSD', at([1, 2, 3]))).toEqual([]); expect(performance.now() - t0).toBeLessThan(5000);
  });
});
describe('watches', () => {
  it('cleans what the agent sends: kind, price, timeframe and hours are bounded; junk is refused', () => {
    expect(Watches.clean({ kind: 'above', price: '48795.2649', hours: 9999, tf: 'M1', note: '  a   b ' })).toEqual({ kind: 'above', price: 48795.26, tf: 'M15', note: 'a b', hours: 720, recheck: false });
    expect(Watches.clean({ kind: 'sideways', price: 1 })).toBeNull(); expect(Watches.clean({ kind: 'below', price: -5 })).toBeNull(); expect(Watches.clean({ kind: 'below', price: 'x' })).toBeNull(); expect(Watches.clean(null)).toBeNull(); expect(Watches.clean({ kind: 'below', price: 5, hours: 0 })!.hours).toBe(24);
  });
  it('fires a touch alert once when price reaches the level, in the right direction only', () => {
    const { w, d } = rig(); const a = w.add('u1', 'BTCUSD', mk()); expect(a.ok).toBe(true); const b = w.add('u1', 'BTCUSD', mk({ kind: 'below', price: 48287.99 }));
    expect(w.check('BTCUSD', { price: 48600, closed: {} })).toEqual([]); expect(w.check('XAUUSD', { price: 99999, closed: {} })).toEqual([]);
    const hit = w.check('BTCUSD', { price: 48801, closed: {} }); expect(hit.map((x) => x.id)).toEqual([a.ok ? a.watch.id : '']); expect(hit[0]).toMatchObject({ status: 'fired', firedPrice: 48801 }); expect(w.check('BTCUSD', { price: 48900, closed: {} })).toEqual([]); expect(b.ok && w.active('u1').length).toBe(1); rmSync(d, { recursive: true, force: true });
  });
  it('a close alert uses only a candle that CLOSED after the alert was made, never the forming price', () => {
    const { w, d, at } = rig(); w.add('u1', 'BTCUSD', mk({ kind: 'close_above', tf: 'M15' }));
    expect(w.check('BTCUSD', { price: 49500, closed: {} })).toEqual([]); expect(w.check('BTCUSD', { price: 49500, closed: { M15: { time: T - 900_000, close: 49000 } } })).toEqual([]); expect(w.check('BTCUSD', { price: 48000, closed: { M5: { time: T + 1, close: 49000 } } })).toEqual([]);
    at(T + 900_000); expect(w.check('BTCUSD', { price: 48000, closed: { M15: { time: T + 600_000, close: 48790 } } })).toEqual([]); expect(w.check('BTCUSD', { price: 48000, closed: { M15: { time: T + 600_000, close: 48800 } } })).toHaveLength(1); rmSync(d, { recursive: true, force: true });
  });
  it('expires, cancels (only your own), limits how many, refuses duplicates, and survives a restart', () => {
    const { w, d, at, file } = rig(); const a = w.add('u1', 'XAUUSD', mk({ hours: 2 })); expect(w.add('u1', 'XAUUSD', mk({ hours: 2 }))).toMatchObject({ ok: false }); expect(w.cancel('u2', a.ok ? a.watch.id : '')).toBe(false);
    expect(new Watches(file, () => T).active('u1')).toHaveLength(1); at(T + 3 * 3_600_000); expect(w.active('u1')).toEqual([]); expect(w.recent('u1')[0]!.status).toBe('expired');
    at(T); for (let i = 0; i < MAX_ACTIVE; i++) expect(w.add('u3', 'XAUUSD', mk({ price: 100 + i })).ok).toBe(true); expect(w.add('u3', 'XAUUSD', mk({ price: 999 }))).toMatchObject({ ok: false }); expect(w.add('u4', 'XAUUSD', mk({ price: 999 })).ok).toBe(true);
    const c = w.add('u5', 'BTCUSD', mk({ price: 5 })); expect(c.ok && w.cancel('u5', c.watch.id)).toBe(true); expect(say({ kind: 'close_below', price: 5, tf: 'H1', symbol: 'BTCUSD' })).toContain('closes below (H1 candle) 5'); rmSync(d, { recursive: true, force: true });
  });
});

describe('who an alert is emailed to', () => {
  it('keeps a valid address (lowercased) and ignores a bad one', () => {
    const { w, d } = rig(); const a = w.add('u1', 'XAUUSD', mk({ price: 1 }), 'Me@X.com'), b = w.add('u2', 'XAUUSD', mk({ price: 2 }), 'not an email'), c = w.add('u3', 'XAUUSD', mk({ price: 3 }));
    expect(a.ok && a.watch.email).toBe('me@x.com'); expect(b.ok && b.watch.email).toBeUndefined(); expect(c.ok && c.watch.email).toBeUndefined(); rmSync(d, { recursive: true, force: true });
  });
  it('indicator alerts fire on the closed candle that crosses, not on one already there', () => {
    const { w, d, at } = rig(); const up = Array.from({ length: 60 }, (_, i) => 100 - i * 0.1), r = w.add('u1', 'BTCUSD', mk({ kind: 'rsi_above', price: 70, tf: 'H1' })), e = w.add('u1', 'BTCUSD', mk({ kind: 'ema_above', price: 20.4, tf: 'H1' })); expect(r.ok && e.ok).toBe(true); expect(e.ok && e.watch.price).toBe(20); expect(w.needsRun('BTCUSD', 'H1')).toBe(true); expect(w.needsRun('BTCUSD', 'H4')).toBe(false);
    at(T + 1000); expect(w.check('BTCUSD', { price: 94, closed: { H1: { time: T + 500, close: 94, closes: up } } })).toEqual([]);
    const cross = [...up, 130]; expect(w.check('BTCUSD', { price: 130, closed: { H1: { time: T - 1, close: 130, closes: cross } } })).toEqual([]); // closed before the alert was made
    expect(w.check('BTCUSD', { price: 130, closed: { H1: { time: T + 900, close: 130, closes: cross } } }).map((x) => x.kind).sort()).toEqual(['ema_above', 'rsi_above']);
    w.add('u1', 'BTCUSD', mk({ kind: 'rsi_above', price: 70, tf: 'H1' })); at(T + 5000); expect(w.check('BTCUSD', { price: 131, closed: { H1: { time: T + 4000, close: 131, closes: [...cross, 131] } } })).toEqual([]); // above already
    expect(Watches.clean({ kind: 'rsi_above', price: 120 })).toBeNull(); expect(Watches.clean({ kind: 'ema_below', price: 5000 })).toBeNull(); rmSync(d, { recursive: true, force: true });
  });
});
