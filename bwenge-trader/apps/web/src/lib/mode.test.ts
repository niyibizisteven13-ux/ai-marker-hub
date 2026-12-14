import { describe, expect, it } from 'vitest';
import { loadChartMode, loadChartSource, loadFocus, loadStoredMode, pickInitialMode, saveChartMode, saveChartSource, saveFocus, saveMode, startingMode, TV_INTERVAL, visibleFor } from './mode.js';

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
  it('chart detail levels: bare draws candles only, clean and full keep the drawings', () => {
    expect(visibleFor('bare', [1, 2], [3], true)).toEqual({ drawings: [], signals: [], ema: false, markers: false });
    expect(visibleFor('clean', [1, 2], [3], true)).toEqual({ drawings: [1, 2], signals: [3], ema: true, markers: true }); expect(visibleFor('full', [1], [], false).ema).toBe(false);
  });
  it('remembers the detail level and chart-only mode', () => {
    const s = mem(); expect(loadChartMode(s)).toBe('clean'); saveChartMode('bare', s); expect(loadChartMode(s)).toBe('bare'); saveChartMode('full', s); expect(loadChartMode(s)).toBe('full');
    expect(loadFocus(s)).toBe(false); saveFocus(true, s); expect(loadFocus(s)).toBe(true); saveFocus(false, s); expect(loadFocus(s)).toBe(false);
  });
});

describe('the first thing on screen', () => {
  it('starts on live data (the real candles load while the server is asked), unless the person chose the demo', () => {
    expect(startingMode(null)).toBe('live'); expect(startingMode('live')).toBe('live'); expect(startingMode('demo')).toBe('demo'); expect(startingMode('file')).toBe('live');
  });
});
