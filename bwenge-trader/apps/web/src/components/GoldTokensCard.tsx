import { useEffect, useState } from 'react';
import { Icon } from '@bwenge/ui';

interface Token { id: string; symbol: string; name: string; price: number; change24h: number | null; high24h: number | null; low24h: number | null; volume24h: number | null; gap: number | null }
interface GoldTokens { tokens: Token[]; spot: number | null; spotOpen: boolean; asOf: number }
const sign = (v: number, d = 2) => `${v >= 0 ? '+' : ''}${v.toFixed(d)}`;

/**
 * Gold on CoinGecko: the two gold-backed tokens (one troy ounce each) next to the chart's spot price. They trade all week, so while spot gold is
 * closed this shows where gold is heading. Refreshed every minute; hidden when the server has CoinGecko turned off.
 */
export function GoldTokensCard() {
  const [g, setG] = useState<GoldTokens | null>(null);
  useEffect(() => {
    let alive = true; const load = () => fetch('/api/gold-tokens').then((r) => (r.ok ? r.json() : Promise.reject())).then((j: GoldTokens) => { if (alive && Array.isArray(j.tokens)) setG(j); }).catch(() => {});
    void load(); const id = setInterval(load, 60_000); return () => { alive = false; clearInterval(id); };
  }, []);
  if (!g || !g.tokens.length) return null;
  const avg = g.tokens.reduce((a, t) => a + t.price, 0) / g.tokens.length, weekend = !g.spotOpen && g.spot !== null;
  return (
    <div className="card goldtok" data-testid="gold-tokens"><h4><Icon name="sparkle" size={14} />Gold on CoinGecko<span className="olpill">{weekend ? 'Spot closed' : 'Cross-check'}</span></h4>
      {g.tokens.map((t) => <div key={t.id} className="gtrow" title={t.name}>
        <b>{t.symbol}</b><span className="gtname">{t.name}</span><em>{t.price.toFixed(2)}</em>
        <span className={`gtchg ${(t.change24h ?? 0) >= 0 ? 'up' : 'down'}`}>{t.change24h === null ? '–' : `${sign(t.change24h)}%`}</span>
        <span className="gtgap" title="Difference from the chart's spot price">{t.gap === null ? '' : sign(t.gap)}</span>
      </div>)}
      <p className="tiny">{weekend
        ? `Spot gold is closed at ${g.spot!.toFixed(2)}. The tokens trade at ${avg.toFixed(2)} (${sign(avg - g.spot!)}): a hint of the gap at the open, not a promise.`
        : 'Each token is one troy ounce of vaulted gold and trades all week. The last column is the gap to the chart; a few dollars either way is normal.'}</p>
    </div>
  );
}
