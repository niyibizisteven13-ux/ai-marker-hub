import { Icon, type IconName } from '@bwenge/ui';
import { performance, type LoggedSignal } from '../lib/signalLog.js';

export function PerformancePage({ log }: { log: LoggedSignal[] }) {
  const p = performance(log);
  const pts = p.curve.length > 1 ? p.curve : [{ time: 0, cumR: 0 }, { time: 1, cumR: 0 }];
  const min = Math.min(0, ...pts.map((x) => x.cumR)), max = Math.max(0.5, ...pts.map((x) => x.cumR));
  const y = (v: number) => 70 - ((v - min) / (max - min)) * 64;
  const path = pts.map((x, i) => `${(i / (pts.length - 1)) * 300},${y(x.cumR)}`).join(' ');
  const stat = (icon: IconName, label: string, value: string, tone = '') => <div className={`stat ${tone}`} title={label}><Icon name={icon} size={15} /><b>{value}</b><span>{label}</span></div>;
  return (
    <div className="stack" data-testid="performance">
      {!p.reliable && <div className="banner warn" title="Fewer than 30 finished signals: unreliable"><Icon name="info" size={15} /> <span>{p.closed}/30 · unreliable</span><i className="meter"><i style={{ width: `${Math.min(100, (p.closed / 30) * 100)}%` }} /></i></div>}
      <div className="stats">
        {stat('target', 'Win', `${(p.winRate * 100).toFixed(0)}%`)}{stat('scale', 'Avg R', p.avgR.toFixed(2), p.avgR >= 0 ? 'green' : 'red')}{stat('chart', 'Total R', p.totalR.toFixed(1), p.totalR >= 0 ? 'green' : 'red')}
        {stat('down', 'Drawdown', `${p.maxDrawdownR.toFixed(1)}R`)}{stat('dollar', 'Profit factor', p.profitFactor === null ? '–' : p.profitFactor.toFixed(2))}{stat('stop', 'Loss streak', String(p.longestLosingStreak))}
        {stat('check', 'Done', String(p.closed))}{stat('bolt', 'Open', String(p.open))}{stat('hourglass', 'Expired', String(p.expired))}
      </div>
      <div className="card"><svg viewBox="0 0 300 76" className="curve" role="img" aria-label="Result curve in R"><line x1="0" x2="300" y1={y(0)} y2={y(0)} stroke="rgba(255,255,255,.15)" strokeDasharray="3 3" /><polyline points={path} fill="none" stroke="#e6b84a" strokeWidth="2" strokeLinejoin="round" /></svg></div>
      <div className="card split">{(['long', 'short'] as const).map((d) => <div key={d}><span className={`dirbadge mini ${d}`}><Icon name={d === 'long' ? 'up' : 'down'} size={14} title={d === 'long' ? 'Buys' : 'Sells'} /></span><b>{p.byDirection[d].trades}</b><span className="sub">{(p.byDirection[d].winRate * 100).toFixed(0)}% · {p.byDirection[d].avgR.toFixed(2)}R</span></div>)}</div>
      <p className="tiny"><Icon name="info" size={12} /> Ideal fills, no costs. The backtester adds spread and slippage.</p>
    </div>
  );
}
