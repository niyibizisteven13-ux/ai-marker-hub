import { describe, expect, it } from 'vitest';
import { clampSize, DEFAULT_LAYOUT, glassVars, parseLayout, sizeFromPointer } from './layout.js';

describe('adjustable layout', () => {
  it('keeps the panel between a usable minimum and 60 % of the screen', () => {
    expect(clampSize('right', 50, 1600, 900)).toBe(300); expect(clampSize('right', 5000, 1600, 900)).toBe(760); expect(clampSize('right', 5000, 800, 900)).toBe(480);
    expect(clampSize('bottom', 10, 1600, 900)).toBe(160); expect(clampSize('bottom', 9999, 1600, 900)).toBe(540); expect(clampSize('right', Number.NaN, 1600, 900)).toBe(380);
  });
  it('turns a pointer position into a size for each dock', () => {
    const box = { left: 0, right: 1600, bottom: 900 };
    expect(sizeFromPointer('right', 1200, 0, box)).toBe(400); expect(sizeFromPointer('left', 350, 0, box)).toBe(350); expect(sizeFromPointer('bottom', 0, 600, box)).toBe(300);
  });
  it('repairs bad saved data and keeps good data', () => {
    expect(parseLayout('not json')).toEqual(DEFAULT_LAYOUT); expect(parseLayout(null)).toEqual(DEFAULT_LAYOUT);
    expect(parseLayout(JSON.stringify({ dock: 'left', size: 420, open: false, glass: 250 }))).toEqual({ dock: 'left', size: 420, open: false, glass: 100 });
    expect(parseLayout(JSON.stringify({ dock: 'evil', size: 'x', glass: -4 }))).toEqual({ ...DEFAULT_LAYOUT, glass: 0 });
    expect(parseLayout(JSON.stringify({ dock: 'bottom' })).size).toBe(280);
  });
  it('more glass means a clearer panel and a stronger blur', () => { expect(Number(glassVars(100)['--glass-a'])).toBeLessThan(Number(glassVars(0)['--glass-a'])); expect(glassVars(0)['--glass-blur']).toBe('6px'); expect(glassVars(100)['--glass-blur']).toBe('36px'); });
});
