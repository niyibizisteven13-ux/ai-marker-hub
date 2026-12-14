/**
 * Live gold movement without a key: PAX Gold (one troy ounce of vaulted gold per token) trades all the time on exchanges with free live feeds,
 * and moves with spot gold second by second, a few dollars apart. The anchor measures that gap against real XAU/USD candle closes and takes it
 * off every token price, so the chart keeps spot levels and only the movement comes from the token.
 *
 * It gives nothing (and the chart falls back to the data vendor) while spot gold is closed, before the first measurement, or when the last
 * measurement is too old to trust.
 */
export interface GoldAnchor {
  /** A token price at a time (every tick from the feed). */
  record(price: number, at: number): void;
  /** A real spot close at a time: measures the gap against the token price at that moment. */
  spot(close: number, at: number): boolean;
  /** The token price turned into a spot price, or null when it cannot be trusted now. */
  adjust(price: number): number | null;
  /** True when a new measurement is needed (none yet, or too old). */
  stale(): boolean;
  status(): { gap: number | null; samples: number; measuredAt: number };
}

export function createGoldAnchor(o: { isOpen: () => boolean; now?: () => number; /** A measurement is trusted this long (default 45 minutes). */ maxAgeMs?: number; /** How close a token price must be to the spot close's time (default 90 s). */ windowMs?: number }): GoldAnchor {
  const now = o.now ?? Date.now, maxAge = o.maxAgeMs ?? 45 * 60_000, windowMs = o.windowMs ?? 90_000, keepMs = 3 * 3_600_000;
  const hist: Array<[number, number]> = []; let gap: number | null = null, samples = 0, measuredAt = 0;
  const tokenAt = (t: number): number | null => {
    let best: [number, number] | null = null;
    for (let i = hist.length - 1; i >= 0; i--) { const h = hist[i]!; if (h[0] <= t) { best = h; break; } }
    if (!best || t - best[0] > windowMs) { const after = hist.find((h) => h[0] > t); if (after && after[0] - t <= windowMs && (!best || after[0] - t < t - best[0])) return after[1]; }
    return best && t - best[0] <= windowMs ? best[1] : null;
  };
  return {
    record(price, at) {
      if (!Number.isFinite(price) || price <= 0) return; const last = hist[hist.length - 1];
      if (last && at - last[0] < 1000) { last[1] = price; return; } // one sample a second is plenty
      hist.push([at, price]); const cut = at - keepMs; while (hist.length && hist[0]![0] < cut) hist.shift();
    },
    spot(close, at) {
      const tk = tokenAt(at); if (tk === null || !Number.isFinite(close) || close <= 0) return false;
      const d = tk - close; if (Math.abs(d) > close * 0.02) return false; // more than 2% apart: one of the two prices is wrong
      gap = gap === null || now() - measuredAt > maxAge ? d : gap * 0.6 + d * 0.4; samples++; measuredAt = now(); return true;
    },
    adjust(price) { if (gap === null || now() - measuredAt > maxAge || !o.isOpen() || !Number.isFinite(price)) return null; return Math.round((price - gap) * 100) / 100; },
    stale: () => gap === null || now() - measuredAt > 20 * 60_000,
    status: () => ({ gap: gap === null ? null : Math.round(gap * 100) / 100, samples, measuredAt }),
  };
}
