import { useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { Icon, type IconName } from '@bwenge/ui';
import { DEFAULT_SETTINGS, CHART_TIMEFRAMES, type Detector, type Settings } from '@bwenge/core';
import * as store from './storage.js';
import './panel.css';

const DET: Array<[Detector, IconName, string]> = [['structure', 'wave', 'Structure'], ['zones', 'layers', 'Zones'], ['orderBlocks', 'layers', 'OB'], ['fvg', 'gap', 'FVG'], ['liquidity', 'drop', 'Liquidity'], ['levels', 'flag', 'Levels'], ['patterns', 'candle', 'Candles']];
const Toggle = ({ on, icon, text, onClick }: { on: boolean; icon: IconName; text: string; onClick: () => void }) => <button type="button" role="switch" aria-checked={on} className={`toggle ${on ? 'on' : ''}`} onClick={onClick}><Icon name={icon} size={15} />{text}</button>;

function Options() {
  const [s, setS] = useState<Settings>(DEFAULT_SETTINGS); const [key, setKey] = useState(''); const [saved, setSaved] = useState(false);
  useEffect(() => { void store.loadSettings().then(setS); void store.loadApiKey().then(setKey); }, []);
  const update = (n: Settings) => { setS(n); void store.saveSettings(n); };
  const num = (v: string, d: number) => (v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
  return (
    <div className="pad" style={{ maxWidth: 560, margin: '0 auto' }}>
      <h2 style={{ margin: 0, display: 'flex', alignItems: 'center', gap: 8 }}><Icon name="sliders" size={20} /> Bwenge</h2>
      <section className="card"><h4><Icon name="live" size={14} /> Live data</h4>
        <label className="field">Twelve Data key<input type="password" autoComplete="off" spellCheck={false} aria-label="Twelve Data API key" value={key} onChange={(e) => { setKey(e.target.value); setSaved(false); }} placeholder="demo mode if empty" /></label>
        <div className="row"><button className="ib wide" onClick={() => { void store.saveApiKey(key).then(() => setSaved(true)); }}><Icon name="check" size={15} /> Save</button>{saved && <span className="chip green">Saved</span>}</div>
        <p className="tiny"><Icon name="info" size={12} /> Free key from twelvedata.com. It stays on this computer and is only sent to Twelve Data. It is a data key, never a broker key.</p>
      </section>
      <section className="card"><h4><Icon name="dollar" size={14} /> Risk</h4>
        <label className="field">Account $<input type="number" aria-label="Account size" value={s.accountSize} min={100} onChange={(e) => update({ ...s, accountSize: num(e.target.value, s.accountSize) })} /></label>
        <label className="field">Risk %<input type="number" aria-label="Risk per trade" value={s.riskPercent} min={0.05} max={10} step={0.05} onChange={(e) => update({ ...s, riskPercent: num(e.target.value, s.riskPercent) })} /></label>
        <label className="field">Min RR<input type="number" aria-label="Minimum reward to risk" value={s.minRR} min={1} max={10} step={0.5} onChange={(e) => update({ ...s, minRR: num(e.target.value, s.minRR) })} /></label>
        <label className="field">Min score<input type="number" aria-label="Minimum confidence" value={s.minConfidence} min={0} max={100} onChange={(e) => update({ ...s, minConfidence: num(e.target.value, s.minConfidence) })} /></label>
      </section>
      <section className="card"><h4><Icon name="clock" size={14} /> Signals on</h4><div className="toggles">{CHART_TIMEFRAMES.map((tf) => <Toggle key={tf} on={s.entryTf === tf} icon="chart" text={tf} onClick={() => update({ ...s, entryTf: tf })} />)}</div></section>
      <section className="card"><h4><Icon name="layers" size={14} /> Detectors</h4><div className="toggles">{DET.map(([k, icon, text]) => <Toggle key={k} on={s.detectors[k]} icon={icon} text={text} onClick={() => update({ ...s, detectors: { ...s.detectors, [k]: !s.detectors[k] } })} />)}</div></section>
      <section className="card"><h4><Icon name="globe" size={14} /> Sessions · UTC</h4><div className="toggles">{([['asia', 'Asia'], ['london', 'London'], ['newyork', 'New York']] as const).map(([k, t]) => <Toggle key={k} on={s.sessions[k]} icon="clock" text={t} onClick={() => update({ ...s, sessions: { ...s.sessions, [k]: !s.sessions[k] } })} />)}<Toggle on={s.newsFilter} icon="news" text="Skip news" onClick={() => update({ ...s, newsFilter: !s.newsFilter })} /></div></section>
      <p className="tiny"><Icon name="info" size={12} /> Analysis only. Bwenge never places orders and holds no broker credentials.</p>
    </div>
  );
}
createRoot(document.getElementById('root')!).render(<Options />);
