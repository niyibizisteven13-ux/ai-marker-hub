import { useState } from 'react';
import { searchMarkets, specOf, type SymbolId } from '@bwenge/data';
import { Dialog } from './Dialog.js';
import { ToolIcon } from '../chart/ToolIcon.js';
import { Quote } from '../MarketsPanel.js';
import { offered, type MarketRow } from '../../lib/markets.js';

export const COMPARE_INK = ['#60a5fa', '#e6b84a', '#f472b6', '#a78bfa', '#3ecf8e'];
export function CompareDialog({ rows, symbol, ids, toggle, onClose }: { rows: MarketRow[] | null; symbol: SymbolId; ids: SymbolId[]; toggle: (id: SymbolId) => void; onClose: () => void }) {
  const [q, setQ] = useState(''), have = offered(rows).filter((id) => id !== symbol), list = q.trim() ? searchMarkets(q).filter((id) => have.includes(id)) : [...ids, ...have.filter((id) => !ids.includes(id))];
  return <Dialog title="Compare" onClose={onClose}>
    <label className="stsearch"><ToolIcon name="search" size={15} /><input data-first value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search" aria-label="Search markets to compare" onKeyDown={(e) => { if (e.key === 'Enter' && list[0]) toggle(list[0]); }} /></label>
    <div className="stlist">{list.map((id) => { const on = ids.includes(id); return <button key={id} className="pickrow" aria-pressed={on} disabled={!on && ids.length >= COMPARE_INK.length} onClick={() => toggle(id)}><i style={{ background: on ? COMPARE_INK[ids.indexOf(id)] : 'transparent' }} /><b>{specOf(id).name}</b><span className="mk-px"><Quote id={id} row={rows?.find((r) => r.id === id)} /></span></button>; })}{!list.length && <p className="muted stempty">No market matches “{q}”.</p>}</div>
  </Dialog>;
}
export function CompareChips({ ids, toggle }: { ids: SymbolId[]; toggle: (id: SymbolId) => void }) { return ids.length ? <div className="cmpbar">{ids.map((id, i) => <span key={id}><i style={{ background: COMPARE_INK[i] }} />{specOf(id).name}<button onClick={() => toggle(id)} aria-label={`Stop comparing ${specOf(id).name}`}><ToolIcon name="close" size={11} /></button></span>)}</div> : null; }
