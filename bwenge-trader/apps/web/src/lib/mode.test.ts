import { describe, expect, it } from 'vitest';
import { loadFocus, loadStoredMode, pickInitialMode, saveFocus, saveMode, startingMode } from './mode.js';

const mem = () => { const m: Record<string, string> = {}; return { getItem: (k: string) => m[k] ?? null, setItem: (k: string, v: string) => { m[k] = v; } }; };
describe('which data to open with', () => {
  it('opens on LIVE by default whenever the server has live prices, and on the demo only when they are turned off', () => {
    expect(pickInitialMode(null, true)).toBe('live'); expect(pickInitialMode(null, false)).toBe('demo'); expect(pickInitialMode(null, null)).toBe('demo');
  });
  it('never opens generated prices when real ones are there, whatever was stored before', () => {
    expect(pickInitialMode('demo', true)).toBe('live'); expect(pickInitialMode('live', true)).toBe('live'); expect(pickInitialMode('live', false)).toBe('demo'); expect(pickInitialMode('file', true)).toBe('live');
  });
  it('remembers live and demo but not a file (the file is gone after a reload)', () => {
    const s = mem(); saveMode('live', s); expect(loadStoredMode(s)).toBe('live'); saveMode('file', s); expect(loadStoredMode(s)).toBe('live'); saveMode('demo', s); expect(loadStoredMode(s)).toBe('demo');
  });
  it('remembers chart-only mode', () => {
    const s = mem();
    expect(loadFocus(s)).toBe(false); saveFocus(true, s); expect(loadFocus(s)).toBe(true); saveFocus(false, s); expect(loadFocus(s)).toBe(false);
  });
});

describe('the first thing on screen', () => {
  it('starts on live data (the real candles load while the server is asked)', () => {
    expect(startingMode(null)).toBe('live'); expect(startingMode('live')).toBe('live'); expect(startingMode('demo')).toBe('live'); expect(startingMode('file')).toBe('live');
  });
});
