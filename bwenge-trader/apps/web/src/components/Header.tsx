import { useEffect, useRef, useState, type ReactNode } from 'react';
import { Icon, Logo, Mark } from '@bwenge/ui';
import { ToolIcon } from './chart/ToolIcon.js';
import { untilText, type MarketStatus } from '@bwenge/data';
import type { Dock, Layout } from '../lib/layout.js';
import type { FeedMode } from '../lib/feed.js';
import type { Account } from '../lib/useAi.js';
import type { ChartSource } from '../lib/mode.js';
import { specOf, type SymbolId } from '@bwenge/data';
import { px } from '../lib/markets.js';
import { ZONES, getZone, offsetLabel, setZone } from '../lib/tz.js';
import type { usePush } from '../lib/usePush.js';

const DOCK_ICON: Record<Dock, string> = { right: 'M3 4h18v16H3zM15 4v16', left: 'M3 4h18v16H3zM9 4v16', bottom: 'M3 4h18v16H3zM3 14h18' };
const Svg = ({ d, size = 16 }: { d: string; size?: number }) => <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" aria-hidden><path d={d} /></svg>;

/** The names traders use: 5m, 1h, 1D. */
const TF_LABEL: Record<string, string> = { M1: '1m', M3: '3m', M5: '5m', M10: '10m', M15: '15m', M30: '30m', H1: '1h', H4: '4h', D1: '1D' };
const PRIMARY_TFS = ['M5', 'M15', 'H1', 'H4', 'D1'];
/** A small popover: closes on outside click or Esc. */
function Menu({ label, trigger, children, align = 'right' }: { label: string; trigger: ReactNode; children: ReactNode; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false); const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (!open) return; const down = (e: MouseEvent) => { if (!box.current?.contains(e.target as Node)) setOpen(false); }, key = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); }; document.addEventListener('mousedown', down); document.addEventListener('keydown', key); return () => { document.removeEventListener('mousedown', down); document.removeEventListener('keydown', key); }; }, [open]);
  return <div className="menu" ref={box}><button className={`iconbtn ${open ? 'on' : ''}`} aria-label={label} aria-expanded={open} title={label} onClick={() => setOpen(!open)}>{trigger}</button>{open && <div className={`menupanel ${align}`} role="menu" onClick={(e) => { if ((e.target as HTMLElement).closest('[data-close]')) setOpen(false); }}>{children}</div>}</div>;
}

export interface HeaderProps {
  symbol: SymbolId; /** Opens the symbol search. */ onSearch: () => void;
  price: number | null; /** Today's change in percent, as the markets list shows it. */ pct: number | null; change: number; prevClose: number | null;
  tfs: readonly string[]; tf: string; onTf: (tf: string) => void; chartSrc: ChartSource; onChartSrc: (c: ChartSource) => void;
  indicators: number; onIndicators: () => void; live: boolean; mk: MarketStatus; sessionTip: string;
  push: ReturnType<typeof usePush>; layout: Layout; setLayout: (l: Layout) => void; focus: boolean; setFocus: (on: boolean) => void;
  mode: FeedMode; setMode: (m: FeedMode) => void; liveAvailable: boolean | null; onFile: (f: File) => void; account: Account | null; authOn: boolean;
}

export function Header(h: HeaderProps) {
  const day = h.pct !== null, pct = h.pct ?? (h.prevClose ? (h.change / h.prevClose) * 100 : 0), up = pct >= 0;
  // The price blinks green or red for a moment when it ticks, like a trading terminal, so you can see the market breathe without watching the digits.
  const [flash, setFlash] = useState<'up' | 'down' | null>(null), lastPrice = useRef<number | null>(h.price);
  useEffect(() => { const p = lastPrice.current; lastPrice.current = h.price; if (p === null || h.price === null || h.price === p) return; setFlash(h.price > p ? 'up' : 'down'); const t = setTimeout(() => setFlash(null), 420); return () => clearTimeout(t); }, [h.price]);
  const initial = (h.account?.owner ? 'O' : h.account?.email?.[0] ?? 'F').toUpperCase();
  return (
    <header className="top">
      <div className="hd-left">
        <Logo height={22} /><Mark size={22} />
        <button className="symbtn" onClick={h.onSearch} aria-label={`Market: ${specOf(h.symbol).name}`} aria-haspopup="dialog" title="Search markets (Ctrl K)">{specOf(h.symbol).name}<Icon name="chevron" size={14} /></button>
        <div className="hd-price" data-testid="price"><b className={flash ? `flash-${flash}` : ''}>{h.price !== null ? px(h.symbol, h.price) : '—'}</b><small className={day ? (up ? 'up' : 'down') : ''} title={day ? 'Today' : `${up ? '+' : '−'}${px(h.symbol, Math.abs(h.change))} on this candle`}>{up ? '+' : '−'}{Math.abs(pct).toFixed(2)}%</small></div>
      </div>
      <div className="hd-mid">
        <nav className="tfs" aria-label="Timeframe">{[...h.tfs.filter((t) => PRIMARY_TFS.includes(t)), ...(!PRIMARY_TFS.includes(h.tf) ? [h.tf] : [])].map((t) => <button key={t} className={h.tf === t ? 'on' : ''} aria-label={t} aria-pressed={h.tf === t} onClick={() => h.onTf(t)}>{TF_LABEL[t] ?? t}</button>)}{h.tfs.some((t) => !PRIMARY_TFS.includes(t)) && <Menu label="More timeframes" trigger={<Icon name="chevron" size={14} />} align="left">{h.tfs.filter((t) => !PRIMARY_TFS.includes(t)).map((t) => <button key={t} data-close className={`mrow ${h.tf === t ? 'on' : ''}`} onClick={() => h.onTf(t)}><span>{t === 'M1' ? '1 minute' : t === 'M3' ? '3 minutes' : t === 'M10' ? '10 minutes' : t === 'M30' ? '30 minutes' : t}</span></button>)}</Menu>}</nav>
        {h.chartSrc === 'bwenge' && <button className="hd-ind" onClick={h.onIndicators} aria-label="Indicators" title="Indicators ( / )"><ToolIcon name="fx" size={16} />Indicators{h.indicators > 0 && <b>{h.indicators}</b>}</button>}
      </div>
      <div className="hd-right">
        {h.live && <span className={`hd-status ${h.mk.open ? 'live' : ''}`} aria-label="Market" title={h.mk.open ? h.sessionTip : `${specOf(h.symbol).name} is closed`}>{h.mk.open ? <><i />Live</> : `Opens in ${untilText(h.mk.changesAt - Date.now())}`}</span>}
        {h.push.supported && h.push.serverPush && <button className="iconbtn bell" onClick={() => { void h.push.toggle(); }} disabled={h.push.busy || h.push.denied} aria-pressed={h.push.on} aria-label={h.push.on ? 'Alerts on' : 'Alerts off'} title={h.push.denied ? 'Notifications are blocked for this site in your browser' : h.push.on ? 'Alerts on for this device' : 'Turn alerts on'}><Icon name="bell" size={18} /></button>}
        <Menu label="View" trigger={<Svg d={DOCK_ICON[h.layout.dock]} size={18} />}>
          <div className="mgroup" role="group" aria-label="Chart"><span>Chart</span><div className="seg">
            <button data-close className={h.chartSrc === 'bwenge' ? 'on' : ''} aria-pressed={h.chartSrc === 'bwenge'} onClick={() => h.onChartSrc('bwenge')} aria-label="Fidxtrade chart" title="Zones, levels and signals drawn on it">Fidxtrade</button>
            <button data-close className={h.chartSrc === 'tv' ? 'on' : ''} aria-pressed={h.chartSrc === 'tv'} onClick={() => h.onChartSrc('tv')} aria-label="TradingView chart" title="TradingView's own real-time chart">TradingView</button>
          </div></div>
          <div className="mgroup" role="group" aria-label="Panel position"><span>Panel</span><div className="seg">{(['left', 'bottom', 'right'] as Dock[]).map((d) => <button key={d} data-close className={h.layout.open && h.layout.dock === d ? 'on' : ''} aria-pressed={h.layout.open && h.layout.dock === d} aria-label={`Panel ${d}`} title={`Panel ${d}`} onClick={() => h.setLayout({ ...h.layout, dock: d, open: true, size: d === 'bottom' ? Math.min(h.layout.size, 320) : Math.max(h.layout.size, 340) })}><Svg d={DOCK_ICON[d]} /></button>)}<button data-close className={!h.layout.open ? 'on' : ''} aria-pressed={!h.layout.open} aria-label={h.layout.open ? 'Hide panel' : 'Show panel'} title={h.layout.open ? 'Hide the panel' : 'Show the panel'} onClick={() => h.setLayout({ ...h.layout, open: !h.layout.open })}><Icon name="chevron" size={16} /></button></div></div>
          <button className="mrow" onClick={() => h.setFocus(!h.focus)} aria-pressed={h.focus} aria-label={h.focus ? 'Show panels' : 'Chart only'} data-close><Icon name={h.focus ? 'shrink' : 'expand'} size={16} /><span>{h.focus ? 'Show panels' : 'Chart only'}</span><kbd>F</kbd></button>
          <div className="mgroup" role="group" aria-label="Data source"><span>Data</span><div className="seg">
            <button data-close className={h.mode === 'demo' ? 'on' : ''} onClick={() => h.setMode('demo')} title="Demo (synthetic data)" aria-label="Demo"><Icon name="flask" size={16} /></button>
            <label className={`filebtn ${h.mode === 'file' ? 'on' : ''}`} title="Load a CSV file" aria-label="File"><Icon name="folder" size={16} /><input type="file" accept=".csv,.txt" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) h.onFile(f); e.target.value = ''; }} /></label>
            <button data-close className={h.mode === 'live' ? 'on' : ''} disabled={h.liveAvailable === false} title={h.liveAvailable === false ? 'Live needs the data key on the server' : 'Live'} aria-label="Live" onClick={() => h.setMode('live')}><Icon name="live" size={16} /></button>
          </div></div>
          {h.push.on && <button className="mrow" data-close onClick={() => { void h.push.test(); }} aria-label="Send a test alert"><Icon name="bell" size={16} /><span>Send a test alert</span></button>}
          <label className="mgroup tzpick"><span>Time zone <small>{offsetLabel()}</small></span><select aria-label="Time zone" value={getZone()} onChange={(e) => setZone(e.target.value)}>{ZONES.map((z) => <option key={z.id} value={z.id}>{z.label}</option>)}</select></label>
        </Menu>
        {h.authOn && (
          <Menu label="Account" trigger={<span className="avatar">{initial}</span>}>
            <div className="macct"><span className="avatar big">{initial}</span><div><b>{h.account?.owner ? 'Owner' : h.account?.email || 'Account'}</b>{h.account?.credits && <small>{h.account.credits.plan} · {h.account.credits.dayLimit === null ? 'unlimited' : `${Math.max(0, h.account.credits.dayLimit - h.account.credits.dayUsed).toLocaleString()} credits left today`}</small>}</div></div>
            <a className="mrow" href="https://www.bwenge.space" target="_blank" rel="noopener noreferrer"><Icon name="external" size={16} /><span>Bwenge</span></a>
            <form method="post" action="/logout"><button className="mrow danger" type="submit"><Icon name="stop" size={16} /><span>Sign out</span></button></form>
          </Menu>
        )}
      </div>
    </header>
  );
}
