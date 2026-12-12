import { describe, expect, it } from 'vitest';
import { loadChartSource, loadStoredMode, pickInitialMode, saveChartSource, saveMode, TV_INTERVAL } from './mode.js';

const mem = () => { const m: Record<string, string> = {}; return { getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => { m[k] = v; } }; };
describe('which data to open with', () => {
  it('opens on LIVE by default whenever the server has a data key, and on the demo when it has not', () => {
    expect(pickInitialMode(null, true)).toBe('live'); expect(pickInitialMode(null, false)).toBe('demo'); expect(pickInitialMode(null, null)).toBe('demo');
  });
  it('respects a choice the person made, but never opens live when it is not available', () => {
    expect(pickInitialMode('demo', true)).toBe('demo'); expect(pickInitialMode('live', true)).toBe('live'); expect(pickInitialMode('live', false)).toBe('demo'); expect(pickInitialMode('file', true)).toBe('live');
  });
  it('remembers live and demo but not a file (the file is gone after a reload)', () => {
    const s = mem(); saveMode('live', s); expect(loadStoredMode(s)).toBe('live'); saveMode('file', s); expect(loadStoredMode(s)).toBe('live'); saveMode('demo', s); expect(loadStoredMode(s)).toBe('demo');
  });
  it('remembers which chart was last used and maps timeframes to TradingView codes', () => {
    const s = mem(); expect(loadChartSource(s)).toBe('bwenge'); saveChartSource('tv', s); expect(loadChartSource(s)).toBe('tv'); expect(TV_INTERVAL.M15).toBe('15'); expect(TV_INTERVAL.H1).toBe('60'); expect(TV_INTERVAL.D1).toBe('D');
  });
});
