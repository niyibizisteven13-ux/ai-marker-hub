import { specOf, type SymbolId } from '@bwenge/data';
import { useState } from 'react';
import { joinLevels, useBook } from '../../lib/book.js';
import { px } from '../../lib/markets.js';
import { full } from '../../lib/tz.js';
import { Spark } from '../Spark.js';

const size = (n: number) => (n >= 1e6 ? `${(n / 1e6).toFixed(2)}M` : n >= 1e4 ? `${(n / 1e3).toFixed(1)}K` : n >= 100 ? n.toFixed(0) : n >= 1 ? n.toFixed(2) : n.toPrecision(3)), ROWS = 12;
/** Who is waiting to buy and sell, and what just traded. */
export function BookPanel({ symbol, open }: { symbol: SymbolId; open: boolean }) {
  const { book, lost } = useBook(symbol), [view, setView] = useState<'book' | 'trades'>('book'), [join, setJoin] = useState(1), d = specOf(symbol).decimals;
  const tabs = <div className="dtabs bk-tabs" role="tablist" aria-label="Order book">{([['book', 'Book'], ['trades', 'Trades']] as const).map(([k, t]) => <button key={k} role="tab" aria-selected={view === k} onClick={() => setView(k)}>{t}</button>)}<span className="grow" />{view === 'book' && <select aria-label="Join prices" value={join} onChange={(e) => setJoin(Number(e.target.value))}>{[1, 2, 5, 10, 50].map((n) => <option key={n} value={n}>{(n / 10 ** d).toFixed(d)}</option>)}</select>}</div>;
  if (!book) return <div className="bk">{tabs}<div className="bk-wait">{lost ? <p className="muted">The order book is not reachable. Trying again.</p> : <Spark size={28} />}</div></div>;
  if (view === 'trades') return <div className="bk" data-testid="trades">{tabs}<div className="bk-head"><span>Price</span><span>Size</span><span>Time</span></div>{book.trades.length === 0 && <p className="muted">{open ? 'No trade yet.' : 'This market is closed.'}</p>}<ul>{book.trades.map(([t, p, s, side], i) => <li key={`${t}${i}`}><span className={side > 0 ? 'up' : 'down'}>{px(symbol, p)}</span><span>{size(s)}</span><span className="muted">{full(t).slice(11)}</span></li>)}</ul></div>;
  const step = join === 1 ? 0 : join / 10 ** d, asks = joinLevels(book.asks, step, true).slice(0, ROWS), bids = joinLevels(book.bids, step, false).slice(0, ROWS), max = Math.max(...asks.map((x) => x[1]), ...bids.map((x) => x[1]), 1e-12), b = book.bids[0]?.[0], a = book.asks[0]?.[0], tb = bids.reduce((x, y) => x + y[1], 0), ta = asks.reduce((x, y) => x + y[1], 0), share = tb + ta ? Math.round((100 * tb) / (tb + ta)) : 50;
  const row = ([p, s]: [number, number], side: 'up' | 'down') => <li key={p} className={side}><i style={{ width: `${(100 * s) / max}%` }} /><span className={side}>{px(symbol, p)}</span><span>{size(s)}</span></li>;
  return <div className="bk" data-testid="book">{tabs}<div className="bk-head"><span>Price</span><span>Size</span></div>
    <ul>{[...asks].reverse().map((x) => row(x, 'down'))}</ul>
    <div className="bk-mid"><b>{a !== undefined && b !== undefined ? px(symbol, (a + b) / 2) : '–'}</b><span className="muted">Spread {a !== undefined && b !== undefined ? (a - b).toFixed(d) : '–'}</span></div>
    <ul>{bids.map((x) => row(x, 'up'))}</ul>
    <div className="bk-share" title="Size waiting in the rows shown"><span>Buyers {share}%</span><i style={{ background: `linear-gradient(90deg, var(--green) ${share}%, var(--red) ${share}%)` }} /><span>Sellers {100 - share}%</span></div></div>;
}
