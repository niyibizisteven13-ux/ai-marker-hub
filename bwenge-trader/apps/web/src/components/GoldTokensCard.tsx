import { useEffect, useRef, useState } from 'react';
import { Icon } from '@bwenge/ui';

interface Token { id: string; symbol: string; name: string; price: number; change24h: number | null; high24h: number | null; low24h: number | null; volume24h: number | null; gap: number | null; updatedAt: number; move?: number; movedAt?: number | null }
interface GoldTokens { tokens: Token[]; spot: number | null; spotOpen: boolean; asOf: number; spark?: Array<[number, number]> }
const sign = (v: number, d = 2) => `${v >= 0 ? '+' : ''}${v.toFixed(d)}`;
const ago = (ms: number) => (ms < 60_000 ? `${Math.max(0, Math.round(ms / 1000))}s` : `${Math.round(ms / 60_000)}m`);
const EVERY = 10_000;

/** A small line of PAX Gold over the last 24 hours, with the live token price as the last point. */
function Spark({ pts, last }: { pts: Array<[number, number]>; last: number }) {
  const all = [...pts.map((p) => p[1]), last]; if (all.length < 3) return null;
  const lo = Math.min(...all), hi = Math.max(...all), W = 280, H = 44, y = (v: number) => (hi === lo ? H / 2 : H - 3 - ((v - lo) / (hi - lo)) * (H - 6));
  const d = all.map((v, i) => `${i ? 'L' : 'M'}${((i / (all.length - 1)) * W).toFixed(1)},${y(v).toFixed(1)}`).join(''), up = last >= all[0]!;
  return <svg className="gtspark" viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`PAX Gold over 24 hours: ${all[0]!.toFixed(2)} to ${last.toFixed(2)}`}>
    <path d={`${d}L${W},${H}L0,${H}Z`} className={up ? 'fill up' : 'fill down'} /><path d={d} className={up ? 'ln up' : 'ln down'} /><circle cx={W} cy={y(last)} r="3" className={up ? 'dot up' : 'dot down'} />
  </svg>;
}

/**
 * Gold on CoinGecko: the two gold-backed tokens (one troy ounce each), as live as CoinGecko allows. It asks every 10 seconds (the server asks
 * CoinGecko at most every 20; CoinGecko itself updates about once a minute). A new price flashes green or red with the size of the move. The gap to the
 * chart follows the chart's own live price, so it moves on every tick. Hidden when the server has CoinGecko turned off.
 */
export function GoldTokensCard({ spot, onTick }: { spot?: number | null; /** The chart's live ticks: the gap follows them at once. */ onTick?: (cb: (c: { close: number }) => void) => () => void }) {
  const [tickPx, setTickPx] = useState<number | null>(null);
  useEffect(() => { if (!onTick) return; let raf = 0, px = 0; const off = onTick((c) => { px = c.close; if (!raf) raf = requestAnimationFrame(() => { raf = 0; setTickPx(px); }); }); return () => { off(); cancelAnimationFrame(raf); }; }, [onTick]);
  const [g, setG] = useState<GoldTokens | null>(null), [, tick] = useState(0), seen = useRef(new Map<string, { price: number; move: number; at: number }>());
  useEffect(() => {
    let alive = true; const load = () => fetch('/api/gold-tokens').then((r) => (r.ok ? r.json() : Promise.reject())).then((j: GoldTokens) => {
      if (!alive || !Array.isArray(j.tokens)) return;
      for (const t of j.tokens) { const was = seen.current.get(t.id); if (!was) seen.current.set(t.id, { price: t.price, move: t.move ?? 0, at: t.movedAt ?? 0 }); else if (was.price !== t.price) seen.current.set(t.id, { price: t.price, move: Math.round((t.price - was.price) * 100) / 100, at: Date.now() }); }
      setG(j);
    }).catch(() => {});
    void load(); const id = setInterval(load, EVERY), clock = setInterval(() => tick((n) => n + 1), 1000);
    return () => { alive = false; clearInterval(id); clearInterval(clock); };
  }, []);
  if (!g || !g.tokens.length) return null;
  const live = tickPx ?? spot ?? g.spot, avg = g.tokens.reduce((a, t) => a + t.price, 0) / g.tokens.length, weekend = !g.spotOpen && g.spot !== null, now = Date.now(), newest = Math.max(...g.tokens.map((t) => t.updatedAt));
  return (
    <div className="card goldtok" data-testid="gold-tokens"><h4><Icon name="sparkle" size={14} />Gold on CoinGecko<span className="gtlive" title="CoinGecko updates its prices about once a minute"><i />{ago(now - newest)} ago</span></h4>
      {g.tokens.map((t) => { const m = seen.current.get(t.id), fresh = !!m && m.at > 0 && now - m.at < 4000, dir = m && m.move !== 0 ? (m.move > 0 ? 'up' : 'down') : '';
        return <div key={t.id} className="gtrow" title={`${t.name} · 24h range ${t.low24h?.toFixed(2) ?? '?'}–${t.high24h?.toFixed(2) ?? '?'}`}>
          <b>{t.symbol}</b>
          <em key={`${t.price}`} className={`gtprice ${dir} ${fresh ? 'flash' : ''}`}>{t.price.toFixed(2)}</em>
          <span className={`gtmove ${dir}`} title="Last move">{dir ? `${dir === 'up' ? '▲' : '▼'} ${Math.abs(m!.move).toFixed(2)}` : '—'}</span>
          <span className={`gtchg ${(t.change24h ?? 0) >= 0 ? 'up' : 'down'}`} title="24 hours">{t.change24h === null ? '–' : `${sign(t.change24h)}%`}</span>
          <span className="gtgap" title="Gap to the chart's live price">{live ? sign(t.price - live) : ''}</span>
        </div>; })}
      {g.spark && g.spark.length > 2 && <Spark pts={g.spark} last={g.tokens[0]!.price} />}
      <p className="tiny">{weekend
        ? `Spot gold is closed at ${g.spot!.toFixed(2)}. The tokens trade at ${avg.toFixed(2)} (${sign(avg - g.spot!)}): a hint of the gap at the open, not a promise.`
        : 'One troy ounce of vaulted gold per token, trading all week. Columns: price, last move, 24h, gap to the chart (live). CoinGecko refreshes about once a minute.'}</p>
    </div>
  );
}
