import type { LoggedSignal } from '../lib/signalLog.js';
import { StatusChip } from './SignalPanel.js';

export function SignalLog({ log, selectedId, onSelect }: { log: LoggedSignal[]; selectedId: string | null; onSelect: (id: string) => void }) {
  if (!log.length) return <div className="card"><p className="muted">No signals yet. They appear here as soon as a setup forms, and stay with their result.</p></div>;
  return (
    <div className="stack" data-testid="signal-log">
      {[...log].reverse().map((l) => { const s = l.signal; return (
        <button key={s.id} className={`logrow ${selectedId === s.id ? 'sel' : ''}`} onClick={() => onSelect(s.id)}>
          <span className={`dir small ${s.direction}`}>{s.direction === 'long' ? 'BUY' : 'SELL'}</span>
          <span className="grow"><b>{s.entryPrice.toFixed(2)}</b> <span className="muted">SL {s.stopLoss.toFixed(2)} · TP {s.takeProfits[0]!.toFixed(2)}</span><br /><span className="tiny">{new Date(s.time).toISOString().replace('T', ' ').slice(5, 16)} UTC · RR {s.riskReward.toFixed(1)} · {s.confidence}%{l.source === 'history' ? ' · history' : ''}</span></span>
          <StatusChip s={s.status} />
        </button>); })}
    </div>
  );
}
