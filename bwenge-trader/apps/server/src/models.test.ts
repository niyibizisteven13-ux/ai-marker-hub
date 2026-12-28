import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { AiError } from './claude.js';
import { createModels, skill, type ModelsOptions } from './models.js';

const DAY = 86_400_000, T = Date.UTC(2026, 11, 1, 12);
const kit = (over: Partial<ModelsOptions> = {}) => { let t = T; const file = join(mkdtempSync(join(tmpdir(), 'models-')), 'models.json'), o: ModelsOptions = { file, brains: () => [{ id: 'patterns', on: true, n: 5, at: T, score: 0.5, base: 0.5, markets: [{ symbol: 'XAUUSD', n: 5, at: T, score: 0.52 }, { symbol: 'EURUSD', n: 0, at: 0, score: null }] }], ask: {}, name: {}, runs: () => [], now: () => t, ...over }; return { file, o, m: createModels(o), pass: (ms: number) => { t += ms; } }; };

describe('the owner watches the models', () => {
  it('keeps one lesson a day for each market, and carries a score over the days between', () => {
    const k = kit(), gold = (score: number | null, better = false) => k.m.note({ id: 'patterns:XAUUSD', score, base: 0.5, n: 10, better });
    gold(0.5, true); gold(0.52); k.pass(DAY); k.m.note({ id: 'patterns:EURUSD', score: 0.56, base: 0.5, n: 4, better: false }); k.pass(DAY); gold(null); k.pass(DAY); gold(0.6);
    const b = k.m.view().brains[0]!; expect(b.line.map((p) => [p.score, p.of])).toEqual([[0.52, 1], [0.54, 2], [0.58, 2]]); expect(b).toMatchObject({ better: 1, lessons: 4, score: 0.58 }); expect(b.markets![0]).toMatchObject({ name: 'Gold', better: 1 });
    expect(createModels(k.o).view().brains[0]!.line).toHaveLength(3); // it is still there after a restart
    expect(k.m.view().steps[0]).toMatchObject({ id: 'patterns', market: 'Gold' });
  });
  it('an older lesson never writes over a newer one, and a broken file does not stop it', () => { const k = kit(); k.m.note({ id: 'trend', score: 0.5, base: 0.4, n: 1, better: false }); k.m.note({ id: 'trend', score: 0.1, base: 0.4, n: 1, better: false, at: T - 1000 }); expect(k.m.view().steps.map((s) => s.score)).toEqual([0.5]); writeFileSync(k.file, '{bad'); expect(createModels(k.o).view().steps).toEqual([]); });
  it('a side with too few candles is not counted', () => { expect(skill({ buy: { verdict: 'useful', auc: 0.6 }, sell: { verdict: 'too_few', auc: 0.5 } })).toBe(0.6); expect(skill({ buy: { verdict: 'too_few', auc: 0.5 }, sell: { verdict: 'too_few', auc: 0.5 } })).toBeNull(); expect(skill(null)).toBeNull(); });
  it('asks when nobody did for an hour, tells the owner after two failures, and once it is back', async () => {
    let asked = 0, down = false; const told: boolean[] = [], runs: Array<{ at: number; ms: number; user: string; error?: string; usage?: { model: string } }> = []; const k = kit({ runs: () => runs, onChange: (ok) => told.push(ok), ask: { lite: async (say) => { asked++; if (down) throw new AiError('FAILED', 'Lite stopped answering. Try again.'); say('Gold is '); say('going up.'); return 'Gold is going up.'; } } });
    await k.m.tick(); expect(asked).toBe(1); expect(k.m.last('lite')).toMatchObject({ ok: true, text: 'Gold is going up.', person: false }); await k.m.tick(); expect(asked).toBe(1);
    k.pass(50 * 60_000); runs.push({ at: T + 50 * 60_000, ms: 9000, user: 'ann', usage: { model: 'lite' } }); k.pass(30 * 60_000); await k.m.tick(); expect(asked).toBe(1); expect(k.m.view().ai.lite).toMatchObject({ answers: 1, failed: 0, usual: 9000, last: { person: true } });
    runs.push({ at: T + 79 * 60_000, ms: 5, user: 'ann', error: 'Stopped.', usage: { model: 'lite' } }); expect(k.m.view().ai.lite.failed).toBe(0); // the person stopped it
    down = true; k.pass(DAY / 12); await k.m.tick(); expect(told).toEqual([]); await k.m.tick(); await k.m.tick(); expect(told).toEqual([false]); expect(k.m.last('lite')).toMatchObject({ ok: false }); down = false; await k.m.tick(); expect(told).toEqual([false, true]);
  });
  it('one check at a time, and the words show while they come', async () => { let go = () => {}, asked = 0; const k = kit({ ask: { lite: (say) => { asked++; say('Gold'); return new Promise((ok) => { go = () => ok('Gold is up.'); }); } } }), p = k.m.check('lite'); void k.m.check('lite'); expect(asked).toBe(1); expect(k.m.view().ai.lite.now).toMatchObject({ text: 'Gold', ok: null }); go(); await p; expect(k.m.view().ai.lite.now).toBeNull(); expect(await k.m.check('main')).toBeNull(); });
});
