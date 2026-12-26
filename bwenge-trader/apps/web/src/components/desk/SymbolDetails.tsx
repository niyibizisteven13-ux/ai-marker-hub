import { useEffect, useState } from 'react';
import { newsMatters, specOf, type SymbolId } from '@bwenge/data';
import { ago, liveChange, px, recordText, sidePct, useLivePrice, type MarketRow, type News } from '../../lib/markets.js';
import type { ScreenRow } from '../pro/Screener.js';

/** One place reads the screener's numbers, so the panel never asks twice. */
export function useScreen(id: SymbolId, on: boolean): ScreenRow | null {
  const [rows, setRows] = useState<ScreenRow[] | null>(null);
  useEffect(() => { if (!on) return; let go = true; const load = () => fetch('/api/screener?tf=H1').then((r) => (r.ok ? r.json() : Promise.reject())).then((j: { rows: ScreenRow[] }) => { if (go) setRows(j.rows); }).catch(() => { /* asked again shortly */ }); void load(); const t = setInterval(() => { if (!document.hidden) void load(); }, 20_000); return () => { go = false; clearInterval(t); }; }, [on]);
  return rows?.find((r) => r.id === id) ?? null;
}
/** Where a number sits between a low and a high. */
const Track = ({ label, at, lo, hi }: { label: string; at: number; lo: string; hi: string }) => <div className="sd-track"><span>{lo}</span><div aria-label={`${label}: ${Math.round(at * 100)}% of the way up`} role="img"><i style={{ left: `${Math.min(100, Math.max(0, at * 100))}%` }} /></div><span>{hi}</span><small>{label}</small></div>;
const verdict = (v: number) => (v > 0.5 ? 'Strong up' : v > 0.1 ? 'Up' : v < -0.5 ? 'Strong down' : v < -0.1 ? 'Down' : 'Flat');

/** The market on the chart, below the list: price, ranges, performance, the reading of its indicators, its signal and its news. */
export function SymbolDetails({ symbol, row, low, high, state, news, onSignal, onNews }: { symbol: SymbolId; row?: MarketRow; low: number | null; high: number | null; state: string; news: News | null; onSignal: (id: string) => void; onNews: () => void }) {
  const p = useLivePrice(symbol, !!row?.open) ?? row?.price ?? null, ch = liveChange(row, p), s = useScreen(symbol, true), sig = row?.open ? row.signal : null, spec = specOf(symbol), head = news?.items.filter((n) => newsMatters(n.tags, spec)).slice(0, 2) ?? [];
  return <section className="sd" aria-label={spec.name} data-testid="details">
    <header><b>{spec.name}</b><small>{symbol} · {state}</small></header>
    <div className="sd-px"><b>{px(symbol, p)}</b>{ch !== null && <span className={ch >= 0 ? 'up' : 'down'}>{sidePct(ch)}</span>}</div>
    {low !== null && high !== null && high > low && p !== null && <Track label="24 hours" at={(p - low) / (high - low)} lo={px(symbol, low)} hi={px(symbol, high)} />}
    {s?.yearPos != null && <Track label="52 weeks" at={s.yearPos / 100} lo="Low" hi="High" />}
    {s && <dl className="sd-perf">{([['Day', ch ?? s.change], ['Week', s.week], ['Month', s.month]] as const).map(([k, v]) => <div key={k}><dt>{k}</dt><dd className={v === null ? '' : v >= 0 ? 'up' : 'down'}>{v === null ? '–' : sidePct(v)}</dd></div>)}</dl>}
    {s?.tech && <div className="sd-tech"><Track label="Indicators, 1 hour" at={(s.tech.all + 1) / 2} lo="Down" hi="Up" /><b>{verdict(s.tech.all)}</b></div>}
    {sig && <button className="sd-sig" onClick={() => onSignal(sig.id)}><span><b className={sig.direction === 'long' ? 'up' : 'down'}>{sig.direction === 'long' ? 'Buy' : 'Sell'}</b><small>{ago(sig.time)}</small></span><span>{([['Entry', sig.entry], ['Stop', sig.stop], ['Target', sig.targets[0]]] as const).map(([k, v]) => <span key={k}><small>{k}</small>{px(symbol, v)}</span>)}</span><small>{recordText(row?.record ?? null)}</small></button>}
    {head.length > 0 && <div className="sd-news">{head.map((n) => n.url ? <a key={n.id} href={n.url} target="_blank" rel="noopener noreferrer">{n.title}<small>{n.source}, {ago(n.time)}</small></a> : <p key={n.id}>{n.title}<small>{n.source}, {ago(n.time)}</small></p>)}<button onClick={onNews}>More news</button></div>}
  </section>;
}
