import { useEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent as RKey, type PointerEvent as RPtr } from 'react';
import { sessionsAt, TF_MS, type Trend } from '@bwenge/engine';
import { DISCLAIMER, Icon, type IconName } from '@bwenge/ui';
import { Chart } from './components/Chart.js';
import { SignalPanel } from './components/SignalPanel.js';
import { SignalLog } from './components/SignalLog.js';
import { PerformancePage } from './components/PerformancePage.js';
import { SettingsPanel } from './components/SettingsPanel.js';
import { useBwenge } from './lib/useBwenge.js';
import { usePush } from './lib/usePush.js';
import { useAi } from './lib/useAi.js';
import { AskPanel } from './components/AskPanel.js';
import { BacktestPanel } from './components/BacktestPanel.js';
import { AgentCard } from './components/AgentCard.js';
import { marketStatus, untilText } from '@bwenge/data';
import { loadChartMode, loadChartSource, loadFocus, saveChartMode, saveChartSource, saveFocus, visibleFor, type ChartMode, type ChartSource } from './lib/mode.js';
import { TradingViewChart } from './components/TradingViewChart.js';
import { clampSize, glassVars, loadLayout, saveLayout, sizeFromPointer, DEFAULT_LAYOUT, type Dock, type Layout } from './lib/layout.js';
import { toPine } from '@bwenge/core';
import { CHART_TIMEFRAMES, BIAS_FOR } from '@bwenge/core';
import { isActive } from '@bwenge/core';

type Tab = 'signal' | 'ask' | 'backtest' | 'log' | 'stats' | 'settings';
const ARROW: Record<Trend, string> = { up: '▲', down: '▼', range: '◆' };
const DOCK_ICON: Record<Dock, string> = { right: 'M3 4h18v16H3zM15 4v16', left: 'M3 4h18v16H3zM9 4v16', bottom: 'M3 4h18v16H3zM3 14h18' };
const DockIcon = ({ d }: { d: string }) => <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" aria-hidden><path d={d} /></svg>;
const SESSION_NAME = { asia: 'Asia', london: 'London', newyork: 'New York' } as const;
const SESSION_SHORT = { asia: 'ASIA', london: 'LDN', newyork: 'NY' } as const;

export function App() {
  const b = useBwenge(); const { settings, snap, entry, analysis, log } = b;
  const [tab, setTab] = useState<Tab>('signal');
  const [toast, setToast] = useState<string | null>(null);
  const push = usePush();
  const ai = useAi(); const [seed, setSeed] = useState<string | null>(null);
  const [chartSrc, setChartSrcState] = useState<ChartSource>(() => loadChartSource());
  const setChartSrc = (c: ChartSource) => { saveChartSource(c); setChartSrcState(c); };
  const [focus, setFocusState] = useState<boolean>(() => loadFocus());
  const setFocus = (on: boolean) => { saveFocus(on); setFocusState(on); };
  useEffect(() => { const k = (e: KeyboardEvent) => { if ((e.target as HTMLElement | null)?.closest('input, textarea, select')) return; if (e.key === 'Escape') setFocus(false); else if ((e.key === 'f' || e.key === 'F') && !e.metaKey && !e.ctrlKey) setFocus(!focus); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); });
  const [layout, setLayoutState] = useState<Layout>(() => loadLayout());
  const setLayout = (n: Layout) => { saveLayout(n); setLayoutState(n); };
  const mainRef = useRef<HTMLElement>(null);
  const size = clampSize(layout.dock, layout.size, typeof window === 'undefined' ? 1600 : window.innerWidth, typeof window === 'undefined' ? 900 : window.innerHeight);
  const drag = (e: RPtr<HTMLDivElement>) => {
    const el = mainRef.current; if (!el) return; e.preventDefault(); const h = e.currentTarget; h.setPointerCapture(e.pointerId); const box = el.getBoundingClientRect(); document.body.classList.add('dragging');
    const move = (m: PointerEvent) => setLayoutState((l) => ({ ...l, size: clampSize(l.dock, sizeFromPointer(l.dock, m.clientX, m.clientY, box), window.innerWidth, window.innerHeight) }));
    const up = () => { h.removeEventListener('pointermove', move); h.removeEventListener('pointerup', up); h.removeEventListener('pointercancel', up); document.body.classList.remove('dragging'); setLayoutState((l) => { saveLayout(l); return l; }); };
    h.addEventListener('pointermove', move); h.addEventListener('pointerup', up); h.addEventListener('pointercancel', up);
  };
  const nudge = (e: RKey<HTMLDivElement>) => { const grow = layout.dock === 'right' ? 'ArrowLeft' : layout.dock === 'left' ? 'ArrowRight' : 'ArrowUp', shrink = layout.dock === 'right' ? 'ArrowRight' : layout.dock === 'left' ? 'ArrowLeft' : 'ArrowDown'; if (e.key !== grow && e.key !== shrink) return; e.preventDefault(); setLayout({ ...layout, size: clampSize(layout.dock, size + (e.key === grow ? 24 : -24), window.innerWidth, window.innerHeight) }); };
  const appStyle = { ...glassVars(layout.glass), '--side': `${size}px` } as CSSProperties;
  const [mk, setMk] = useState(() => marketStatus(Date.now())); useEffect(() => { const t = setInterval(() => setMk(marketStatus(Date.now())), 30_000); return () => clearInterval(t); }, []);
  const [auto, setAutoState] = useState<boolean>(() => { try { return localStorage.getItem('bwenge.agent.auto') === '1'; } catch { return false; } }); const toggleAuto = () => { const n = !auto; setAutoState(n); try { localStorage.setItem('bwenge.agent.auto', n ? '1' : '0'); } catch { /* ignore */ } };
  const lastAuto = useRef<string | null>(null);
  const [chartMode, setChartModeState] = useState<ChartMode>(() => loadChartMode());
  const setChartMode = (m: ChartMode) => { saveChartMode(m); setChartModeState(m); };
  const last = entry[entry.length - 1], prev = entry[entry.length - 2];
  const sessions = last ? sessionsAt(last.time + TF_MS[settings.entryTf], { asia: { startHour: 0, endHour: 7 }, london: { startHour: 7, endHour: 16 }, newyork: { startHour: 12, endHour: 21 } }) : [];
  const shown = useMemo(() => entry.slice(-900), [entry]);
  const chartSignals = useMemo(() => log.slice(-14), [log]);
  const selected = (b.selectedId ? log.find((l) => l.signal.id === b.selectedId)?.signal : null) ?? [...log].reverse().find((l) => isActive(l.signal))?.signal ?? null;
  const activeSig = [...log].reverse().find((l) => isActive(l.signal))?.signal ?? null;
  useEffect(() => { if (auto && ai.available && mk.open && activeSig && lastAuto.current !== activeSig.id) { lastAuto.current = activeSig.id; void ai.analyse(); } }, [auto, ai.available, mk.open, activeSig?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  const change = last && prev ? last.close - prev.close : 0;
  const r = snap.replay;

  const copy = (t: string) => { void navigator.clipboard?.writeText(t).catch(() => {}); setToast(`Copied ${t}`); setTimeout(() => setToast(null), 1400); };
  const tabs: Array<[Tab, IconName, string, number?]> = [['signal', 'target', 'Signal'], ...(ai.available ? [['ask', 'sparkle', 'Ask AI'] as [Tab, IconName, string]] : []), ['backtest', 'candle', 'Backtest'], ['log', 'list', 'Log', log.length], ['stats', 'chart', 'Performance'], ['settings', 'sliders', 'Settings']];

  return (
    <div className={`app${focus ? ' focus' : ''} dock-${layout.dock}${layout.open ? '' : ' shut'}`} style={appStyle}>
      <header className="top">
        <div className="brand" title="Bwenge · XAUUSD"><img src="/bwenge.svg" alt="" width={28} height={28} style={{ borderRadius: 8 }} /><em>XAU</em>{ai.available && <em className="aichip" title="Powered by AI"><Icon name="sparkle" size={11} /> AI</em>}</div>
        <div className="price" data-testid="price">{last ? last.close.toFixed(2) : '—'} <small className={change >= 0 ? 'up' : 'down'}>{change >= 0 ? '▲' : '▼'} {Math.abs(change).toFixed(2)}</small></div>
        <nav className="seg" aria-label="Timeframe">{CHART_TIMEFRAMES.map((tf) => <button key={tf} className={settings.entryTf === tf ? 'on' : ''} onClick={() => b.setSettings({ ...settings, entryTf: tf })}>{tf}</button>)}</nav>
        <div className="seg" role="group" aria-label="Chart">
          <button className={chartSrc === 'bwenge' ? 'on' : ''} onClick={() => setChartSrc('bwenge')} aria-label="Bwenge chart with zones" title="Bwenge chart: zones, levels and signal boxes drawn on it"><Icon name="layers" size={16} /></button>
          <button className={chartSrc === 'tv' ? 'on' : ''} onClick={() => setChartSrc('tv')} aria-label="TradingView chart" title="TradingView's own real-time chart">TV</button>
        </div>
        <div className="chips" aria-label="Market bias">
          {(['D1', 'H4', 'H1', 'M15'] as const).map((tf) => { const t = analysis?.trends[tf]; return t ? <span key={tf} className={`chip trend ${t}`} title={`${tf} trend`}>{tf}{ARROW[t]}</span> : null; })}
          {b.mode === 'live' && (mk.open ? <span className="chip live" title={`Gold is trading. Closes in ${untilText(mk.changesAt - Date.now())}`}><i />LIVE</span> : <span className="chip closed" title="Gold is closed">Closed · {untilText(mk.changesAt - Date.now())}</span>)}
          <span className="chip" title={sessions.length ? `Open now: ${sessions.map((x) => SESSION_NAME[x]).join(' + ')}` : 'Markets quiet (off hours)'}><Icon name="globe" size={13} />{sessions.length ? sessions.map((x) => SESSION_SHORT[x]).join('·') : 'off'}</span>
        </div>
        {push.supported && push.serverPush && (
          <div className="seg" role="group" aria-label="Alerts">
            <button className={push.on ? 'on' : ''} onClick={() => { void push.toggle(); }} disabled={push.busy || push.denied} aria-pressed={push.on} aria-label={push.on ? 'Alerts on' : 'Alerts off'} title={push.denied ? 'Notifications are blocked for this site in your browser settings' : push.on ? 'Alerts on for this device. Click to turn off' : 'Get alerts on this device'}><Icon name="bell" size={16} /></button>
            {push.on && <button onClick={() => { void push.test(); }} aria-label="Send a test alert" title="Send a test alert"><Icon name="bolt" size={16} /></button>}
            {push.email && <span className="mailtag" title="Email alerts are on" aria-label="Email alerts on"><Icon name="news" size={15} /></span>}
          </div>
        )}
        <div className="seg docks" role="group" aria-label="Panel position">
          {(['left', 'bottom', 'right'] as Dock[]).map((d) => <button key={d} className={layout.open && layout.dock === d ? 'on' : ''} aria-pressed={layout.open && layout.dock === d} aria-label={`Panel ${d}`} title={`Panel ${d}`} onClick={() => setLayout({ ...layout, dock: d, open: true, size: d === 'bottom' ? Math.min(layout.size, 320) : Math.max(layout.size, 340) })}><DockIcon d={DOCK_ICON[d]} /></button>)}
          <button className={!layout.open ? 'on' : ''} aria-pressed={!layout.open} aria-label={layout.open ? 'Hide panel' : 'Show panel'} title={layout.open ? 'Hide the panel' : 'Show the panel'} onClick={() => setLayout({ ...layout, open: !layout.open })}><Icon name="chevron" size={16} /></button>
        </div>
        <button className="seg focusbtn" onClick={() => setFocus(!focus)} aria-pressed={focus} aria-label={focus ? 'Show panels' : 'Chart only'} title={focus ? 'Show the panels again (Esc)' : 'Chart only: hide the panels (F)'}><Icon name={focus ? 'shrink' : 'expand'} size={17} /></button>
        <div className="seg feed" role="group" aria-label="Data source">
          <button className={b.mode === 'demo' ? 'on' : ''} onClick={() => b.setMode('demo')} title="Demo (synthetic data)" aria-label="Demo"><Icon name="flask" size={16} /></button>
          <label className={`filebtn ${b.mode === 'file' ? 'on' : ''}`} title="Load a CSV file" aria-label="File"><Icon name="folder" size={16} /><input type="file" accept=".csv,.txt" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void b.loadFile(f); e.target.value = ''; }} /></label>
          <button className={b.mode === 'live' ? 'on' : ''} disabled={b.liveAvailable === false} title={b.liveAvailable === false ? 'Live needs TWELVEDATA_API_KEY in .env' : 'Live XAUUSD'} aria-label="Live" onClick={() => b.setMode('live')}><Icon name="live" size={16} /></button>
        </div>
      </header>

      {(b.fileError || snap.error) && <div className="banner warn" role="alert"><Icon name="info" size={15} /> {b.fileError ?? snap.error}</div>}
      {b.mode === 'live' && !mk.open && <div className="banner info closedbar"><Icon name="clock" size={14} /> Market closed · reopens in {untilText(mk.changesAt - Date.now())} · showing the last session</div>}
      {b.mode === 'demo' && <div className="banner info"><Icon name="flask" size={14} /> Demo · synthetic data</div>}

      <main className="main" ref={mainRef}>
        <section className="chartcol">
          {r && (
            <div className="replay" data-testid="replay">
              <button onClick={() => (r.playing ? b.feed.pause?.() : b.feed.play?.())} aria-label={r.playing ? 'Pause' : 'Play'} title={r.playing ? 'Pause' : 'Play'}><Icon name={r.playing ? 'pause' : 'play'} size={16} /></button>
              <button onClick={() => b.feed.step?.(1)} aria-label="Next candle" title="Next candle"><Icon name="step" size={16} /></button>
              <button onClick={() => b.feed.step?.(12)} aria-label="Forward one hour" title="Forward one hour"><Icon name="fast" size={16} /></button>
              <input type="range" min={0} max={1} step={0.001} value={r.index / r.total} onChange={(e) => b.feed.seek?.(Number(e.target.value))} aria-label="Position in history" />
              <select value={r.speed} onChange={(e) => b.feed.setSpeed?.(Number(e.target.value))} aria-label="Replay speed">{[1, 4, 8, 20, 60].map((v) => <option key={v} value={v}>{v}×</option>)}</select>
            </div>
          )}
          <div className="chartwrap">
          {chartSrc === 'tv'
            ? <TradingViewChart tf={settings.entryTf} />
            : <Chart candles={shown} tf={settings.entryTf} {...(() => { const v = visibleFor(chartMode, analysis?.drawings ?? [], chartSignals, settings.showEma); return { drawings: v.drawings, signals: v.signals, showEma: v.ema, markers: v.markers, swift: chartMode === 'bare' || !settings.strategies.swift ? [] : analysis?.overlays.swift ?? [] }; })()} clean={chartMode !== 'full'} resetKey={`${b.feed.label}|${settings.entryTf}`} />}
          <AgentCard agent={ai.agent} busy={ai.agentBusy} error={ai.agentError} signal={activeSig} auto={auto} onAuto={toggleAuto} onRun={() => void ai.analyse()} onClose={ai.dismissAgent} canRun={ai.available === true} />
          </div>
          <div className="status"><span>{snap.status}</span>{chartSrc === 'bwenge' && <span className="seg mini" role="group" aria-label="Chart detail"><button className={chartMode === 'clean' ? 'on' : ''} onClick={() => setChartMode('clean')} aria-pressed={chartMode === 'clean'} title="Clean: only the zones and levels nearest to price and the signal">Clean</button><button className={chartMode === 'full' ? 'on' : ''} onClick={() => setChartMode('full')} aria-pressed={chartMode === 'full'} title="Full: everything the engine found">Full</button><button className={chartMode === 'bare' ? 'on' : ''} onClick={() => setChartMode('bare')} aria-pressed={chartMode === 'bare'} title="Bare: candles only">Bare</button></span>}{b.mode === 'live' && analysis && <button className="pinebtn" onClick={() => { void navigator.clipboard?.writeText(toPine(analysis.drawings, log.map((l) => l.signal), analysis.time, TF_MS[settings.entryTf])).catch(() => {}); setToast('Pine script copied. In TradingView: Pine Editor, paste, Add to chart'); setTimeout(() => setToast(null), 3500); }} title="Copy a TradingView Pine script that draws these zones, levels and the signal on your own TradingView chart" aria-label="Copy Pine script"><Icon name="pine" size={13} /> Pine</button>}<span>{settings.entryTf} · {BIAS_FOR[settings.entryTf]} · UTC</span></div>
        </section>

        <aside className="side">
          <div className="handle" role="separator" tabIndex={0} aria-orientation={layout.dock === 'bottom' ? 'horizontal' : 'vertical'} aria-label="Resize panel (drag, or use the arrow keys; double-click resets)" title="Drag to resize · double-click to reset" onPointerDown={drag} onKeyDown={nudge} onDoubleClick={() => setLayout({ ...layout, size: layout.dock === 'bottom' ? 280 : DEFAULT_LAYOUT.size })}><i /></div>
          <div className="tabs" role="tablist">{tabs.map(([k, icon, label, n]) => <button key={k} role="tab" aria-selected={tab === k} aria-label={label} title={label} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}><Icon name={icon} size={19} />{n ? <i className="badge">{n}</i> : null}</button>)}</div>
          <div className="panel">
            {tab === 'signal' && <SignalPanel signal={selected} analysis={analysis} settings={settings} onCopy={copy} onAsk={ai.available ? (q) => { setSeed(q); setTab('ask'); } : undefined} />}
            {tab === 'ask' && <AskPanel ai={ai} seed={seed} onSeedUsed={() => setSeed(null)} />}
            {tab === 'backtest' && <BacktestPanel onAsk={ai.available ? (q) => { setSeed(q); setTab('ask'); } : undefined} />}
            {tab === 'log' && <SignalLog log={log} selectedId={selected?.id ?? null} onSelect={(id) => { b.setSelectedId(id); setTab('signal'); }} />}
            {tab === 'stats' && <PerformancePage log={log} />}
            {tab === 'settings' && <SettingsPanel s={settings} set={b.setSettings} glass={layout.glass} setGlass={(g) => setLayout({ ...layout, glass: g })} />}
          </div>
        </aside>
      </main>
      {(toast || push.message) && <div className="toast" role="status">{toast ?? push.message}</div>}
      <footer className="disclaimer"><Icon name="info" size={13} /> {DISCLAIMER}<a className="credit" href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer" title="Charts use TradingView Lightweight Charts, an open-source library">Charts: TradingView Lightweight Charts™</a></footer>
    </div>
  );
}
