import type { ReactNode } from 'react';
import type { Timeframe } from '@bwenge/engine';
import { specOf } from '@bwenge/data';
import { Chart } from '../Chart.js';
import { Menu } from '../Menu.js';
import { GRIDS, type GridCtl, type Pane } from '../../lib/grid.js';
import { useMiniFeed } from '../../lib/useHistories.js';
import { liveChange, px, sidePct, type MarketRow } from '../../lib/markets.js';
import { Spark } from '../Spark.js';
import { TF_LABEL } from '../../lib/tfLabel.js';

/** One of the other charts: a click makes it the one in use. */
function Mini({ p, i, row, onOpen }: { p: Pane; i: number; row?: MarketRow; onOpen: () => void }) {
  const c = useMiniFeed(p.symbol, p.tf), last = c[c.length - 1], ch = liveChange(row, last?.close ?? null), s = specOf(p.symbol);
  return <div className="gcell" onPointerDownCapture={(e) => { if (e.button === 0) onOpen(); }} data-testid={`pane-${i}`}>
    <button className="gname" onClick={onOpen} aria-label={`Use the ${s.name} chart`}><b>{s.name}</b><span>{TF_LABEL[p.tf] ?? p.tf}</span>{last && <span className="gpx">{px(p.symbol, last.close)}</span>}{ch !== null && <small className={ch >= 0 ? 'up' : 'down'}>{sidePct(ch)}</small>}</button>
    <Chart digits={s.decimals} candles={c} tf={p.tf} drawings={NONE} signals={NONE} showEma={false} clean markers={false} resetKey={`${p.symbol}|${p.tf}`} link={`p${i}`} />
    {!c.length && <div className="chartload" role="status" aria-label="Loading the chart"><Spark size={28} /></div>}
  </div>;
}
const NONE: never[] = [];

export function Grid({ grid, rows, tf, name, children }: { grid: GridCtl; rows: MarketRow[] | null; tf: Timeframe; name: string; children: ReactNode }) {
  return <div className={`cgrid g${grid.id}`}>
    {Array.from({ length: grid.n }, (_, i) => i).filter((i) => i !== grid.active).map((i) => <div key={i} className={`gslot s${i}`}>{(() => { const p = grid.at(i); return <Mini p={p} i={i} row={rows?.find((r) => r.id === p.symbol)} onOpen={() => grid.activate(i)} />; })()}</div>)}
    <div key="main" className={`gslot s${grid.active}${grid.n > 1 ? ' on' : ''}`}>{grid.n > 1 && <span className="gname main"><b>{name}</b><span>{TF_LABEL[tf] ?? tf}</span></span>}{children}</div>
  </div>;
}
export function GridMenu({ grid }: { grid: GridCtl }) {
  const cur = GRIDS.find((g) => g[0] === grid.id)!;
  const Ico = ({ d }: { d: string }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
  return <Menu label="Layout" trigger={<Ico d={cur[3]} />}>
    <div className="gpick" role="group" aria-label="Charts">{GRIDS.map(([id, , label, d]) => <button key={id} data-close className={grid.id === id ? 'on' : ''} aria-pressed={grid.id === id} aria-label={label} title={label} onClick={() => grid.choose(id)}><Ico d={d} /></button>)}</div>
    <button className="mrow" role="switch" aria-checked={grid.sameSymbol} onClick={() => grid.put({ sameSymbol: !grid.sameSymbol })}><span>Same market</span><kbd>{grid.sameSymbol ? 'On' : 'Off'}</kbd></button>
    <button className="mrow" role="switch" aria-checked={grid.sameTf} onClick={() => grid.put({ sameTf: !grid.sameTf })}><span>Same timeframe</span><kbd>{grid.sameTf ? 'On' : 'Off'}</kbd></button>
  </Menu>;
}
