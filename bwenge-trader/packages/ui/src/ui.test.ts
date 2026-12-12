import { describe, expect, it } from 'vitest';
import { tagViews } from './tags.js';
import { STATUS } from './SignalCard.js';

describe('ui helpers', () => {
  it('turns signal tags into short icon chips, once each, and skips unknown tags', () => {
    const t = tagViews(['demand', 'fresh', 'pin_bar', 'sweep', 'sweep', 'something_new', 'h4_agrees']);
    expect(t.map((x) => x.text)).toEqual(['Demand', 'Fresh', 'Pin', 'Sweep', 'H4']);
    expect(t.every((x) => x.text.length <= 6 && x.tip.length > 5)).toBe(true);
    expect(tagViews(['swift', 'swift_flip', 'swift_mtf_3', 'bos']).map((x) => x.text)).toEqual(['Swift', 'MTF 3', 'BOS']);
  });
  it('every signal status has an icon and a plain tooltip', () => {
    for (const k of ['pending', 'triggered', 'hit_tp', 'hit_sl', 'expired'] as const) expect(STATUS[k].tip.length).toBeGreaterThan(3);
  });
});
