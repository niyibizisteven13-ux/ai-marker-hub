import { Icon, StatusIcon } from '@bwenge/ui';
import type { LoggedSignal } from '../lib/signalLog.js';

export function SignalLog({ log, selectedId, onSelect }: { log: LoggedSignal[]; selectedId: string | null; onSelect: (id: string) => void }) {
  if (!log.length) return <div className="empty"><span className="emptyicon"><Icon name="list" size={26} /></span><h3>No signals yet</h3></div>;
  return (
    <div className="stack" data-testid="signal-log">
      {[...log].reverse().map((l) => { const s = l.signal, long = s.direction === 'long'; return (
        <button key={s.id} className={`logrow ${selectedId === s.id ? 'sel' : ''}`} onClick={() => onSelect(s.id)} aria-label={`${long ? 'Buy' : 'Sell'} ${s.entryPrice.toFixed(2)}`}>
          <span className={`dirbadge mini ${long ? 'long' : 'short'}`}><Icon name={long ? 'up' : 'down'} size={16} /></span>
          <span className="grow"><b>{s.entryPrice.toFixed(2)}</b><span className="sub">{new Date(s.time).toISOString().slice(5, 16).replace('T', ' ')} · 1:{s.riskReward.toFixed(1)} · {s.confidence}</span></span>
          <StatusIcon status={s.status} />
        </button>); })}
    </div>
  );
}
