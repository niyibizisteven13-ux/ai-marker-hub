import { useState, type ReactNode } from 'react';
import { Icon } from '@bwenge/ui';
import { GROUPS, searchMarkets, specOf, type MarketGroup, type SymbolId } from '@bwenge/data';
import { AdLine } from './Access.js';
import { readLists, useKept } from '../lib/kept.js';
import { ago, liveCalls, lockedCalls, liveChange, offered, px, recordText, sidePct, toggleStar, useLivePrice, useStars, type MarketRow } from '../lib/markets.js';

export type MarketView = 'all' | 'signals' | 'stars' | MarketGroup | `list:${string}`;
const VIEWS: Array<[MarketView, string]> = [['all', 'All'], ['signals', 'Signals'], ['stars', 'Starred'], ...GROUPS];

/** The last day of closes as one quiet line. */
export function Sparkline({ v, w = 56, h = 22 }: { v: number[]; w?: number; h?: number }) {
  if (v.length < 2) return <svg width={w} height={h} aria-hidden />;
  const lo = Math.min(...v), span = Math.max(...v) - lo || 1, d = v.map((n, i) => `${i ? 'L' : 'M'}${((i / (v.length - 1)) * (w - 2) + 1).toFixed(1)} ${(h - 2 - ((n - lo) / span) * (h - 4)).toFixed(1)}`).join('');
  return <svg className="mk-spark" width={w} height={h} aria-hidden><path d={d} /></svg>;
}
export const Side = ({ dir }: { dir: 'long' | 'short' }) => <span className={`mk-side ${dir}`}>{dir === 'long' ? 'Buy' : 'Sell'}</span>;

/** The price now and today's change, straight from the live stream. */
export function Quote({ id, row }: { id: SymbolId; row?: MarketRow }) { const p = useLivePrice(id, !!row?.open), ch = liveChange(row, p); return <><b>{px(id, p ?? row?.price)}</b>{ch !== null && <small className={ch >= 0 ? 'up' : 'down'}>{sidePct(ch)}</small>}</>; }

function Row({ id, row, on, starred, onPick, list, onList, dense }: { dense?: boolean; id: SymbolId; row?: MarketRow; on: boolean; starred: boolean; onPick: (id: SymbolId) => void; /** The list being filled, instead of the stars. */ list?: string; onList?: (id: SymbolId) => void }) {
  const s = specOf(id), sig = row?.open ? row.signal : null;
  return (
    <li className={`mk-row${on ? ' on' : ''}${dense ? ' dense' : ''}`}>
      <button className="mk-main" onClick={() => onPick(id)} aria-current={on || undefined} aria-label={`Open ${s.name}`}>
        <span className="mk-name"><b>{s.name}{sig && <Side dir={sig.direction} />}{row?.locked && row.open && <span className="ax-chip" title="Live signal, locked"><Icon name="lock" size={11} /></span>}</b>{!dense && <small>{id}{row && !row.open ? ', closed' : ''}</small>}</span>
        {!dense && <Sparkline v={row?.spark ?? []} />}
        <span className="mk-px"><Quote id={id} row={row} /></span>
      </button>
      <button className={`mk-star${starred ? ' on' : ''}`} onClick={() => (onList ? onList(id) : toggleStar(id))} aria-pressed={starred} aria-label={list ? `${starred ? 'Remove' : 'Add'} ${s.name} ${starred ? 'from' : 'to'} ${list}` : `Star ${s.name}`} title={list ? (starred ? 'Remove' : 'Add') : starred ? 'Remove star' : 'Star'}><Icon name={list ? (starred ? 'x' : 'plus') : 'star'} size={15} /></button>
    </li>
  );
}
/** A live signal as a ticket: what to do, the three prices, and how this market's signals really did. */
function Call({ row, on, onPick }: { row: MarketRow; on: boolean; onPick: (id: SymbolId, signalId?: string) => void }) {
  const s = row.signal!, spec = specOf(row.id);
  return (
    <li><button className={`mk-call${on ? ' on' : ''}`} onClick={() => onPick(row.id, s.id)} aria-label={`${s.direction === 'long' ? 'Buy' : 'Sell'} ${spec.name}`}>
      <span className="mk-chead"><Side dir={s.direction} /><b>{spec.name}</b><small>{ago(s.time)}</small></span>
      <span className="mk-lv"><span><small>Entry</small>{px(row.id, s.entry)}</span><span><small>Stop</small>{px(row.id, s.stop)}</span><span><small>Target</small>{px(row.id, s.targets[0])}</span></span>
      <span className={`mk-rec${row.record?.reliable && row.record.avgR > 0 ? ' good' : ''}`} title="How this market's own past signals did, costs included">{recordText(row.record)}</span>
    </button></li>
  );
}

/** Every market in one list: what it costs, how it moved, and where there is something to buy or sell. */
export function MarketsPanel({ rows, live, symbol, onPick, onLocked, view, setView, onAsk, dense, children }: { /** The desktop's table. */ dense?: boolean; children?: ReactNode; rows: MarketRow[] | null; live: boolean; symbol: SymbolId; onPick: (id: SymbolId, signalId?: string) => void; onLocked: (id: SymbolId) => void; view: MarketView; setView: (v: MarketView) => void; onAsk?: (q: string) => void }) {
  const [q, setQ] = useState(''), stars = useStars(), by = new Map((rows ?? []).map((r) => [r.id, r])), calls = liveCalls(rows), shut = lockedCalls(rows), total = calls.length + shut.length;
  const [lists, keep] = useKept('bwenge.lists.v1', readLists), mine = lists.find((l) => view === `list:${l.name}`), flip = mine && ((id: SymbolId) => keep((ls) => ls.map((l) => (l.name === mine.name ? { ...l, ids: l.ids.includes(id) ? l.ids.filter((x) => x !== id) : [...l.ids, id] } : l))));
  const newList = () => { const name = window.prompt('Name the list', '')?.trim().slice(0, 24); if (!name) return; keep((l) => (l.some((x) => x.name === name) ? l : [...l, { name, ids: [symbol] }])); setQ(''); setView(`list:${name}`); };
  const [sort, setSort] = useState<{ k: 'name' | 'price' | 'change'; down: boolean } | null>(null), sorted = (l: SymbolId[]) => { if (!sort) return l; const v = (id: SymbolId) => (sort.k === 'name' ? specOf(id).name : by.get(id)?.[sort.k] ?? null); return [...l].sort((a, b) => { const x = v(a), y = v(b); if (x === null) return 1; if (y === null) return -1; const d = typeof x === 'string' ? x.localeCompare(y as string) : x - (y as number); return sort.down ? -d : d; }); };
  const have = offered(rows), found = q.trim() ? searchMarkets(q).filter((id) => have.includes(id)) : null, ids = found ?? (view === 'all' ? have : mine ? mine.ids.filter((id) => have.includes(id)) : view === 'stars' ? have.filter((id) => stars.includes(id)) : have.filter((id) => specOf(id).group === view));
  const row = (id: SymbolId) => <Row key={id} id={id} row={by.get(id)} on={id === symbol} starred={mine ? mine.ids.includes(id) : stars.includes(id)} list={mine?.name} onList={flip} onPick={onPick} dense={dense} />;
  const groups = !found && view === 'all' && !sort && ids.length > 0;
  return (
    <div className={`mk${dense ? ' mk-table' : ''}`} data-testid="markets"><div className="mk-body">
      <label className="mk-find"><Icon name="search" size={16} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search markets" onKeyDown={(e) => { if (e.key === 'Enter' && ids[0]) onPick(ids[0]); if (e.key === 'Escape') setQ(''); }} /></label>
      <div className="mk-views" role="group" aria-label="Show">{VIEWS.map(([k, label]) => <button key={k} className={!found && view === k ? 'on' : ''} aria-pressed={!found && view === k} aria-label={label} title={k === 'stars' ? label : undefined} onClick={() => { setQ(''); setView(k); }}>{k === 'stars' ? <Icon name="star" size={14} /> : label}{k === 'signals' && total > 0 && <em>{total}</em>}</button>)}{lists.map((l) => <button key={`l${l.name}`} className={!found && mine === l ? 'on' : ''} aria-pressed={!found && mine === l} onClick={() => { setQ(''); setView(`list:${l.name}`); }}>{l.name}</button>)}<button onClick={newList} aria-label="New list" title="New list"><Icon name="plus" size={14} /></button></div>
      {dense && !(view === 'signals' && !found) && <div className="mk-cols">{([['name', 'Market'], ['price', 'Last'], ['change', 'Day']] as const).map(([k, t]) => <button key={k} onClick={() => setSort((s) => (s?.k !== k ? { k, down: k !== 'name' } : s.down === (k !== 'name') ? { k, down: !s.down } : null))} aria-label={`Sort by ${t.toLowerCase()}`} aria-pressed={sort?.k === k}>{t}{sort?.k === k && <i>{sort.down ? '↓' : '↑'}</i>}</button>)}</div>}
      {mine && !found && <p className="mk-list"><span>Search to add a market.</span><button onClick={() => { if (window.confirm(`Delete the list “${mine.name}”?`)) { keep((ls) => ls.filter((l) => l.name !== mine.name)); setView('all'); } }}>Delete list</button></p>}
      {!live && <p className="mk-note">Live prices are off. Markets open with demo data.</p>}
      {!found && view === 'signals' ? (total ? <><ul className="mk-calls">{calls.map((r) => <Call key={r.id} row={r} on={r.id === symbol} onPick={onPick} />)}{shut.map((r) => <li key={r.id}><button className={`mk-call${r.id === symbol ? ' on' : ''}`} onClick={() => onLocked(r.id)} aria-label={`Locked signal on ${specOf(r.id).name}`}><span className="mk-chead"><span className="ax-chip"><Icon name="lock" size={11} /></span><b>{specOf(r.id).name}</b><small>Locked</small></span></button></li>)}</ul>{onAsk && <button className="mk-ask" onClick={() => onAsk('Scan every market. Which signal is the best one to take now, buy or sell, and why? If none is worth taking, say so.')}>Ask AI for the best one</button>}</> : <p className="mk-note">{live ? 'Nothing to buy or sell right now. New signals show up here.' : 'Signals need live data.'}</p>)
        : ids.length === 0 ? <p className="mk-note">{found ? `No market matches “${q.trim()}”.` : mine ? 'This list is empty.' : 'Star a market to keep it here.'}</p>
        : groups ? GROUPS.map(([g, label], i) => <section key={g}><h3>{label}</h3><ul>{ids.filter((id) => specOf(id).group === g).map(row)}</ul>{!dense && i === 0 && <AdLine />}</section>)
        : <ul>{sorted(ids).map(row)}</ul>}
    {!dense && !groups && <AdLine />}</div>{dense && <AdLine />}{children}</div>
  );
}
