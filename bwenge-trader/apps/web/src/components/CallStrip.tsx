import { specOf, type SymbolId } from '@bwenge/data';
import { liveCalls, px, recordText, type MarketRow } from '../lib/markets.js';

/** The signature line: every live buy and sell, across every market, always in sight. Nothing live, no line. */
export function CallStrip({ rows, symbol, onPick, onAll }: { rows: MarketRow[] | null; symbol: SymbolId; onPick: (id: SymbolId, signalId?: string) => void; onAll: () => void }) {
  const calls = liveCalls(rows); if (!calls.length) return null;
  return (
    <div className="calls" role="region" aria-label="Live signals" data-testid="calls">
      <button className="calls-all" onClick={onAll}>{calls.length} live</button>
      <ul>{calls.map((r) => { const s = r.signal!, long = s.direction === 'long'; return (
        <li key={r.id}><button className={r.id === symbol ? 'on' : ''} onClick={() => onPick(r.id, s.id)} title={`Stop ${px(r.id, s.stop)}, target ${px(r.id, s.targets[0])}. ${recordText(r.record)}`}><span className={long ? 'up' : 'down'}>{long ? 'Buy' : 'Sell'}</span><b>{specOf(r.id).name}</b><span className="calls-px">{px(r.id, s.entry)}</span></button></li>); })}</ul>
    </div>
  );
}
