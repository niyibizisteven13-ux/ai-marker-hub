import { performance, type LoggedSignal } from '../lib/signalLog.js';

export function PerformancePage({ log }: { log: LoggedSignal[] }) {
  const p = performance(log);
  const pts = p.curve.length > 1 ? p.curve : [{ time: 0, cumR: 0 }, { time: 1, cumR: 0 }];
  const min = Math.min(0, ...pts.map((x) => x.cumR)), max = Math.max(0.5, ...pts.map((x) => x.cumR));
  const path = pts.map((x, i) => `${(i / (pts.length - 1)) * 300},${70 - ((x.cumR - min) / (max - min)) * 64}`).join(' ');
  const stat = (label: string, value: string, tone = '') => <div className={`stat ${tone}`}><span>{label}</span><b>{value}</b></div>;
  return (
    <div className="stack" data-testid="performance">
      {p.warning && <div className="banner warn">{p.warning}</div>}
      <div className="stats">
        {stat('Finished', String(p.closed))}{stat('Win rate', `${(p.winRate * 100).toFixed(0)}%`)}{stat('Average R', p.avgR.toFixed(2), p.avgR >= 0 ? 'green' : 'red')}
        {stat('Total R', p.totalR.toFixed(1), p.totalR >= 0 ? 'green' : 'red')}{stat('Max drawdown', `${p.maxDrawdownR.toFixed(1)}R`)}{stat('Profit factor', p.profitFactor === null ? 'n/a' : p.profitFactor.toFixed(2))}
        {stat('Losing streak', String(p.longestLosingStreak))}{stat('Open', String(p.open))}{stat('Expired', String(p.expired))}
      </div>
      <div className="card"><h4>Result curve (R)</h4><svg viewBox="0 0 300 76" className="curve" role="img" aria-label="Cumulative result in R"><line x1="0" x2="300" y1={70 - ((0 - min) / (max - min)) * 64} y2={70 - ((0 - min) / (max - min)) * 64} stroke="rgba(255,255,255,.15)" strokeDasharray="3 3" /><polyline points={path} fill="none" stroke="#e6b84a" strokeWidth="2" /></svg></div>
      <div className="card"><h4>By direction</h4>{(['long', 'short'] as const).map((d) => <div key={d} className="row between"><span>{d === 'long' ? 'Buys' : 'Sells'}</span><span>{p.byDirection[d].trades} finished · {(p.byDirection[d].winRate * 100).toFixed(0)}% · {p.byDirection[d].avgR.toFixed(2)}R avg</span></div>)}</div>
      <p className="tiny">These are the signal log's results with ideal fills (entry, stop and first target exactly as signalled, no spread or slippage). The backtester adds costs. Past results do not predict future results.</p>
    </div>
  );
}
