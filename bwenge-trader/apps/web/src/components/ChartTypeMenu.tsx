import { BRICKS, CHART_TYPES, setLook, useLook, type ChartType } from '../lib/look.js';
import { Menu } from './Menu.js';
import { Dialog } from './pro/Dialog.js';

const PATHS: Record<ChartType, string> = { candles: 'M7 3v3M7 16v5M17 3v5M17 18v3M5 6h4v10H5zM15 8h4v10h-4z', hollow: 'M7 3v3M7 16v5M17 3v5M17 18v3M5 6h4v10H5zM15 8h4v10h-4z', heikin: 'M5 4v3M5 15v4M12 6v2M12 16v3M19 8v2M19 17v3M3 7h4v8H3zM10 8h4v8h-4zM17 10h4v7h-4z', bars: 'M7 4v16M4 8h3M7 15h3M17 4v16M14 9h3M17 17h3', line: 'M3 17l6-7 4 4 8-9', area: 'M3 15l6-6 4 4 8-8v15H3z', volcandles: 'M6 3v3M6 18v3M15 4v4M15 16v4M3.5 6h5v12h-5zM10 8h10v8H10z', highlow: 'M5 7v10M10 4v12M15 8v11M20 5v10', markers: 'M3 17l6-7 4 4 7-8M3 17h.01M9 10h.01M13 14h.01M20 6h.01', step: 'M3 18h5v-6h5v3h4V6h4', hlcarea: 'M3 12l6-6 5 4 7-6M3 18l6-5 5 3 7-6M3 12v6M21 4v6', baseline: 'M3 12h18M3 16c3 0 3-9 7-9s4 10 7 10 3-5 4-8', columns: 'M5 20V9M10 20V5M15 20v-8M20 20V7', renko: 'M3 15h5v5H3zM8 10h5v5H8zM13 5h5v5h-5z', linebreak: 'M4 12h4v8H4zM9 6h4v10H9zM14 3h4v9h-4z', range: 'M4 9h4v9H4zM10 5h4v9h-4zM16 8h4v9h-4z', kagi: 'M4 20V8h5v7h5V4h6v10', pnf: 'M4 5l4 4M8 5L4 9M4 11l4 4M8 11l-4 4M17 5a2.5 2.5 0 100 5 2.5 2.5 0 000-5zM17 13a2.5 2.5 0 100 5 2.5 2.5 0 000-5z' };
const Glyph = ({ t }: { t: ChartType }) => <svg width="18" height="18" viewBox="0 0 24 24" fill={t === 'candles' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={PATHS[t]} /></svg>;

/** How the price is drawn, and in which colours. */
export function ChartTypes() {
  const look = useLook();
  return <>
    <div className="ctypes">{CHART_TYPES.map(([t, name]) => <button key={t} data-close className={`mrow ${look.type === t ? 'on' : ''}`} aria-pressed={look.type === t} onClick={() => setLook({ type: t })}><Glyph t={t} /><span>{name}</span></button>)}</div>
    <button className="mrow vol" role="switch" aria-checked={look.profile} onClick={() => setLook({ profile: !look.profile })}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M20 4v16M20 7h-6M20 12H6M20 17h-9" /></svg><span>Volume by price</span><kbd>{look.profile ? 'On' : 'Off'}</kbd></button>
    <button className="mrow" role="switch" aria-checked={look.tint} disabled={BRICKS.has(look.type) && look.type === 'kagi'} onClick={() => setLook({ tint: !look.tint })}><svg width="18" height="18" viewBox="0 0 24 24" aria-hidden><circle cx="8.5" cy="12" r="5" fill={look.up} /><circle cx="15.5" cy="12" r="5" fill={look.down} /></svg><span>Colour</span><kbd>{look.tint ? 'On' : 'Off'}</kbd></button>
    {look.tint && <div className="mgroup inks"><label>Up<input type="color" value={look.up} onChange={(e) => setLook({ up: e.target.value })} aria-label="Colour of rising candles" /></label><label>Down<input type="color" value={look.down} onChange={(e) => setLook({ down: e.target.value })} aria-label="Colour of falling candles" /></label></div>}
  </>;
}
export const TypeIcon = () => <Glyph t={useLook().type} />;
export const ChartTypeMenu = ({ align = 'left' }: { align?: 'left' | 'right' }) => <Menu label="Chart type" align={align} trigger={<TypeIcon />}><ChartTypes /></Menu>;
/** The same on the phone, with the price scale, which has no room on the chart there. */
export function ChartTypeDialog({ onClose }: { onClose: () => void }) {
  const look = useLook();
  return <Dialog title="Chart type" onClose={onClose}><div className="stlist typesheet"><ChartTypes />
    <div className="mgroup" role="group" aria-label="Price scale"><span>Scale</span><div className="seg">{([['normal', 'Price'], ['percent', 'Percent'], ['log', 'Log']] as const).map(([k, t]) => <button key={k} className={look.scale === k ? 'on' : ''} aria-pressed={look.scale === k} onClick={() => setLook({ scale: k })}>{t}</button>)}</div></div></div></Dialog>;
}
