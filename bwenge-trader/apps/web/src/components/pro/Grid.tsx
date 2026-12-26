import type { ReactNode } from 'react';
import { specOf } from '@bwenge/data';
import { Chart } from '../Chart.js';
import { Menu } from '../Menu.js';
import { GRIDS, type GridCtl, type Pane } from '../../lib/grid.js';
import { useMiniFeed, usePast } from '../../lib/useHistories.js';
import { liveChange, px, sidePct, type MarketRow } from '../../lib/markets.js';
import { Spark } from '../Spark.js';
import { ToolIcon } from '../chart/ToolIcon.js';
import { useKept } from '../../lib/kept.js';
import { layDesk, readWorkspaces, takeDesk } from '../../lib/workspaces.js';
import { TF_LABEL } from '../../lib/tfLabel.js';

const NONE: never[] = [];
/** One of the other charts: a click makes it the one in use. */
function Mini({ p, i, row, at, onOpen }: { /** During a replay: the moment to stand at. */ at: number | null; p: Pane; i: number; row?: MarketRow; onOpen: () => void }) {
  const now = useMiniFeed(p.symbol, p.tf), { c: past, tf: pastTf } = usePast(p.symbol, p.tf, at), tf = at === null ? p.tf : pastTf, c = at === null ? now : past ?? NONE, last = c[c.length - 1], ch = at === null ? liveChange(row, last?.close ?? null) : null, s = specOf(p.symbol);
  return <div className="gcell" onPointerDownCapture={(e) => { if (e.button === 0) onOpen(); }} data-testid={`pane-${i}`}>
    <button className="gname" onClick={onOpen} aria-label={`Use the ${s.name} chart`}><b>{s.name}</b><span>{TF_LABEL[tf] ?? tf}</span>{last && <span className="gpx">{px(p.symbol, last.close)}</span>}{ch !== null && <small className={ch >= 0 ? 'up' : 'down'}>{sidePct(ch)}</small>}</button>
    <Chart digits={s.decimals} candles={c} tf={tf} drawings={NONE} signals={NONE} showEma={false} clean markers={false} resetKey={`${p.symbol}|${tf}${at === null ? '' : '|replay'}`} link={`p${i}`} />
    {!c.length && at !== null && past && <p className="gnone">No candles this far back</p>}{!c.length && !(at !== null && past) && <div className="chartload" role="status" aria-label="Loading the chart"><Spark size={28} /></div>}
  </div>;
}

export function Grid({ grid, rows, at = null, children }: { at?: number | null; grid: GridCtl; rows: MarketRow[] | null; children: ReactNode }) {
  return <div className={`cgrid g${grid.id}`}>
    {Array.from({ length: grid.n }, (_, i) => i).filter((i) => i !== grid.active).map((i) => <div key={i} className={`gslot s${i}`}>{(() => { const p = grid.at(i); return <Mini at={at} p={p} i={i} row={rows?.find((r) => r.id === p.symbol)} onOpen={() => grid.activate(i)} />; })()}</div>)}
    <div key="main" className={`gslot s${grid.active}${grid.n > 1 ? ' on' : ''}`}>{children}</div>
  </div>;
}
export function GridMenu({ grid, tf }: { grid: GridCtl; tf: string }) {
  const [desks, keep] = useKept('bwenge.desks.v1', readWorkspaces), saveDesk = () => { const name = window.prompt('Name this workspace', '')?.trim().slice(0, 24); if (name) keep((l) => [{ name, tf, keys: takeDesk(localStorage) }, ...l.filter((x) => x.name !== name)]); };
  const cur = GRIDS.find((g) => g[0] === grid.id)!;
  const Ico = ({ d }: { d: string }) => <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
  return <Menu label="Layout" trigger={<Ico d={cur[3]} />}>
    <div className="gpick" role="group" aria-label="Charts">{GRIDS.map(([id, , label, d]) => <button key={id} data-close className={grid.id === id ? 'on' : ''} aria-pressed={grid.id === id} aria-label={label} title={label} onClick={() => grid.choose(id)}><Ico d={d} /></button>)}</div>
    <button className="mrow" role="switch" aria-checked={grid.sameSymbol} onClick={() => grid.put({ sameSymbol: !grid.sameSymbol })}><span>Same market</span><kbd>{grid.sameSymbol ? 'On' : 'Off'}</kbd></button>
    <button className="mrow" role="switch" aria-checked={grid.sameTf} onClick={() => grid.put({ sameTf: !grid.sameTf })}><span>Same timeframe</span><kbd>{grid.sameTf ? 'On' : 'Off'}</kbd></button>
    <h5>Workspaces</h5>{desks.map((w) => <div key={w.name} className="pine-item"><button className="mrow" onClick={() => { layDesk(w, localStorage); location.reload(); }}><span>{w.name}</span></button><button className="iconbtn" aria-label={`Delete ${w.name}`} title="Delete" onClick={() => { if (window.confirm(`Delete the workspace “${w.name}”?`)) keep((l) => l.filter((x) => x.name !== w.name)); }}><ToolIcon name="trash" size={14} /></button></div>)}
    <button className="mrow" onClick={saveDesk}><span>Save this workspace</span></button>
  </Menu>;
}
