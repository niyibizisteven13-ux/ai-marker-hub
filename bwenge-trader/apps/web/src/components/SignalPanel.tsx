import { Icon, SignalCard } from '@bwenge/ui';
import type { Analysis, Signal } from '@bwenge/engine';
import { BIAS_FOR, explainSignal, isActive, planSteps, suggestedLots, type Settings } from '@bwenge/core';
import { recordText, type TrackRecord } from '../lib/markets.js';
import { lotValue, specOf, type SymbolId } from '@bwenge/data';

export function SignalPanel({ symbol, record, signal, analysis, settings, onCopy, onAsk, onPaper, followed, onTrade }: { /** Opens the ticket for the person's own MetaTrader account. */ onTrade?: () => void; symbol: SymbolId; /** How this market's own past signals did; undefined hides it. */ record?: TrackRecord | null; signal: Signal | null; analysis: Analysis | null; settings: Settings; onCopy: (t: string) => void; onAsk?: (q: string) => void; /** Opens this signal on the paper account. */ onPaper?: (id: string) => void; followed?: boolean }) {
  if (!signal) {
    return (
      <div className="nosetup" data-testid="no-setup">
        <h2>No setup</h2>
        <ul className="whynot">{(analysis?.rejections ?? []).map((r) => <li key={r.direction}><span className={`dirbadge mini ${r.direction}`}><Icon name={r.direction === 'long' ? 'up' : 'down'} size={14} title={r.direction === 'long' ? 'Buy' : 'Sell'} /></span><span>{r.reason}</span></li>)}{!analysis && <li><span>Loading candles…</span></li>}</ul>
      </div>
    );
  }
  const lots = suggestedLots(settings.accountSize, settings.riskPercent, signal.entryPrice, signal.stopLoss, { contractSize: lotValue(symbol, signal.entryPrice), lotStep: specOf(symbol).lotStep });
  return <SignalCard unit={specOf(symbol).unit} signal={signal} lots={lots} riskPercent={settings.riskPercent} plan={planSteps(signal, lots.lots)} explanation={explainSignal(signal, BIAS_FOR[settings.entryTf])} onCopy={onCopy} action={(onPaper || onTrade) && isActive(signal) ? <div className="sig-acts">{onTrade && <button type="button" className="cta" onClick={onTrade}>Trade on MetaTrader</button>}{onPaper && <button type="button" className="cta" disabled={followed} onClick={() => onPaper(signal.id)}>{followed ? 'On paper' : 'Paper trade'}</button>}</div> : undefined} extra={<>{record !== undefined && <p className="sig-rec">Past {specOf(symbol).name} signals: {recordText(record).replace(/^[NO]/, (c) => c.toLowerCase())}</p>}{onAsk && <button type="button" className="askai" onClick={() => onAsk('Explain this signal and how to manage the position.')}>Ask about this signal</button>}</>} />;
}
