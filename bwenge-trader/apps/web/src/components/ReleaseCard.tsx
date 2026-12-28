import { useState } from 'react';
import { against, figure, newsLabels, untilText, type Move } from '@bwenge/data';
import type { NewsEvent } from '../lib/markets.js';
import { mdHm } from '../lib/tz.js';

/** Where prices go, as names with arrows. */
export const Moves = ({ moves }: { moves: Move[] }) => <span className="mv">{moves.map((m) => <span key={m.id} className={m.way}>{newsLabels([m.id])[0]!.label === 'USD' ? 'Dollar' : newsLabels([m.id])[0]!.label}<svg width="9" height="9" viewBox="0 0 10 10" role="img" aria-label={m.way === 'mixed' ? 'either way' : m.way}><path d={m.way === 'up' ? 'M5 9V1.5M1.5 5 5 1.5 8.5 5' : m.way === 'down' ? 'M5 1v7.5M1.5 5 5 8.5 8.5 5' : 'M1 5h8M3 3 1 5l2 2M7 3l2 2-2 2'} fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg></span>)}</span>;
const flip = (m: Move[]): Move[] => m.map((x) => ({ ...x, way: x.way === 'up' ? 'down' : x.way === 'down' ? 'up' : x.way }));
const month = (m: string) => new Date(`${m}-01T00:00:00Z`).toLocaleDateString('en-GB', { month: 'short', year: 'numeric', timeZone: 'UTC' });

/** The last twelve months of a release from the official source, and the forecast beside them as an outline. */
function Past({ past, forecast, unit }: { past: Array<{ month: string; value: number }>; forecast: number | null; unit: string }) {
  const [on, setOn] = useState<number | null>(null), W = 320, H = 92, all = [...past.map((x) => x.value), ...(forecast !== null ? [forecast] : [])], top = Math.max(0, ...all), low = Math.min(0, ...all), span = top - low || 1, step = W / (past.length + (forecast !== null ? 1 : 0)), y = (v: number) => 4 + ((top - v) / span) * (H - 8), bar = (v: number) => ({ y: Math.min(y(v), y(0)), height: Math.max(2, Math.abs(y(v) - y(0))) }), shown = past[on ?? past.length - 1]!, text = (v: number) => `${v < 0 ? '−' : ''}${Math.abs(v).toLocaleString('en-US')}${unit}`;
  return <figure className="rl-past" onPointerLeave={() => setOn(null)}>
    <figcaption><span>{month(shown.month)}</span><b>{text(shown.value)}</b></figcaption>
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Last ${past.length} months: ${past.map((x) => `${month(x.month)} ${text(x.value)}`).join(', ')}`}>
      {past.map((x, i) => <g key={x.month} onPointerEnter={() => setOn(i)} onPointerDown={() => setOn(i)}><rect x={i * step} y={0} width={step} height={H} fill="transparent" /><rect x={i * step + 1.5} width={step - 3} rx={2} {...bar(x.value)} fill={i === (on ?? past.length - 1) ? '#fff' : '#555'} /></g>)}
      {forecast !== null && <rect x={past.length * step + 2} width={step - 4} rx={2} {...bar(forecast)} fill="none" stroke="#fff" strokeDasharray="3 2.5"><title>Forecast {text(forecast)}</title></rect>}
      <line x1={0} x2={W} y1={y(0)} y2={y(0)} stroke="#3a3a3a" />
    </svg></figure>;
}

/** One scheduled number: when it comes, what is expected, what came, and what prices usually do. */
export function ReleaseCard({ e, now }: { e: NewsEvent; now: number }) {
  const a = e.about!, unit = a.key === 'nfp' ? 'K' : '%', want = figure(e.forecast ?? ''), got = a.actual ?? null, side = got === null ? null : against(got, want), left = e.time - now;
  const facts: Array<[string, string | undefined]> = [...(got !== null ? [['Actual', `${got}${unit}`] as [string, string]] : []), ['Forecast', e.forecast || undefined], ['Previous', e.previous || undefined]];
  return <article className="rl" data-testid="release">
    <header><h3>{a.name}</h3><time dateTime={new Date(e.time).toISOString()} title={mdHm(e.time)}>{left > 0 ? untilText(left) : 'Out now'}</time></header>
    <p>{a.what}</p>
    <dl>{facts.filter(([, v]) => v).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{v}</dd></div>)}</dl>
    {a.past && a.past.length > 2 && <Past past={a.past} forecast={got === null ? want : null} unit={unit} />}
    {side === null ? <div className="rl-if"><div><span>If higher</span><Moves moves={a.higher} /></div><div><span>If lower</span><Moves moves={flip(a.higher)} /></div></div>
      : <div className="rl-if"><div><span>{side === 'above' ? 'Higher than expected' : side === 'below' ? 'Lower than expected' : 'As expected'}</span>{side === 'as' ? <em>Often a small move</em> : <Moves moves={side === 'above' ? a.higher : flip(a.higher)} />}</div></div>}
    <small>What usually follows. Prices can do the opposite.</small>
  </article>;
}
