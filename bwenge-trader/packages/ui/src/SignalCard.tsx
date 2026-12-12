import { useState } from 'react';
import type { Signal } from '@bwenge/engine';
import { Icon, type IconName } from './icons.js';
import { Gauge } from './Gauge.js';
import { tagViews } from './tags.js';

export const STATUS: Record<Signal['status'], { icon: IconName; tone: string; tip: string }> = {
  pending: { icon: 'clock', tone: 'amber', tip: 'Waiting for entry' }, triggered: { icon: 'bolt', tone: 'blue', tip: 'Entered' },
  hit_tp: { icon: 'target', tone: 'green', tip: 'Target hit' }, hit_sl: { icon: 'stop', tone: 'red', tip: 'Stop hit' }, expired: { icon: 'hourglass', tone: 'grey', tip: 'Expired' },
};
export const StatusIcon = ({ status }: { status: Signal['status'] }) => <span className={`chip ${STATUS[status].tone}`} title={STATUS[status].tip}><Icon name={STATUS[status].icon} size={14} title={STATUS[status].tip} /></span>;

const f2 = (n: number) => n.toFixed(2);
const hhmm = (ms: number) => new Date(ms).toISOString().slice(11, 16);

/** One line of the management plan: what kind of step it is and the words for it. */
export interface PlanItem { kind: 'entry' | 'stop' | 'partial' | 'breakeven' | 'final'; text: string }
const PLAN_ICON: Record<PlanItem['kind'], IconName> = { entry: 'flag', stop: 'stop', partial: 'target', breakeven: 'check', final: 'target' };

export interface SignalCardProps { plan?: PlanItem[]; signal: Signal; lots?: { lots: number; riskAmount: number; tooBig: boolean }; riskPercent?: number; explanation?: string; onCopy?: (text: string) => void; extra?: React.ReactNode }

/** One signal, icon first: direction, entry / stop / targets, reward:risk, confidence ring, size and expiry; the reasons and the plain-language story open behind the info icon. */
export function SignalCard({ signal: s, lots, riskPercent, explanation, onCopy, extra, plan }: SignalCardProps) {
  const [open, setOpen] = useState(false); const long = s.direction === 'long', risk = Math.abs(s.entryPrice - s.stopLoss);
  const copy = (label: string, v: number) => onCopy?.(`${label} ${f2(v)}`);
  const row = (icon: IconName, tone: string, label: string, v: number, sub: string) => (
    <button key={label} type="button" className={`lv ${tone}`} title={`${label} · click to copy`} onClick={() => copy(label, v)}><Icon name={icon} size={16} /><b>{f2(v)}</b><em>{sub}</em></button>
  );
  return (
    <div className="signal" data-testid="signal-card">
      <div className="sig-head">
        <span className={`dirbadge ${long ? 'long' : 'short'}`} title={long ? 'Buy' : 'Sell'}><Icon name={long ? 'up' : 'down'} size={22} /></span>
        <div className="grow"><div className={`sig-title ${long ? 'long' : 'short'}`}>{long ? 'BUY' : 'SELL'} <span>XAUUSD</span></div><div className="sig-sub"><span title="Valid until (UTC)"><Icon name="clock" size={13} /> {hhmm(s.expiresAt)}</span></div></div>
        <Gauge value={s.confidence} label={`Confidence ${s.confidence} out of 100`} />
        <StatusIcon status={s.status} />
      </div>
      <div className="levels">
        {row('entry', 'gold', 'Entry', s.entryPrice, '')}
        {row('stop', 'red', 'Stop', s.stopLoss, `−${f2(risk)}`)}
        {s.takeProfits.map((tp, i) => row('target', 'green', `TP${i + 1}`, tp, `${(Math.abs(tp - s.entryPrice) / risk).toFixed(1)}R`))}
      </div>
      <div className="sig-meta">
        <span className="pill" title="Reward to risk"><Icon name="scale" size={14} />1:{s.riskReward.toFixed(1)}</span>
        {lots && <span className={`pill ${lots.tooBig ? 'warn' : ''}`} title={`Size risking about $${lots.riskAmount.toFixed(0)}${riskPercent ? ` (${riskPercent}%)` : ''}${lots.tooBig ? ' · smallest lot is already above your risk' : ''} · 1 lot = 100 oz`}><Icon name="dollar" size={14} />{lots.lots.toFixed(2)} lot</span>}
        <button type="button" className="pill btn" title="Why and how" aria-expanded={open} onClick={() => setOpen(!open)}><Icon name="info" size={14} /><Icon name="chevron" size={12} style={{ transform: open ? 'rotate(180deg)' : undefined }} /></button>
      </div>
      <div className="tags">{tagViews(s.tags).map((t) => <span key={t.text + t.icon} className="tag" title={t.tip}><Icon name={t.icon} size={13} />{t.text}</span>)}</div>
      {plan && plan.length > 1 && <ol className="plan" aria-label="How to manage the position">{plan.filter((p) => p.kind !== 'stop').map((p, i) => <li key={i}><Icon name={PLAN_ICON[p.kind]} size={14} /><span>{p.text}</span></li>)}</ol>}
      {open && <div className="why-open"><ul>{s.reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>{explanation && <p>{explanation}</p>}<p className="tiny">Invalid if price closes {long ? 'below' : 'above'} {f2(s.invalidationLevel)}. Confidence = how many signs agree, not a win chance.</p></div>}
      {extra}
    </div>
  );
}
