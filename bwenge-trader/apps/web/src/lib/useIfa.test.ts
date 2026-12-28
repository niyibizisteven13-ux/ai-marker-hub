import { describe, expect, it } from 'vitest';
import { ideaDrawings, ideaPlan, type Idea } from './useIfa.js';

const base: Idea = { id: 'X-falling_wedge-1', at: 100, shape: 'falling wedge', side: 'long', stage: 'broke', points: [{ t: 0, price: 10 }, { t: 20, price: 6 }, { t: 40, price: 8 }, { t: 60, price: 5 }], edged: true, level: 5, chance: 0.5, base: 0.42, proven: false, plan: { entry: 7, stop: 5, target: 10 } };
describe('drawing what the brain proposes', () => {
  it('two edges through points 1-3 and 2-4, with every point numbered', () => {
    const d = ideaDrawings(base), t = d.filter((x) => x.type === 'trend'); expect(t).toHaveLength(2); expect(t[0]).toMatchObject({ t1: 0, p1: 10, t2: 80, p2: 6, label: 'Falling wedge' }); expect(t[1]).toMatchObject({ t1: 20, p1: 6, t2: 100, p2: 4 }); expect(d.filter((x) => x.type === 'note').map((x) => x.type === 'note' && x.text)).toEqual(['1', '2', '3', '4']); expect(d.every((x) => x.id.startsWith('ai-'))).toBe(true);
  });
  it('other shapes from point to point, with the line to cross', () => { const d = ideaDrawings({ ...base, shape: 'double top', side: 'short', edged: false, points: base.points.slice(0, 3) }); expect(d.filter((x) => x.type === 'trend')).toHaveLength(2); expect(d.at(-1)).toMatchObject({ type: 'line', kind: 'support', price: 5, label: 'Double top' }); });
  it('a trade only when there is one', () => { expect(ideaPlan(base)).toMatchObject({ direction: 'long', targets: [10], rr: 1.5, risk: 2 }); expect(ideaPlan({ ...base, plan: null })).toBeNull(); });
});
