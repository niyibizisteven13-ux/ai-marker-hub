import { useState } from 'react';
import type { Settings, Detector } from '../lib/settings.js';
import { DEFAULT_SETTINGS } from '../lib/settings.js';

const DET: Array<[Detector, string]> = [['structure', 'Market structure (HH/HL, BOS, CHoCH)'], ['zones', 'Supply and demand zones'], ['orderBlocks', 'Order blocks'], ['fvg', 'Fair value gaps'], ['liquidity', 'Liquidity pools and sweeps'], ['levels', 'Support, resistance, daily/weekly and session levels'], ['patterns', 'Candlestick patterns']];

export function SettingsPanel({ s, set }: { s: Settings; set: (n: Settings) => void }) {
  const [title, setTitle] = useState(''); const [when, setWhen] = useState('');
  const num = (v: string, d: number) => (v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
  const addNews = () => { const t = Date.parse(`${when}:00Z`); if (!title.trim() || !Number.isFinite(t)) return; set({ ...s, news: [...s.news, { time: t, title: title.trim().slice(0, 60) }].sort((a, b) => a.time - b.time) }); setTitle(''); setWhen(''); };
  return (
    <div className="stack" data-testid="settings">
      <div className="card"><h4>Risk</h4>
        <label className="field">Account size ($)<input type="number" min={100} value={s.accountSize} onChange={(e) => set({ ...s, accountSize: num(e.target.value, s.accountSize) })} /></label>
        <label className="field">Risk per trade (%)<input type="number" min={0.05} max={10} step={0.05} value={s.riskPercent} onChange={(e) => set({ ...s, riskPercent: num(e.target.value, s.riskPercent) })} /></label>
        <p className="tiny">Used for the suggested lot size. 1 lot = 100 oz, so a $1 move on 1 lot is $100.</p>
      </div>
      <div className="card"><h4>Signal rules</h4>
        <label className="field">Minimum reward : risk<input type="number" min={1} max={10} step={0.5} value={s.minRR} onChange={(e) => set({ ...s, minRR: num(e.target.value, s.minRR) })} /></label>
        <label className="field">Minimum confidence<input type="number" min={0} max={100} value={s.minConfidence} onChange={(e) => set({ ...s, minConfidence: num(e.target.value, s.minConfidence) })} /></label>
        <label className="field">Assumed spread ($/oz)<input type="number" min={0} step={0.05} value={s.spread} onChange={(e) => set({ ...s, spread: num(e.target.value, s.spread) })} /></label>
        <label className="check"><input type="checkbox" checked={s.showEma} onChange={(e) => set({ ...s, showEma: e.target.checked })} /> Show EMA 21 / 50 / 200</label>
      </div>
      <div className="card"><h4>Detectors</h4>{DET.map(([k, label]) => <label key={k} className="check"><input type="checkbox" checked={s.detectors[k]} onChange={(e) => set({ ...s, detectors: { ...s.detectors, [k]: e.target.checked } })} /> {label}</label>)}</div>
      <div className="card"><h4>Sessions (UTC)</h4>
        {([['asia', 'Asia 00:00–07:00'], ['london', 'London 07:00–16:00'], ['newyork', 'New York 12:00–21:00']] as const).map(([k, label]) => <label key={k} className="check"><input type="checkbox" checked={s.sessions[k]} onChange={(e) => set({ ...s, sessions: { ...s.sessions, [k]: e.target.checked } })} /> {label}</label>)}
        <p className="tiny">Signals are only made while one of the ticked sessions is open. Clock changes (daylight saving) are not applied.</p>
      </div>
      <div className="card"><h4>News filter</h4>
        <label className="check"><input type="checkbox" checked={s.newsFilter} onChange={(e) => set({ ...s, newsFilter: e.target.checked })} /> Skip setups near high-impact news</label>
        <label className="field">Window around the event (minutes)<input type="number" min={0} max={240} value={s.newsWindowMin} onChange={(e) => set({ ...s, newsWindowMin: num(e.target.value, s.newsWindowMin) })} /></label>
        <div className="addnews"><input placeholder="NFP, FOMC, CPI…" value={title} onChange={(e) => setTitle(e.target.value)} /><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Event time (UTC)" /><button onClick={addNews}>Add</button></div>
        <p className="tiny">Times are UTC. Add the events you want avoided (NFP, FOMC, CPI); there is no free live calendar.</p>
        <ul className="newslist">{s.news.map((n, i) => <li key={i}><span>{new Date(n.time).toISOString().replace('T', ' ').slice(0, 16)} UTC · {n.title}</span><button onClick={() => set({ ...s, news: s.news.filter((_, j) => j !== i) })} aria-label={`Remove ${n.title}`}>×</button></li>)}</ul>
      </div>
      <button className="ghost" onClick={() => set(structuredClone(DEFAULT_SETTINGS))}>Reset to defaults</button>
    </div>
  );
}
