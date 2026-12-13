import { useEffect, useRef, useState } from 'react';
import type { Timeframe } from '@bwenge/engine';
import { getZone } from '../lib/tz.js';
import { TV_INTERVAL } from '../lib/mode.js';

declare global { interface Window { TradingView?: { widget: new (o: Record<string, unknown>) => unknown } } }
const SRC = 'https://s3.tradingview.com/tv.js';
let loading: Promise<void> | null = null;
const loadScript = () => (loading ??= new Promise<void>((ok, no) => { if (window.TradingView) return ok(); const s = document.createElement('script'); s.src = SRC; s.async = true; s.onload = () => ok(); s.onerror = () => { loading = null; no(new Error('TradingView could not be loaded.')); }; document.head.appendChild(s); }));

/**
 * TradingView's own free chart widget, showing the real XAUUSD chart with TradingView's data. It is TradingView's page inside a frame, so the
 * zones Bwenge finds cannot be drawn on it; the signal panel beside it gives the levels, and the Pine button puts them on the person's own chart.
 */
export function TradingViewChart({ tf, symbol = 'OANDA:XAUUSD' }: { tf: Timeframe; symbol?: string }) {
  const host = useRef<HTMLDivElement>(null); const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let dead = false; setError(null); const el = host.current; if (!el) return; el.innerHTML = '';
    const target = document.createElement('div'); target.id = `tv_${Math.random().toString(36).slice(2, 8)}`; target.style.height = '100%'; el.appendChild(target);
    loadScript().then(() => {
      if (dead || !window.TradingView) return;
      new window.TradingView.widget({ autosize: true, symbol, interval: TV_INTERVAL[tf], timezone: getZone() === 'device' ? Intl.DateTimeFormat().resolvedOptions().timeZone || 'Etc/UTC' : getZone(), theme: 'dark', style: '1', locale: 'en', toolbar_bg: '#0b0e13', backgroundColor: '#0b0e13', enable_publishing: false, allow_symbol_change: false, withdateranges: true, hide_side_toolbar: false, container_id: target.id });
    }).catch((e: Error) => { if (!dead) setError(e.message); });
    return () => { dead = true; el.innerHTML = ''; };
  }, [tf, symbol]);
  return <div className="chart tvchart" data-testid="tv-chart" ref={host}>{error && <div className="tverr">{error} Check your connection or an ad blocker, then reload.</div>}</div>;
}
