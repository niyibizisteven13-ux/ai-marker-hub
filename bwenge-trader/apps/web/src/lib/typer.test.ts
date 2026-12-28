import { afterEach, describe, expect, it, vi } from 'vitest';
import { createTyper, pace, tidy } from './typer.js';

describe('typing', () => {
  afterEach(() => vi.unstubAllGlobals());
  it('moves on at least one letter, never past the end, and faster when more waits', () => {
    expect(pace(5, 1)).toBe(1); expect(pace(3, 1000)).toBe(3); expect(pace(900, 16)).toBeGreaterThan(pace(20, 16)); expect(pace(900, 16, true)).toBeGreaterThan(pace(900, 16));
    let left = 600, ms = 0; while (left > 0) { left -= pace(left, 16, true); ms += 16; } expect(ms).toBeLessThan(700);
  });
  it('hides a bold mark that is not closed yet', () => { expect(tidy('Stop at **2396')).toBe('Stop at 2396'); expect(tidy('a **b** c')).toBe('a **b** c'); expect(tidy('a **b*')).toBe('a b'); expect(tidy('a *')).toBe('a '); });
  it('types in steps, then says when it is done', async () => {
    const frames: Array<(t: number) => void> = []; vi.stubGlobal('document', { hidden: false, addEventListener() {}, removeEventListener() {} }); vi.stubGlobal('requestAnimationFrame', (f: (t: number) => void) => frames.push(f)); vi.stubGlobal('cancelAnimationFrame', () => {});
    const seen: string[] = [], t = createTyper((s) => seen.push(s)); t.add('Gold is above the zone.'); let done = false; const end = t.finish().then(() => { done = true; }); let at = 0; while (frames.length) frames.shift()!((at += 16)); await end;
    expect(done).toBe(true); expect(seen.length).toBeGreaterThan(2); expect(seen.at(-1)).toBe('Gold is above the zone.'); expect(seen.every((s) => 'Gold is above the zone.'.startsWith(s))).toBe(true);
    t.reset(); expect(seen.at(-1)).toBe(''); await t.finish();
  });
  it('gives everything at once where nothing can move', async () => { const seen: string[] = [], t = createTyper((s) => seen.push(s)); t.add('Hi.'); await t.finish(); expect(seen).toEqual(['Hi.']); });
});
