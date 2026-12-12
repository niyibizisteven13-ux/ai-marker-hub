import { Icon, SignalCard, StatusIcon, Gauge } from '@bwenge/ui';
import { BIAS_FOR, explainSignal, performance, planSteps, suggestedLots, toPine, type LoggedSignal } from '@bwenge/core';
import { TF_MS, type Signal } from '@bwenge/engine';
import type { ExtView } from './useExt.js';

export const activeSignal = (log: LoggedSignal[] | undefined): Signal | null => [...(log ?? [])].reverse().find((l) => l.signal.status === 'pending' || l.signal.status === 'triggered')?.signal ?? null;
const ARROW = { up: '▲', down: '▼', range: '◆' } as const;

export async function copyText(t: string) { try { await navigator.clipboard.writeText(t); return true; } catch { return false; } }

export function BiasChips({ v }: { v: ExtView }) {
  const t = v.run?.trends ?? {};
  return <div className="chips">{(['D1', 'H4', 'H1', 'M15'] as const).map((tf) => (t[tf] ? <span key={tf} className={`chip trend ${t[tf]}`} title={`${tf} trend`}>{tf}{ARROW[t[tf]!]}</span> : null))}</div>;
}

export function Header({ v, onRefresh }: { v: ExtView; onRefresh: () => void }) {
  const r = v.run, demo = v.status?.mode !== 'live';
  return (
    <header className="hd">
      <svg width="24" height="24" viewBox="0 0 128 128" aria-hidden><rect width="128" height="128" rx="28" fill="#161b24" /><path d="M28 92 52 60l18 18 30-40" fill="none" stroke="#e6b84a" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" /></svg>
      <div className="px"><b>{r?.price ? r.price.toFixed(2) : '—'}</b><small className={(r?.change ?? 0) >= 0 ? 'up' : 'down'}>{(r?.change ?? 0) >= 0 ? '▲' : '▼'} {Math.abs(r?.change ?? 0).toFixed(2)}</small></div>
      <BiasChips v={v} />
      <span className={`chip ${demo ? 'blue' : 'green'}`} title={demo ? 'Demo data. Add a Twelve Data key in settings for live prices.' : 'Live XAUUSD'}><Icon name={demo ? 'flask' : 'live'} size={13} /></span>
      <button className="ib" onClick={onRefresh} title="Refresh" aria-label="Refresh"><Icon name="bolt" size={16} /></button>
    </header>
  );
}

export function Body({ v, compact, onToast }: { v: ExtView; compact?: boolean; onToast: (t: string) => void }) {
  const run = v.run, s = activeSignal(run?.log);
  const copy = async (t: string) => onToast((await copyText(t)) ? `Copied ${t}` : 'Copy blocked');
  if (!run) return <div className="empty"><span className="emptyicon"><Icon name="clock" size={24} /></span><h3>Loading…</h3></div>;
  if (!s) return (
    <div className="empty" data-testid="no-setup"><span className="emptyicon"><Icon name="clock" size={24} /></span><h3>No setup</h3>
      <ul className="whynot">{run.rejections.map((r) => <li key={r.direction}><span className={`dirbadge mini ${r.direction}`}><Icon name={r.direction === 'long' ? 'up' : 'down'} size={14} title={r.direction === 'long' ? 'Buy' : 'Sell'} /></span><span>{r.reason}</span></li>)}</ul></div>
  );
  const lots = suggestedLots(v.settings.accountSize, v.settings.riskPercent, s.entryPrice, s.stopLoss);
  return <SignalCard signal={s} lots={lots} riskPercent={v.settings.riskPercent} plan={compact ? undefined : planSteps(s, lots.lots)} explanation={compact ? undefined : explainSignal(s, BIAS_FOR[v.settings.entryTf])} onCopy={copy} />;
}

export function PineButton({ v, onToast }: { v: ExtView; onToast: (t: string) => void }) {
  const run = v.run; if (!run) return null;
  const go = async () => onToast((await copyText(toPine(run.drawings, run.log.map((l) => l.signal), run.updatedAt, TF_MS[run.entryTf]))) ? 'Pine script copied. Paste it in TradingView › Pine Editor › Add to chart' : 'Copy blocked');
  return <button className="ib wide" onClick={go} title="Copy a TradingView Pine script that draws these zones, levels and the signal on your chart" aria-label="Copy Pine script"><Icon name="pine" size={16} /> Pine</button>;
}

export function Recent({ v }: { v: ExtView }) {
  const log = [...(v.run?.log ?? [])].reverse().slice(0, 6), p = performance(v.run?.log ?? []);
  if (!log.length) return null;
  return (
    <div className="recent"><div className="rh"><Icon name="list" size={14} /><span>{p.closed} done · {(p.winRate * 100).toFixed(0)}% · {p.avgR.toFixed(2)}R</span>{!p.reliable && <span className="chip amber" title="Fewer than 30 finished signals: unreliable"><Icon name="info" size={12} />{p.closed}/30</span>}</div>
      {log.map((l) => { const s = l.signal; return <div key={s.id} className="rrow"><span className={`dirbadge mini ${s.direction}`}><Icon name={s.direction === 'long' ? 'up' : 'down'} size={13} /></span><b>{s.entryPrice.toFixed(2)}</b><span className="sub">1:{s.riskReward.toFixed(1)}</span><StatusIcon status={s.status} /></div>; })}
    </div>
  );
}
export { Gauge };
