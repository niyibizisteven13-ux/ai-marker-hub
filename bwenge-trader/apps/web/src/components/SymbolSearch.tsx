import { useEffect, useRef, useState } from 'react';
import { Icon } from '@bwenge/ui';
import { GROUPS, searchMarkets, specOf, SYMBOL_IDS, type MarketGroup, type SymbolId } from '@bwenge/data';
import { px, sidePct, useStars, type MarketRow } from '../lib/markets.js';
import { Side } from './MarketsPanel.js';

/** Symbol search: type, arrow keys, Enter. Opens from the market's name or with Ctrl/Cmd+K. */
export function SymbolSearch({ rows, symbol, onPick, onClose }: { rows: MarketRow[] | null; symbol: SymbolId; onPick: (id: SymbolId) => void; onClose: () => void }) {
  const [q, setQ] = useState(''), [g, setG] = useState<MarketGroup | null>(null), [at, setAt] = useState(0), stars = useStars(), list = useRef<HTMLUListElement>(null), box = useRef<HTMLDivElement>(null), by = new Map((rows ?? []).map((r) => [r.id, r]));
  const all = q.trim() ? searchMarkets(q) : [...SYMBOL_IDS].sort((a, b) => Number(stars.includes(b)) - Number(stars.includes(a))), ids = g ? all.filter((id) => specOf(id).group === g) : all, cur = Math.min(at, Math.max(0, ids.length - 1));
  useEffect(() => { const back = document.activeElement as HTMLElement | null; return () => back?.focus?.(); }, []);
  useEffect(() => { list.current?.children[cur]?.scrollIntoView({ block: 'nearest' }); }, [cur]);
  const key = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') { e.stopPropagation(); onClose(); } else if (e.key === 'ArrowDown') { e.preventDefault(); setAt(Math.min(ids.length - 1, cur + 1)); } else if (e.key === 'ArrowUp') { e.preventDefault(); setAt(Math.max(0, cur - 1)); }
    else if (e.key === 'Enter' && (e.target as HTMLElement).tagName === 'INPUT') { e.preventDefault(); if (ids[cur]) onPick(ids[cur]!); }
    else if (e.key === 'Tab') { const f = [...(box.current?.querySelectorAll<HTMLElement>('input, .ss-tabs button, .ss-close') ?? [])], i = f.indexOf(document.activeElement as HTMLElement); e.preventDefault(); f[(i + (e.shiftKey ? -1 : 1) + f.length) % f.length]?.focus(); }
  };
  return (
    <div className="ss-back" onMouseDown={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div className="ss" ref={box} role="dialog" aria-modal="true" aria-label="Symbol search" onKeyDown={key}>
        <div className="ss-in"><Icon name="search" size={18} /><input autoFocus value={q} onChange={(e) => { setQ(e.target.value); setAt(0); }} placeholder="Gold, EUR/USD, Tesla" aria-label="Symbol" role="combobox" aria-expanded="true" aria-controls="ss-list" aria-activedescendant={ids[cur] ? `ss-${ids[cur]}` : undefined} /><button className="iconbtn ss-close" onClick={onClose} aria-label="Close"><Icon name="x" size={18} /></button></div>
        <div className="ss-tabs" role="group" aria-label="Kind">{([[null, 'All'], ...GROUPS] as Array<[MarketGroup | null, string]>).map(([k, label]) => <button key={label} className={g === k ? 'on' : ''} aria-pressed={g === k} onClick={() => { setG(k); setAt(0); }}>{label}</button>)}</div>
        <ul id="ss-list" role="listbox" aria-label="Markets" ref={list}>{ids.map((id, i) => { const s = specOf(id), r = by.get(id); return (
          <li key={id} id={`ss-${id}`} role="option" aria-selected={i === cur} className={i === cur ? 'on' : ''} onMouseMove={() => { if (i !== cur) setAt(i); }} onClick={() => onPick(id)}>
            <span className="ss-id">{id}</span><span className="ss-name">{s.name}{r?.open && r.signal && <Side dir={r.signal.direction} />}</span>
            <span className="ss-px">{r?.price != null && <>{px(id, r.price)}{r.change !== null && <small className={r.change >= 0 ? 'up' : 'down'}>{sidePct(r.change)}</small>}</>}</span>{id === symbol ? <Icon name="check" size={15} title="On the chart" /> : <i />}
          </li>); })}</ul>
        {ids.length === 0 && <p className="mk-note">No market matches “{q.trim()}”.</p>}
      </div>
    </div>
  );
}
