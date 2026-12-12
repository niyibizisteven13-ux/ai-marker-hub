import { useMemo, useState } from 'react';
import { sessionsAt, TF_MS, type Trend } from '@bwenge/engine';
import { Chart } from './components/Chart.js';
import { SignalPanel } from './components/SignalPanel.js';
import { SignalLog } from './components/SignalLog.js';
import { PerformancePage } from './components/PerformancePage.js';
import { SettingsPanel } from './components/SettingsPanel.js';
import { useBwenge } from './lib/useBwenge.js';
import { CHART_TIMEFRAMES, BIAS_FOR } from './lib/settings.js';
import { isActive } from './lib/signalLog.js';

type Tab = 'signal' | 'log' | 'stats' | 'settings';
const ARROW: Record<Trend, string> = { up: '▲', down: '▼', range: '◆' };
const SESSION_NAME = { asia: 'Asia', london: 'London', newyork: 'New York' } as const;

export function App() {
  const b = useBwenge(); const { settings, snap, entry, analysis, log } = b;
  const [tab, setTab] = useState<Tab>('signal');
  const last = entry[entry.length - 1], prev = entry[entry.length - 2];
  const sessions = last ? sessionsAt(last.time + TF_MS[settings.entryTf], { asia: { startHour: 0, endHour: 7 }, london: { startHour: 7, endHour: 16 }, newyork: { startHour: 12, endHour: 21 } }) : [];
  const shown = useMemo(() => entry.slice(-900), [entry]);
  const chartSignals = useMemo(() => log.slice(-14), [log]);
  const selected = (b.selectedId ? log.find((l) => l.signal.id === b.selectedId)?.signal : null) ?? [...log].reverse().find((l) => isActive(l.signal))?.signal ?? null;
  const change = last && prev ? last.close - prev.close : 0;
  const r = snap.replay;

  return (
    <div className="app">
      <header className="top">
        <div className="brand"><svg width="26" height="26" viewBox="0 0 128 128" aria-hidden><rect width="128" height="128" rx="28" fill="#161b24" /><path d="M28 92 52 60l18 18 30-40" fill="none" stroke="#e6b84a" strokeWidth="10" strokeLinecap="round" strokeLinejoin="round" /></svg><span>Bwenge</span><em>XAUUSD</em></div>
        <div className="price" data-testid="price">{last ? last.close.toFixed(2) : '—'} <small className={change >= 0 ? 'up' : 'down'}>{change >= 0 ? '+' : ''}{change.toFixed(2)}</small></div>
        <nav className="tfs" aria-label="Timeframe">{CHART_TIMEFRAMES.map((tf) => <button key={tf} className={settings.entryTf === tf ? 'on' : ''} onClick={() => b.setSettings({ ...settings, entryTf: tf })}>{tf}</button>)}</nav>
        <div className="chips" aria-label="Market bias">
          {(['D1', 'H4', 'H1', 'M15'] as const).map((tf) => { const t = analysis?.trends[tf]; return t ? <span key={tf} className={`chip trend ${t}`} title={`${tf} trend`}>{tf} {ARROW[t]}</span> : null; })}
          <span className="chip grey" title="Sessions open now (UTC)">{sessions.length ? sessions.map((s) => SESSION_NAME[s]).join(' + ') : 'Off hours'}</span>
        </div>
        <div className="feed" role="group" aria-label="Data source">
          <button className={b.mode === 'demo' ? 'on' : ''} onClick={() => b.setMode('demo')}>Demo</button>
          <label className={`filebtn ${b.mode === 'file' ? 'on' : ''}`}>File<input type="file" accept=".csv,.txt" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) void b.loadFile(f); e.target.value = ''; }} /></label>
          <button className={b.mode === 'live' ? 'on' : ''} disabled={b.liveAvailable === false} title={b.liveAvailable === false ? 'Add TWELVEDATA_API_KEY to bwenge-trader/.env and restart' : 'Live XAUUSD'} onClick={() => b.setMode('live')}>Live</button>
        </div>
      </header>

      {(b.fileError || snap.error) && <div className="banner warn" role="alert">{b.fileError ?? snap.error}</div>}
      {b.mode === 'demo' && <div className="banner info">Demo mode: synthetic gold-like data, replayed like a live chart. Prices and results here are not real. Load a CSV or switch to Live for real data.</div>}

      <main className="main">
        <section className="chartcol">
          {r && (
            <div className="replay" data-testid="replay">
              <button onClick={() => (r.playing ? b.feed.pause?.() : b.feed.play?.())} aria-label={r.playing ? 'Pause' : 'Play'}>{r.playing ? '❚❚' : '▶'}</button>
              <button onClick={() => b.feed.step?.(1)} aria-label="Next candle">+1</button><button onClick={() => b.feed.step?.(12)} aria-label="Forward one hour">+1h</button>
              <input type="range" min={0} max={1} step={0.001} value={r.index / r.total} onChange={(e) => b.feed.seek?.(Number(e.target.value))} aria-label="Position in history" />
              <select value={r.speed} onChange={(e) => b.feed.setSpeed?.(Number(e.target.value))} aria-label="Replay speed">{[1, 4, 8, 20, 60].map((v) => <option key={v} value={v}>{v} candles/s</option>)}</select>
            </div>
          )}
          <Chart candles={shown} tf={settings.entryTf} drawings={analysis?.drawings ?? []} signals={chartSignals} showEma={settings.showEma} resetKey={`${b.feed.label}|${settings.entryTf}`} />
          <div className="status"><span>{snap.status}</span><span>{settings.entryTf} entries · {BIAS_FOR[settings.entryTf]} bias · times in UTC</span></div>
        </section>

        <aside className="side">
          <div className="tabs" role="tablist">{([['signal', 'Signal'], ['log', `Log${log.length ? ` (${log.length})` : ''}`], ['stats', 'Performance'], ['settings', 'Settings']] as const).map(([k, l]) => <button key={k} role="tab" aria-selected={tab === k} className={tab === k ? 'on' : ''} onClick={() => setTab(k)}>{l}</button>)}</div>
          <div className="panel">
            {tab === 'signal' && <SignalPanel signal={selected} analysis={analysis} settings={settings} />}
            {tab === 'log' && <SignalLog log={log} selectedId={selected?.id ?? null} onSelect={(id) => { b.setSelectedId(id); setTab('signal'); }} />}
            {tab === 'stats' && <PerformancePage log={log} />}
            {tab === 'settings' && <SettingsPanel s={settings} set={b.setSettings} />}
          </div>
        </aside>
      </main>
      <footer className="disclaimer">Signals are analysis, not financial advice. Losses can happen. Bwenge never places orders and holds no broker credentials: you decide and act yourself.</footer>
    </div>
  );
}
