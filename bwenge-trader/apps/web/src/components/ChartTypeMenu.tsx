import { CHART_TYPES, setLook, useLook, type ChartType } from '../lib/look.js';
import { Menu } from './Menu.js';

const PATHS: Record<ChartType, string> = { candles: 'M7 3v3M7 16v5M17 3v5M17 18v3M5 6h4v10H5zM15 8h4v10h-4z', hollow: 'M7 3v3M7 16v5M17 3v5M17 18v3M5 6h4v10H5zM15 8h4v10h-4z', heikin: 'M5 4v3M5 15v4M12 6v2M12 16v3M19 8v2M19 17v3M3 7h4v8H3zM10 8h4v8h-4zM17 10h4v7h-4z', bars: 'M7 4v16M4 8h3M7 15h3M17 4v16M14 9h3M17 17h3', line: 'M3 17l6-7 4 4 8-9', area: 'M3 15l6-6 4 4 8-8v15H3z' };
const Glyph = ({ t }: { t: ChartType }) => <svg width="18" height="18" viewBox="0 0 24 24" fill={t === 'candles' ? 'currentColor' : 'none'} stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden><path d={PATHS[t]} /></svg>;

/** How the price is drawn, and whether volume shows under it. */
export function ChartTypeMenu({ align = 'left' }: { align?: 'left' | 'right' }) {
  const look = useLook();
  return <Menu label="Chart type" align={align} trigger={<Glyph t={look.type} />}>
    {CHART_TYPES.map(([t, name]) => <button key={t} data-close className={`mrow ${look.type === t ? 'on' : ''}`} aria-pressed={look.type === t} onClick={() => setLook({ type: t })}><Glyph t={t} /><span>{name}</span></button>)}
    <button className="mrow vol" role="switch" aria-checked={look.volume} onClick={() => setLook({ volume: !look.volume })}><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden><path d="M5 20v-6M12 20V6M19 20v-9" /></svg><span>Volume</span><kbd>{look.volume ? 'On' : 'Off'}</kbd></button>
  </Menu>;
}
