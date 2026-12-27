import type { Candle } from '@bwenge/engine';
import { Icon } from '@bwenge/ui';
import { specOf, type SymbolId } from '@bwenge/data';
import { px, sidePct } from '../../lib/markets.js';

/** What is on the chart, written on the chart: the market, its candle, and the signal that is live on it. */
export function ChartHead({ symbol, tf, c, prev, live, open, away, hours, opens, source, call, locked, onCall, onSearch }: { symbol: SymbolId; tf: string; /** The candle under the pointer, or the newest. */ c: Candle | null; prev: Candle | null; live: boolean; open: boolean; /** Why the candles are not live right now. */ away: string | null; /** The market's hours, in words. */ hours: string; /** When a closed market opens. */ opens: string; source: string; call: { long: boolean; entry: number; target: number } | null; /** A live signal this person has not opened. */ locked?: boolean; onCall: () => void; onSearch: () => void }) {
  const ch = c ? ((c.close - (prev?.close ?? c.open)) / (prev?.close ?? c.open)) * 100 : 0, tone = ch >= 0 ? 'up' : 'down';
  return <div className="chead" data-testid="chart-head">
    <button className="ch-name" onClick={onSearch} title="Search markets (Ctrl K)">{specOf(symbol).name}</button><span className="ch-tf">{tf}</span>
    {live && <span className={`ch-state${open && !away ? ' on' : ''}`} aria-label="Market" title={away ? 'Candles saved on this device' : `${source}. ${open ? hours : opens}`}><i />{away ?? (open ? 'Live' : opens)}</span>}
    {c && <span className="ch-ohlc">{([['O', c.open], ['H', c.high], ['L', c.low], ['C', c.close]] as const).map(([k, v]) => <span key={k}>{k}<b className={tone} data-testid={k === 'C' ? 'price' : undefined}>{px(symbol, v)}</b></span>)}<b className={tone}>{sidePct(ch)}</b></span>}
    {!call && locked && <button className="ch-call" onClick={onCall} title="Open the signal"><Icon name="lock" size={11} /><b>Signal</b></button>}
    {call && <button className={`ch-call ${call.long ? 'up' : 'down'}`} onClick={onCall} title="Open the signal"><b>{call.long ? 'Buy' : 'Sell'}</b>{px(symbol, call.entry)}<span>to</span>{px(symbol, call.target)}</button>}
  </div>;
}
