import type { Analysis, Signal } from '@bwenge/engine';
import { explainSignal } from '../lib/explain.js';
import { suggestedLots } from '../lib/sizing.js';
import type { Settings } from '../lib/settings.js';
import { BIAS_FOR } from '../lib/settings.js';

const STATUS: Record<Signal['status'], { label: string; tone: string }> = {
  pending: { label: 'Waiting for entry', tone: 'amber' }, triggered: { label: 'Entered', tone: 'blue' }, hit_tp: { label: 'Target hit', tone: 'green' }, hit_sl: { label: 'Stop hit', tone: 'red' }, expired: { label: 'Expired', tone: 'grey' },
};
export const StatusChip = ({ s }: { s: Signal['status'] }) => <span className={`chip ${STATUS[s].tone}`}>{STATUS[s].label}</span>;
const p = (n: number) => n.toFixed(2);

export function SignalPanel({ signal, analysis, settings }: { signal: Signal | null; analysis: Analysis | null; settings: Settings }) {
  if (!signal) {
    return (
      <div className="card">
        <h3>No setup right now</h3>
        <p className="muted">Bwenge only speaks when everything lines up. Here is why not, per direction:</p>
        <ul className="why">{(analysis?.rejections ?? []).map((r) => <li key={r.direction}><b>{r.direction === 'long' ? 'Buy' : 'Sell'}:</b> {r.reason}</li>)}{!analysis && <li>Waiting for enough candles.</li>}</ul>
      </div>
    );
  }
  const long = signal.direction === 'long', risk = Math.abs(signal.entryPrice - signal.stopLoss);
  const lots = suggestedLots(settings.accountSize, settings.riskPercent, signal.entryPrice, signal.stopLoss);
  return (
    <div className="stack">
      <div className="card">
        <div className="row between"><span className={`dir ${long ? 'long' : 'short'}`}>{long ? 'BUY' : 'SELL'} XAUUSD</span><StatusChip s={signal.status} /></div>
        <div className="levels">
          <div><span>Entry</span><b>{p(signal.entryPrice)}</b></div>
          <div className="red"><span>Stop loss</span><b>{p(signal.stopLoss)}</b><em>{p(risk)} away</em></div>
          {signal.takeProfits.map((tp, i) => <div key={i} className="green"><span>Take profit {i + 1}</span><b>{p(tp)}</b><em>{(Math.abs(tp - signal.entryPrice) / risk).toFixed(1)}R</em></div>)}
        </div>
        <div className="row between meta"><span>Reward : risk <b>1 : {signal.riskReward.toFixed(1)}</b></span><span>Valid until <b>{new Date(signal.expiresAt).toISOString().slice(11, 16)} UTC</b></span></div>
        <div className="conf"><div className="bar"><i style={{ width: `${signal.confidence}%` }} /></div><span>Confidence {signal.confidence}/100</span></div>
        <p className="tiny">Confidence counts how many signs agree. It is not a chance of winning.</p>
      </div>
      <div className="card">
        <h4>Position size</h4>
        <p className="size"><b>{lots.lots.toFixed(2)} lots</b> <span className="muted">risks about ${lots.riskAmount.toFixed(0)} ({settings.riskPercent}% of ${settings.accountSize.toLocaleString()}) if the stop is hit · 1 lot = 100 oz</span></p>
        {lots.tooBig && <p className="warn">Even the smallest lot (0.01) risks more than {settings.riskPercent}% here.</p>}
      </div>
      <div className="card"><h4>Why</h4><ul className="why">{signal.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul></div>
      <div className="card"><h4>In plain words</h4><p className="plain">{explainSignal(signal, BIAS_FOR[settings.entryTf])}</p></div>
      <p className="tiny">Invalid if price closes {long ? 'below' : 'above'} {p(signal.invalidationLevel)}. Created {new Date(signal.time).toISOString().replace('T', ' ').slice(0, 16)} UTC. Signals are analysis, not financial advice.</p>
    </div>
  );
}
