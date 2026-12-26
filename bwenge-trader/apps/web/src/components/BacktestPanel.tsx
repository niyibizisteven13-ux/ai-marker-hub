import { useEffect, useState } from 'react';
import type { Timeframe } from '@bwenge/engine';
import { specOf, type SymbolId } from '@bwenge/data';
import type { MarketRow } from '../lib/markets.js';
import { TF_LABEL } from '../lib/tfLabel.js';
import { Icon } from '@bwenge/ui';
import { Spark } from './Spark.js';
import { LiveBacktest } from './LiveBacktest.js';
import { md } from '../lib/tz.js';
import { btDays, btTf, DEFAULT_BT, useBacktest, type BtReport, type BtSettings, type Group } from '../lib/useBacktest.js';

const pct = (v: number, d = 0) => `${(v * 100).toFixed(d)}%`;
const r2 = (v: number) => `${v >= 0 ? '+' : ''}${v.toFixed(2)}R`;
const day = md;
const OUTCOME: Record<string, string> = { tp: 'Target', sl: 'Stopped', be: 'Break-even', timeout: 'Timed out', open_at_end: 'Open' };

function Seg<T extends string | number>({ label, value, options, onChange }: { label: string; value: T; options: Array<[T, string]>; onChange: (v: T) => void }) {
  return <div className="btrow"><span>{label}</span><div className="seg" role="group" aria-label={label}>{options.map(([v, t]) => <button key={String(v)} className={v === value ? 'on' : ''} aria-pressed={v === value} onClick={() => onChange(v)}>{t}</button>)}</div></div>;
}
function Equity({ pts }: { pts: number[] }) {
  const W = 320, H = 96, lo = Math.min(0, ...pts), hi = Math.max(0, ...pts), span = hi - lo || 1, x = (i: number) => (i / Math.max(1, pts.length - 1)) * W, y = (v: number) => H - 6 - ((v - lo) / span) * (H - 12);
  const line = pts.map((v, i) => `${i ? 'L' : 'M'}${x(i).toFixed(1)} ${y(v).toFixed(1)}`).join(' '), up = (pts[pts.length - 1] ?? 0) >= 0, col = up ? 'var(--green)' : 'var(--red)';
  return <svg className="equity" viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Account growth over the tested trades"><defs><linearGradient id="eqg" x1="0" x2="0" y1="0" y2="1"><stop offset="0" stopColor={col} stopOpacity=".35" /><stop offset="1" stopColor={col} stopOpacity="0" /></linearGradient></defs><line x1="0" x2={W} y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,.18)" strokeDasharray="3 4" /><path d={`${line} L${W} ${H} L0 ${H} Z`} fill="url(#eqg)" /><path d={line} fill="none" stroke={col} strokeWidth="2" strokeLinejoin="round" /></svg>;
}
function Tile({ icon, label, value, tone, tip }: { icon: 'target' | 'chart' | 'scale' | 'stop' | 'bolt' | 'hourglass'; label: string; value: string; tone?: 'up' | 'down'; tip?: string }) { return <div className={`btile ${tone ?? ''}`} title={tip}><Icon name={icon} size={14} /><b>{value}</b><span>{label}</span></div>; }
function Row({ name, g, tone }: { name: string; g: Group; tone?: string }) {
  return <div className="strow"><span className={`dot ${tone ?? ''}`} /><b>{name}</b><span className="sub">{g.trades} trades{g.trades < 30 ? ' · few' : ''}</span><span className="bar" aria-hidden><i style={{ width: `${Math.round(g.winRate * 100)}%` }} /></span><em className={g.avgR >= 0 ? 'up' : 'down'}>{g.trades ? r2(g.avgR) : '–'}</em></div>;
}

function Result({ r, onAsk, onWatch }: { r: BtReport; onAsk?: (q: string) => void; onWatch: () => void }) {
  const m = r.metrics, v = r.split.verdict, tone = v === 'holds' ? 'good' : v === 'too_few' ? 'warn' : 'bad';
  const ask = `Explain this backtest in plain words. ${m.trades} trades over ${r.params.days} days, win rate ${pct(m.winRate)}, average ${m.avgR.toFixed(2)}R per trade, max drawdown ${m.maxDrawdownPct.toFixed(1)}%. Newer data check: ${r.split.verdict}. Is it trustworthy and what should I do next?`;
  return (
    <div className="stack" data-testid="bt-result">
      <button className="btwatch" onClick={onWatch}><Icon name="play" size={16} /> Watch it live</button>
      {(r.to - r.from) / 86_400_000 < r.params.days - 3 && <div className="banner warn"><Icon name="info" size={14} /> Data covers {Math.round((r.to - r.from) / 86_400_000)} days, not {r.params.days}.</div>}
      <div className={`verdict ${tone}`}><Icon name={v === 'holds' ? 'check' : v === 'too_few' ? 'hourglass' : 'stop'} size={18} /><div><b>{v === 'holds' ? 'Held up on newer data' : v === 'too_few' ? 'Not enough trades to trust' : v === 'mixed' ? 'Unstable results' : 'Did not hold up'}</b><p>{r.split.text}</p></div></div>
      <div className="btiles">
        <Tile icon="target" label="Win rate" value={pct(m.winRate)} tip={`95% range ${pct(m.ci[0])} to ${pct(m.ci[1])}`} />
        <Tile icon="scale" label="Avg per trade" value={r2(m.avgR)} tone={m.avgR >= 0 ? 'up' : 'down'} tip="Average result per trade in risk units (R). 1R = what you risk on one trade." />
        <Tile icon="chart" label="Return" value={`${m.returnPct >= 0 ? '+' : ''}${m.returnPct.toFixed(1)}%`} tone={m.returnPct >= 0 ? 'up' : 'down'} tip="On a 10,000 account risking 1% per trade, after spread and slippage" />
        <Tile icon="bolt" label="Profit factor" value={m.profitFactor === null ? '–' : m.profitFactor.toFixed(2)} tip="Money won divided by money lost. Above 1 is profitable." />
        <Tile icon="stop" label="Worst drop" value={`−${m.maxDrawdownPct.toFixed(1)}%`} tone="down" tip={`Largest fall from a peak. Longest losing streak: ${m.maxLosingStreak}`} />
        <Tile icon="hourglass" label="Trades" value={String(m.trades)} tip={m.warning ?? 'Enough trades to read'} />
      </div>
      <div className="card"><h4><Icon name="chart" size={14} />Account growth</h4><Equity pts={r.equity} /><p className="tiny">{day(r.from)} → {day(r.to)} · $10,000 · 1% risk</p></div>
      <div className="card"><h4><Icon name="layers" size={14} />Strategies</h4><Row name="Zones" g={r.byStrategy.zones} tone="gold" /><Row name="Swift trend" g={r.byStrategy.swift} tone="violet" /></div>
      <div className="card"><h4><Icon name="clock" size={14} />Older vs newest</h4><Row name="Older" g={r.split.before} /><Row name="Newest" g={r.split.after} /></div>
      <details className="card trades"><summary><Icon name="list" size={14} /> Recent trades ({r.trades.length})</summary>{r.trades.map((t, i) => <div key={i} className="trow"><span className={`dir ${t.dir}`}>{t.dir === 'buy' ? 'BUY' : 'SELL'}</span><span>{day(t.time)}</span><span className="sub">{t.strategy === 'swift' ? 'Swift' : 'Zones'} · {OUTCOME[t.outcome] ?? t.outcome}</span><em className={t.r >= 0 ? 'up' : 'down'}>{r2(t.r)}</em></div>)}</details>
      {onAsk && <button className="askai" onClick={() => onAsk(ask)}><Icon name="ai" size={15} /> Explain with AI</button>}
      <p className="tiny fine"><Icon name="info" size={12} /> Spread and slippage included. Past results are not a promise.</p>
    </div>
  );
}

/** How this app's own signals did on each market. Measured on 15-minute candles, costs included. */
function Every({ rows, symbol, onPick }: { rows: MarketRow[]; symbol: string; onPick?: (id: SymbolId) => void }) {
  const l = rows.filter((r) => r.record && r.record.trades > 0).sort((a, b) => Number(b.record!.reliable) - Number(a.record!.reliable) || b.record!.avgR - a.record!.avgR); if (!l.length) return null;
  return <details className="card trades" data-testid="bt-every"><summary><Icon name="list" size={14} /> Every market ({l.length})</summary><table className="btall"><thead><tr><th>Market</th><th>Trades</th><th>Won</th><th>Each</th></tr></thead><tbody>{l.map((r) => { const k = r.record!; return <tr key={r.id} className={r.id === symbol ? 'on' : ''}><td><button onClick={() => onPick?.(r.id)}>{specOf(r.id).name}</button></td><td>{k.trades}{!k.reliable && <small> few</small>}</td><td>{pct(k.winRate)}</td><td className={k.avgR >= 0 ? 'up' : 'down'}>{r2(k.avgR)}</td></tr>; })}</tbody></table><p className="tiny">15-minute signals, costs included. Under 30 trades proves nothing.</p></details>;
}

export function BacktestPanel({ onAsk, symbol = 'XAUUSD', tf = 'M15', rows = null, onPick }: { onAsk?: (q: string) => void; symbol?: string; /** The chart's timeframe: the test follows it. */ tf?: Timeframe; rows?: MarketRow[] | null; onPick?: (id: SymbolId) => void }) {
  const bt = useBacktest(symbol); const [s, setS] = useState<BtSettings>(() => ({ ...DEFAULT_BT, tf: btTf(tf) })); useEffect(() => setS((o) => ({ ...o, tf: btTf(tf) })), [tf]); const [live, setLive] = useState(false); const st = bt.status;
  const most = btDays(s.tf, specOf(symbol).group === 'crypto'); const off = st?.state === 'off', loading = st?.state === 'downloading', ready = st?.state === 'ready';
  return (
    <div className="stack" data-testid="backtest">
      <div className="btHead"><div className={`btdata ${st?.state ?? ''}`}>{loading && <><Spark size={12} /> {st!.candles.toLocaleString()} candles…</>}{ready && <><i className="ok" /> {specOf(symbol).name}{s.tf === 'M15' ? ` · ${st!.days}d` : ''}</>}{off && 'Needs the data key'}{st?.state === 'error' && 'History unavailable'}{!st && <Spark size={12} />}</div></div>
      <div className="card btctl">
        <Seg label="Candles" value={s.tf} options={(['M5', 'M15', 'H1', 'H4'] as const).map((t) => [t, TF_LABEL[t] ?? t])} onChange={(t) => setS({ ...s, tf: t })} />
        <Seg label="Period" value={Math.min(s.days, most) as BtSettings['days']} options={([[30, '1M'], [90, '3M'], [180, '6M'], [365, '1Y'], [730, '2Y'], [1825, '5Y']] as Array<[BtSettings['days'], string]>).filter(([d]) => d <= most)} onChange={(days) => setS({ ...s, days })} />
        <Seg label="Strategy" value={s.strategies} options={[['both', 'Both'], ['smc', 'Zones'], ['swift', 'Swift']]} onChange={(strategies) => setS({ ...s, strategies })} />
        <Seg label="Exit" value={s.exit} options={[['tp1', 'TP1'], ['tp2', 'TP2'], ['managed', 'Managed']]} onChange={(exit) => setS({ ...s, exit })} />
        <button className="runbtn" disabled={bt.busy || !ready} onClick={() => void bt.run({ ...s, days: Math.min(s.days, most) as BtSettings['days'] })}>{bt.busy ? <><Spark size={16} /> Testing</> : <><Icon name="play" size={15} /> Run</>}</button>
      </div>
      {bt.error && <div className="banner warn" role="alert"><Icon name="info" size={15} /> {bt.error}</div>}
      {bt.report && <p className="tiny">{specOf(symbol).name}, {TF_LABEL[bt.report.params.tf ?? 'M15']} candles</p>}
      {bt.report && <Result r={bt.report} onAsk={onAsk} onWatch={() => setLive(true)} />}
      {rows && <Every rows={rows} symbol={symbol} onPick={onPick} />}
      {live && bt.report && <LiveBacktest symbol={symbol} report={bt.report} onClose={() => setLive(false)} />}
    </div>
  );
}
