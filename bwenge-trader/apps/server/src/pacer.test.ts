import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createPacer } from './pacer.js';

/** Fake timers: real setTimeout and Date semantics, run instantly. */
const clock = () => ({ now: () => Date.now() - T0 });
let T0 = 0;
const settle = async <T>(p: Promise<T>) => { const out = p.then((v) => ({ v }), (e) => ({ e })); await vi.runAllTimersAsync(); return out; };

describe('the data vendor pacer', () => {
  beforeEach(() => { vi.useFakeTimers(); T0 = Date.now(); }); afterEach(() => { vi.useRealTimers(); });
  it('never starts more than the limit in any minute, and people go before background work', async () => {
    const c = clock(), p = createPacer({ perMinute: 4, ...c }), started: Array<[string, number]> = [];
    const job = (name: string) => async () => { started.push([name, c.now()]); return name; };
    const bg = [1, 2, 3, 4].map((i) => p.run(job(`bg${i}`), 'later')); const me = p.run(job('me'), 'now');
    await settle(Promise.all([...bg, me]));
    const first = started.filter(([, t]) => t < 60_000).map(([n]) => n); expect(first.length).toBeLessThanOrEqual(4); expect(first).toContain('me');
    expect(first.filter((n) => n.startsWith('bg')).length).toBeLessThanOrEqual(2); // background leaves two slots for people
    for (let i = 0; i < started.length; i++) expect(started.filter(([, t]) => t >= started[i]![1] && t < started[i]![1] + 60_000).length).toBeLessThanOrEqual(4);
  });
  it('waits a minute and retries once when the vendor says rate limit, then gives up with the error', async () => {
    const c = clock(), p = createPacer({ perMinute: 8, ...c }); let calls = 0;
    const flaky = async () => { calls++; if (calls === 1) throw Object.assign(new Error('limit'), { code: 'RATE_LIMIT' }); return 'ok'; };
    expect(await settle(p.run(flaky))).toEqual({ v: 'ok' }); expect(c.now()).toBeGreaterThanOrEqual(61_000); expect(p.status().rateLimited).toBe(1);
    const always = async () => { throw Object.assign(new Error('still limited'), { code: 'RATE_LIMIT' }); };
    expect(((await settle(p.run(always))) as { e: Error }).e.message).toBe('still limited');
    expect(((await settle(p.run(async () => { throw new Error('bad key'); }))) as { e: Error }).e.message).toBe('bad key'); // other errors are not retried
  });
});
