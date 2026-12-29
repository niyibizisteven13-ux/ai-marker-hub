import { useEffect, useState } from 'react';
import { useStars } from '../lib/markets.js';
import { Icon, type IconName } from '@bwenge/ui';
import { AccessCard } from './Access.js';
import type { Settings, Detector } from '@bwenge/core';
import { mdHm } from '../lib/tz.js';
import { DEFAULT_SETTINGS } from '@bwenge/core';

const DET: Array<[Detector, IconName, string, string]> = [['structure', 'wave', 'Structure', 'HH/HL, BOS, CHoCH'], ['zones', 'layers', 'Zones', 'Supply and demand'], ['orderBlocks', 'layers', 'OB', 'Order blocks'], ['fvg', 'gap', 'FVG', 'Fair value gaps'], ['liquidity', 'drop', 'Liquidity', 'Equal highs/lows and sweeps'], ['levels', 'flag', 'Levels', 'S/R, daily, weekly, session'], ['patterns', 'candle', 'Candles', 'Pin, engulfing, stars']];
const Toggle = ({ on, icon, text, tip, onClick }: { on: boolean; icon: IconName; text: string; tip: string; onClick: () => void }) => <button type="button" role="switch" aria-checked={on} className={`toggle ${on ? 'on' : ''}`} title={tip} onClick={onClick}><Icon name={icon} size={15} />{text}</button>;
const Head = ({ icon, text }: { icon: IconName; text: string }) => <h4><Icon name={icon} size={14} />{text}</h4>;

interface MailPrefs { can: boolean; email?: string; signals?: boolean; moves?: boolean; plans?: boolean; markets?: string[] }
/** What the server emails this person about by itself. Hidden when it has no address or no mail service. */
export function MailCard({ alone }: { /** On a page of its own it says why there is nothing to switch. */ alone?: boolean }) {
  const [p, setP] = useState<MailPrefs | null>(null), [bad, setBad] = useState(''), stars = useStars(); useEffect(() => { let on = true; fetch('/api/mail-alerts').then((r) => (r.ok ? r.json() : null)).then((j) => { if (on) setP(j); }).catch(() => {}); return () => { on = false; }; }, []);
  if (!p?.can) return alone && p ? <p className="empty">Emails are not available for this account.</p> : null; const put = async (n: Partial<MailPrefs>) => { const was = p, next = { ...p, ...n }; setP(next); setBad(''); const r = await fetch('/api/mail-alerts', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'bwenge' }, body: JSON.stringify({ signals: !!next.signals, moves: !!next.moves, plans: !!next.plans, markets: next.markets ?? [] }) }).catch(() => null), j = await r?.json().catch(() => null); if (r?.ok) setP(j); else { setP(was); setBad(j?.error ?? 'That did not save. Try again.'); } };
  const some = !!p.markets?.length; return <div className="card" data-testid="mail-alerts"><Head icon="bell" text="Email me" /><div className="toggles"><Toggle on={!!p.plans} icon="check" text="My trades" tip="When price is at your entry, with a button to confirm on demo. Also when the plan changes and how it ends" onClick={() => void put({ plans: !p.plans })} /><Toggle on={!!p.signals} icon="target" text="New signals" tip="Entry, stop and target the moment a signal appears" onClick={() => void put({ signals: !p.signals })} /><Toggle on={!!p.moves} icon="news" text="Why it moved" tip="When a market moves far, with the reason found in the news" onClick={() => void put({ moves: !p.moves })} />{(p.signals || p.moves || p.plans) && (some || stars.length > 0) && <Toggle on={some} icon="star" text="Starred only" tip="Only the markets you starred" onClick={() => void put({ markets: some ? [] : stars })} />}</div><small className="mail-to" role="status">{bad || p.email}</small></div>;
}

export function SettingsPanel({ s, set }: { s: Settings; set: (n: Settings) => void }) {
  const [title, setTitle] = useState(''); const [when, setWhen] = useState('');
  const num = (v: string, d: number) => (v === '' || !Number.isFinite(Number(v)) ? d : Number(v));
  const addNews = () => { const t = Date.parse(`${when}:00Z`); if (!title.trim() || !Number.isFinite(t)) return; set({ ...s, news: [...s.news, { time: t, title: title.trim().slice(0, 60) }].sort((a, b) => a.time - b.time) }); setTitle(''); setWhen(''); };
  const field = (label: string, tip: string, value: number, onChange: (v: number) => void, props: { min?: number; max?: number; step?: number } = {}) => <label className="field" title={tip}>{label}<input aria-label={tip} type="number" value={value} onChange={(e) => onChange(num(e.target.value, value))} {...props} /></label>;
  return (
    <div className="stack" data-testid="settings">
      <AccessCard />
      <MailCard />
      <div className="card"><Head icon="dollar" text="Risk" />
        {field('Account $', 'Account size ($)', s.accountSize, (v) => set({ ...s, accountSize: v }), { min: 100 })}
        {field('Risk %', 'Risk per trade (%)', s.riskPercent, (v) => set({ ...s, riskPercent: v }), { min: 0.05, max: 10, step: 0.05 })}
        {field('Min RR', 'Minimum reward : risk', s.minRR, (v) => set({ ...s, minRR: v }), { min: 1, max: 10, step: 0.5 })}
        {field('Min score', 'Minimum confidence', s.minConfidence, (v) => set({ ...s, minConfidence: v }), { min: 0, max: 100 })}
        {field('Spread $', 'Assumed spread ($ per oz)', s.spread, (v) => set({ ...s, spread: v }), { min: 0, step: 0.05 })}
      </div>
      <div className="card"><Head icon="bolt" text="Strategies" /><div className="toggles"><Toggle on={s.strategies.smc} icon="layers" text="Zones (smart money)" tip="Supply and demand zones, order blocks, gaps and liquidity with a confirming candle" onClick={() => set({ ...s, strategies: { ...s.strategies, smc: !s.strategies.smc } })} /><Toggle on={s.strategies.swift} icon="wave" text="Swift trend" tip="Trend-following: the Swift trend line turning, confirmed on the close, with timeframe agreement" onClick={() => set({ ...s, strategies: { ...s.strategies, swift: !s.strategies.swift } })} /></div></div>
      <div className="card"><Head icon="layers" text="Detectors" /><div className="toggles">{DET.map(([k, icon, text, tip]) => <Toggle key={k} on={s.detectors[k]} icon={icon} text={text} tip={tip} onClick={() => set({ ...s, detectors: { ...s.detectors, [k]: !s.detectors[k] } })} />)}</div></div>
      <div className="card"><Head icon="globe" text="Sessions · UTC" /><div className="toggles">{([['asia', 'Asia', '00–07'], ['london', 'London', '07–16'], ['newyork', 'New York', '12–21']] as const).map(([k, text, h]) => <Toggle key={k} on={s.sessions[k]} icon="clock" text={`${text} ${h}`} tip={`Signals allowed during ${text}`} onClick={() => set({ ...s, sessions: { ...s.sessions, [k]: !s.sessions[k] } })} />)}</div></div>
      <div className="card"><Head icon="news" text="News" />
        <div className="toggles"><Toggle on={s.newsFilter} icon="news" text="Skip near news" tip="Skip setups near high-impact news" onClick={() => set({ ...s, newsFilter: !s.newsFilter })} /></div>
        {field('± min', 'Window around the event (minutes)', s.newsWindowMin, (v) => set({ ...s, newsWindowMin: v }), { min: 0, max: 240 })}
        <div className="addnews"><input placeholder="NFP · FOMC · CPI" value={title} onChange={(e) => setTitle(e.target.value)} aria-label="Event name" /><input type="datetime-local" value={when} onChange={(e) => setWhen(e.target.value)} aria-label="Event time (UTC)" /><button type="button" onClick={addNews} aria-label="Add event"><Icon name="plus" size={16} /></button></div>
        <ul className="newslist">{s.news.map((n, i) => <li key={i}><span>{mdHm(n.time)} · {n.title}</span><button type="button" onClick={() => set({ ...s, news: s.news.filter((_, j) => j !== i) })} aria-label={`Remove ${n.title}`}><Icon name="trash" size={14} /></button></li>)}</ul>
      </div>
      <button type="button" className="ghost" onClick={() => set(structuredClone(DEFAULT_SETTINGS))}>Reset</button>
      {/* The licence of the open-source drawing library asks for this notice and link. */}
      <a className="credit" href="https://www.tradingview.com/" target="_blank" rel="noopener noreferrer">Open-source licences: TradingView Lightweight Charts™</a>
    </div>
  );
}
