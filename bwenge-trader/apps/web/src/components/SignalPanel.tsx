import { Icon, SignalCard } from '@bwenge/ui';
import type { Analysis, Signal } from '@bwenge/engine';
import { explainSignal, planSteps } from '@bwenge/core';
import { suggestedLots } from '@bwenge/core';
import { BIAS_FOR, type Settings } from '@bwenge/core';

export function SignalPanel({ signal, analysis, settings, onCopy, onAsk }: { signal: Signal | null; analysis: Analysis | null; settings: Settings; onCopy: (t: string) => void; onAsk?: (q: string) => void }) {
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
  return <SignalCard signal={signal} lots={lots} riskPercent={settings.riskPercent} plan={planSteps(signal, lots.lots)} explanation={explainSignal(signal, BIAS_FOR[settings.entryTf])} onCopy={onCopy} extra={onAsk ? <button type="button" className="askai" onClick={() => onAsk('Explain this signal and how to manage the position.')}><Icon name="sparkle" size={15} /> Ask AI about this signal</button> : undefined} />;
}
