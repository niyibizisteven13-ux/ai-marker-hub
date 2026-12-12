import { useEffect, useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Icon } from '@bwenge/ui';
import uiCss from '@bwenge/ui/src/ui.css';
import overlayCss from './overlay.css';
import { readChart, type ChartInfo } from './tradingview.js';
import { useExt } from './useExt.js';
import { Body, PineButton } from './view.js';

const POS_KEY = 'overlayPos';
interface Pos { right: number; bottom: number; collapsed: boolean }

function Overlay() {
  const v = useExt(); const [chart, setChart] = useState<ChartInfo>(() => readChart(document, location.href)); const [toast, setToast] = useState<string | null>(null);
  const [pos, setPos] = useState<Pos>({ right: 16, bottom: 56, collapsed: false }); const drag = useRef<{ x: number; y: number; r: number; b: number } | null>(null);
  useEffect(() => { void chrome.storage.local.get(POS_KEY).then((r) => { if (r[POS_KEY]) setPos(r[POS_KEY] as Pos); }); }, []);
  useEffect(() => { const t = setInterval(() => setChart(readChart(document, location.href)), 2000); return () => clearInterval(t); }, []);
  const save = (p: Pos) => { setPos(p); void chrome.storage.local.set({ [POS_KEY]: p }); };
  const say = (t: string) => { setToast(t); setTimeout(() => setToast(null), 2400); };
  if (!chart.gold || !v.loaded) return null; // not a gold chart (or nothing loaded yet): stay invisible
  const r = v.run; const price = r?.price;
  const onDown = (e: React.PointerEvent) => { if ((e.target as HTMLElement).closest('button')) return; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); drag.current = { x: e.clientX, y: e.clientY, r: pos.right, b: pos.bottom }; };
  const onMove = (e: React.PointerEvent) => { const d = drag.current; if (!d) return; setPos({ ...pos, right: Math.max(0, Math.min(window.innerWidth - 120, d.r - (e.clientX - d.x))), bottom: Math.max(0, Math.min(window.innerHeight - 60, d.b - (e.clientY - d.y))) }); };
  const onUp = () => { if (drag.current) { drag.current = null; save(pos); } };
  return (
    <div className="wrap" style={{ right: pos.right, bottom: pos.bottom }} data-testid="bwenge-overlay">
      <div className="panel">
        <div className="bar" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
          <svg width="20" height="20" viewBox="0 0 128 128" aria-hidden><rect width="128" height="128" rx="28" fill="#161b24" /><path d="M28 92 52 60l18 18 30-40" fill="none" stroke="#e6b84a" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" /></svg>
          <b>{price ? price.toFixed(2) : '—'}</b>{r && <small className={r.change >= 0 ? 'up' : 'down'}>{r.change >= 0 ? '▲' : '▼'}{Math.abs(r.change).toFixed(2)}</small>}
          <span className="sp" />
          <button className="ib" title="Open side panel" aria-label="Open side panel" onClick={() => { void chrome.runtime.sendMessage({ type: 'open-panel' }); }}><Icon name="list" size={15} /></button>
          <button className="ib" title={pos.collapsed ? 'Expand' : 'Collapse'} aria-label={pos.collapsed ? 'Expand' : 'Collapse'} onClick={() => save({ ...pos, collapsed: !pos.collapsed })}><Icon name="chevron" size={15} style={{ transform: pos.collapsed ? 'rotate(180deg)' : undefined }} /></button>
        </div>
        {!pos.collapsed && (
          <div className="body">
            <Body v={v} compact onToast={say} />
            <div className="foot"><PineButton v={v} onToast={say} /><span className="chip" title={v.status?.mode === 'live' ? 'Live data' : 'Demo data'}><Icon name={v.status?.mode === 'live' ? 'live' : 'flask'} size={13} /></span></div>
            <p className="tiny">Analysis only · not financial advice</p>
          </div>
        )}
        {toast && <div className="toast" role="status">{toast}</div>}
      </div>
    </div>
  );
}

/** Mounts the overlay inside a shadow root so the page's styles cannot touch it and ours cannot touch the page. Any failure is swallowed: the page must never break. */
function mount() {
  try {
    if (document.getElementById('bwenge-overlay-host')) return;
    const host = document.createElement('div'); host.id = 'bwenge-overlay-host'; document.documentElement.appendChild(host);
    const root = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style'); style.textContent = `${uiCss.replace(/:root/g, ':host')}\n${overlayCss}`; root.appendChild(style);
    const el = document.createElement('div'); root.appendChild(el); createRoot(el).render(<Overlay />);
  } catch { /* fail quietly */ }
}
mount();
