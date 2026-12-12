import { Icon, SignalCard } from '@bwenge/ui';
import type { Analysis, Signal } from '@bwenge/engine';
import { explainSignal } from '../lib/explain.js';
import { suggestedLots } from '../lib/sizing.js';
import { BIAS_FOR, type Settings } from '../lib/settings.js';

export function SignalPanel({ signal, analysis, settings, onCopy }: { signal: Signal | null; analysis: Analysis | null; settings: Settings; onCopy: (t: string) => void }) {
  if (!signal) {
    return (
      <div className="empty" data-testid="no-setup">
        <span className="emptyicon"><Icon name="clock" size={26} /></span>
        <h3>No setup</h3>
        <ul className="whynot">{(analysis?.rejections ?? []).map((r) => <li key={r.direction}><span className={`dirbadge mini ${r.direction}`}><Icon name={r.direction === 'long' ? 'up' : 'down'} size={14} title={r.direction === 'long' ? 'Buy' : 'Sell'} /></span><span>{r.reason}</span></li>)}{!analysis && <li><span>Loading candles…</span></li>}</ul>
      </div>
    );
  }
  const lots = suggestedLots(settings.accountSize, settings.riskPercent, signal.entryPrice, signal.stopLoss);
  return <SignalCard signal={signal} lots={lots} riskPercent={settings.riskPercent} explanation={explainSignal(signal, BIAS_FOR[settings.entryTf])} onCopy={onCopy} />;
}
